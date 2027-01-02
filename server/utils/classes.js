// Drop-in class bookings: capacity holds, Stripe Checkout, confirmation, cancellation.
// Built as a factory so tests can pass fake models, Stripe and email.
const rules = require('./classRules');

const CHECKOUT_MINUTES = 30; // Stripe's minimum Checkout expiry
const RELEASE_GRACE_MS = 5 * 60000;

function err(status, message) { const e = new Error(message); e.status = status; return e; }

function createClassService(deps = {}) {
  const ClassSession = deps.ClassSession || require('../models/ClassSession');
  const ClassBooking = deps.ClassBooking || require('../models/ClassBooking');
  const getStripe = () => deps.stripe || require('./stripe').stripe;
  const getEmail = () => deps.email || require('./classEmail');
  const now = deps.now || (() => new Date());
  const siteUrl = () => (deps.siteUrl || process.env.CLASSES_SITE_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

  async function listUpcoming() {
    const classes = await ClassSession.find({ cancelled: false, start: { $gt: now() } });
    return classes.sort((a, b) => a.start - b.start).map(rules.publicView);
  }

  async function getPublic(id) {
    const cls = await ClassSession.findById(id);
    if (!cls || cls.cancelled) throw err(404, 'Class not found.');
    return rules.publicView(cls);
  }

  // Atomically hold `quantity` spots. Returns the updated class or null when it would oversell.
  function reserve(classId, quantity) {
    return ClassSession.findOneAndUpdate(
      { _id: classId, cancelled: false, start: { $gt: now() }, $expr: { $lte: [{ $add: ['$reserved', quantity] }, '$capacity'] } },
      { $inc: { reserved: quantity } },
      { returnDocument: 'after' },
    );
  }

  async function createCheckout(classId, body) {
    const input = rules.parseBookingInput(body);
    const cls = await ClassSession.findById(classId);
    if (!cls || cls.cancelled) throw err(404, 'Class not found.');
    if (new Date(cls.start) <= now()) throw err(409, 'This class has already started.');
    const held = await reserve(classId, input.quantity);
    if (!held) {
      const left = rules.spotsLeft((await ClassSession.findById(classId)) || cls);
      throw err(409, left === 0 ? 'Sorry, this class is sold out.' : `Only ${left} spot${left === 1 ? '' : 's'} left.`);
    }

    const expiresAt = new Date(now().getTime() + CHECKOUT_MINUTES * 60000 + 60000);
    let booking;
    try {
      booking = await ClassBooking.create({
        classSession: classId, ...input, unitPrice: cls.price, amount: cls.price * input.quantity,
        status: 'pending', waiverAcceptedAt: now(), expiresAt,
      });
      const site = siteUrl();
      const session = await getStripe().checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        customer_email: input.email,
        line_items: [{
          quantity: input.quantity,
          price_data: {
            currency: 'usd',
            unit_amount: Math.round(cls.price * 100),
            product_data: { name: `${cls.title} (sauna class spot)`, description: rules.formatWhen(cls.start, cls.duration) + ` · ${cls.location?.name || ''}` },
          },
        }],
        metadata: { kind: 'class', bookingId: booking._id, classId },
        payment_intent_data: { metadata: { kind: 'class', bookingId: booking._id, classId } },
        expires_at: Math.floor(expiresAt.getTime() / 1000),
        success_url: `${site}/classes/confirmed?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${site}/classes?canceled=1`,
      }, { idempotencyKey: `class-checkout-${booking._id}` });
      await ClassBooking.findOneAndUpdate({ _id: booking._id }, { $set: { stripeSessionId: session.id, expiresAt: new Date(session.expires_at * 1000) } }, { returnDocument: 'after' });
      return { url: session.url, bookingId: booking._id };
    } catch (e) {
      if (booking) await release(booking._id);
      else await ClassSession.updateOne({ _id: classId }, { $inc: { reserved: -input.quantity } });
      console.error('Class checkout error:', e.message);
      throw e.status ? e : err(503, 'Unable to start checkout. Please try again.');
    }
  }

  // pending → expired, and give the spots back. Safe to call twice.
  async function release(bookingId) {
    const booking = await ClassBooking.findOneAndUpdate({ _id: bookingId, status: 'pending' }, { $set: { status: 'expired' } }, { returnDocument: 'after' });
    if (booking) await ClassSession.updateOne({ _id: booking.classSession }, { $inc: { reserved: -booking.quantity } });
    return booking;
  }

  // Given a Stripe Checkout session, record payment and send emails exactly once.
  async function finalize(session) {
    if (!session || session.metadata?.kind !== 'class') throw err(404, 'Booking not found.');
    let booking = await ClassBooking.findById(session.metadata.bookingId);
    if (!booking || booking.stripeSessionId !== session.id) throw err(404, 'Booking not found.');
    if (session.payment_status !== 'paid') return booking;

    const paid = { status: 'paid', paidAt: now(), stripePaymentIntentId: session.payment_intent || null };
    const updated = await ClassBooking.findOneAndUpdate({ _id: booking._id, status: 'pending' }, { $set: paid }, { returnDocument: 'after' });
    if (updated) booking = updated;
    else {
      // Paid after its hold was released (should not happen: Checkout expires first). Keep the spot anyway.
      const late = await ClassBooking.findOneAndUpdate({ _id: booking._id, status: 'expired' }, { $set: { ...paid, overCapacity: true } }, { returnDocument: 'after' });
      if (late) {
        await ClassSession.updateOne({ _id: booking.classSession }, { $inc: { reserved: booking.quantity } });
        booking = late;
      }
    }

    if (booking.status === 'paid' && !booking.confirmationSentAt) {
      const claimed = await ClassBooking.findOneAndUpdate(
        { _id: booking._id, status: 'paid', confirmationSentAt: null },
        { $set: { confirmationSentAt: now() } }, { returnDocument: 'after' },
      );
      if (claimed) {
        booking = claimed;
        const cls = await ClassSession.findById(booking.classSession);
        const email = getEmail();
        try { await email.sendClassConfirmation(booking, cls); } catch (e) { console.error('Class confirmation email error:', e.message); }
        try { await email.notifyOwnerClassBooking(booking, cls); } catch (e) { console.error('Class owner email error:', e.message); }
      }
    }
    return booking;
  }

  async function confirm(sessionId) {
    if (typeof sessionId !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) throw err(400, 'Invalid checkout session.');
    let session;
    try { session = await getStripe().checkout.sessions.retrieve(sessionId); } catch { throw err(404, 'Booking not found.'); }
    const booking = await finalize(session);
    const cls = await ClassSession.findById(booking.classSession);
    return {
      status: booking.status,
      name: booking.name,
      email: booking.email,
      quantity: booking.quantity,
      amount: booking.amount,
      class: cls ? { ...rules.publicView(cls), address: cls.location?.address || '', mapsUrl: rules.mapsUrl(cls.location) } : null,
    };
  }

  // Background reconcile: finish paid checkouts whose buyer never returned, release expired holds.
  async function tick() {
    try {
      const pending = await ClassBooking.find({ status: 'pending' });
      for (const booking of pending) {
        try {
          if (!booking.stripeSessionId) {
            if (new Date(booking.createdAt || 0).getTime() < now().getTime() - 10 * 60000) await release(booking._id);
            continue;
          }
          const session = await getStripe().checkout.sessions.retrieve(booking.stripeSessionId);
          if (session.payment_status === 'paid') await finalize(session);
          else if (session.status === 'expired') await release(booking._id);
          else if (booking.expiresAt && now().getTime() > new Date(booking.expiresAt).getTime() + RELEASE_GRACE_MS) {
            const expired = await getStripe().checkout.sessions.expire(booking.stripeSessionId).catch(() => null);
            if (!expired || expired.payment_status !== 'paid') await release(booking._id);
          }
        } catch (e) { console.error('Class booking reconcile error:', booking._id, e.message); }
      }
    } catch (e) { console.error('Class reconcile error:', e.message); }
  }

  // ---- admin ----
  async function adminList() {
    const since = new Date(now().getTime() - 30 * 86400000);
    const classes = await ClassSession.find({ start: { $gt: since } });
    const out = [];
    for (const cls of classes.sort((a, b) => a.start - b.start)) {
      const bookings = await ClassBooking.find({ classSession: cls._id, status: 'paid' });
      out.push(adminView(cls, bookings));
    }
    return out;
  }

  function adminView(cls, paidBookings = []) {
    return {
      _id: cls._id, title: cls.title, start: new Date(cls.start).toISOString(), duration: cls.duration,
      location: { name: cls.location?.name || '', address: cls.location?.address || '' },
      details: cls.details || '', capacity: cls.capacity, price: cls.price, reserved: cls.reserved || 0,
      spotsLeft: rules.spotsLeft(cls), cancelled: !!cls.cancelled,
      paidSpots: paidBookings.reduce((n, b) => n + b.quantity, 0),
      revenue: paidBookings.reduce((n, b) => n + b.amount, 0),
    };
  }

  async function adminCreate(body) {
    const fields = rules.parseClassInput(body);
    if (fields.start <= now()) throw err(400, 'Pick a start time in the future.');
    const cls = await ClassSession.create(rules.toDocument(fields));
    return adminView(cls);
  }

  async function adminUpdate(id, body) {
    const cls = await ClassSession.findById(id);
    if (!cls) throw err(404, 'Class not found.');
    if (cls.cancelled) throw err(409, 'This class is cancelled.');
    const fields = rules.parseClassInput(body, { partial: true, reserved: cls.reserved || 0 });
    const query = { _id: id };
    // Guard the capacity check against a booking landing between the read and the write.
    if (fields.capacity !== undefined) query.reserved = { $lte: fields.capacity };
    const updated = await ClassSession.findOneAndUpdate(query, { $set: fields }, { returnDocument: 'after' });
    if (!updated) throw err(409, 'Capacity is below the spots already booked. Refresh and try again.');
    return adminView(updated, await ClassBooking.find({ classSession: id, status: 'paid' }));
  }

  async function roster(id) {
    const cls = await ClassSession.findById(id);
    if (!cls) throw err(404, 'Class not found.');
    const bookings = await ClassBooking.find({ classSession: id, status: { $in: ['paid', 'pending', 'refunded'] } });
    return {
      class: adminView(cls, bookings.filter(b => b.status === 'paid')),
      bookings: bookings.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).map(b => ({
        _id: b._id, name: b.name, email: b.email, phone: b.phone, quantity: b.quantity, amount: b.amount,
        status: b.status, paidAt: b.paidAt && new Date(b.paidAt).toISOString(), refundedAt: b.refundedAt && new Date(b.refundedAt).toISOString(), createdAt: b.createdAt && new Date(b.createdAt).toISOString(),
      })),
    };
  }

  // Cancel a class. With refund, every paid booking is refunded in full and emailed.
  async function adminCancel(id, { refund = true } = {}) {
    const cls = await ClassSession.findOneAndUpdate({ _id: id, cancelled: false }, { $set: { cancelled: true, cancelledAt: now() } }, { returnDocument: 'after' });
    if (!cls) throw err(404, 'Class not found or already cancelled.');
    const results = { refunded: 0, failed: [] };
    for (const b of await ClassBooking.find({ classSession: id, status: 'pending' })) {
      if (b.stripeSessionId) await getStripe().checkout.sessions.expire(b.stripeSessionId).catch(() => null);
      await release(b._id);
    }
    if (refund) {
      for (const b of await ClassBooking.find({ classSession: id, status: 'paid' })) {
        try {
          if (b.stripePaymentIntentId) await getStripe().refunds.create({ payment_intent: b.stripePaymentIntentId }, { idempotencyKey: `class-refund-${b._id}` });
          await ClassBooking.findOneAndUpdate({ _id: b._id, status: 'paid' }, { $set: { status: 'refunded', refundedAt: now() } }, { returnDocument: 'after' });
          results.refunded += 1;
          try { await getEmail().sendClassCancellation(b, cls); } catch (e) { console.error('Class cancel email error:', e.message); }
        } catch (e) {
          results.failed.push({ bookingId: b._id, name: b.name, error: e.message });
        }
      }
    }
    return { class: adminView(cls), ...results };
  }

  // Delete only a class nobody has paid for (e.g. a test or a mistake).
  async function adminDelete(id) {
    const cls = await ClassSession.findById(id);
    if (!cls) throw err(404, 'Class not found.');
    const active = await ClassBooking.find({ classSession: id, status: { $in: ['paid', 'pending'] } });
    if (active.length) throw err(409, 'This class has bookings. Cancel it instead (that refunds everyone).');
    await ClassBooking.deleteMany({ classSession: id });
    await ClassSession.deleteOne({ _id: id });
    return { deleted: true };
  }

  return { listUpcoming, getPublic, createCheckout, release, finalize, confirm, tick, adminList, adminCreate, adminUpdate, roster, adminCancel, adminDelete };
}

let defaultService;
const service = () => (defaultService ||= createClassService());

module.exports = { createClassService, service, CHECKOUT_MINUTES };
