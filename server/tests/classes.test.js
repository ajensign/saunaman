// Drop-in classes with fake models, Stripe and email: no database, charge or email.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../utils/classRules');
const { createClassService } = require('../utils/classes');

const empty = v => v === null || v === undefined;
function get(doc, key) { return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), doc); }
function set(doc, key, value) { const ks = key.split('.'); const last = ks.pop(); const o = ks.reduce((o, k) => (o[k] ||= {}), doc); o[last] = value; }
function matches(doc, query) {
  return Object.entries(query).every(([key, cond]) => {
    if (key === '$expr') return doc.reserved + cond.$lte[0].$add[1] <= doc.capacity; // reserve() capacity check
    const value = get(doc, key);
    if (cond === null) return empty(value);
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('$in' in cond) return cond.$in.includes(value);
      if ('$gt' in cond) return value > cond.$gt;
      if ('$lte' in cond) return value <= cond.$lte;
    }
    return value === cond;
  });
}
function fakeModel(rows, defaults = {}) {
  let n = 0;
  return {
    rows,
    create: async data => { const d = { _id: `id-${rows.length + 1}-${++n}`, createdAt: new Date(), ...structuredClone(defaults), ...structuredClone(data) }; rows.push(d); return d; },
    findById: async id => rows.find(r => r._id === id) || null,
    find: async q => rows.filter(r => matches(r, q)),
    findOneAndUpdate: async (q, u) => {
      const r = rows.find(d => matches(d, q));
      if (!r) return null;
      for (const [k, v] of Object.entries(u.$set || {})) set(r, k, v);
      for (const [k, v] of Object.entries(u.$inc || {})) set(r, k, (get(r, k) || 0) + v);
      return r;
    },
    updateOne: async (q, u) => { const r = rows.find(d => matches(d, q)); if (r) for (const [k, v] of Object.entries(u.$inc || {})) set(r, k, (get(r, k) || 0) + v); },
    deleteOne: async q => { const i = rows.findIndex(d => matches(d, q)); if (i >= 0) rows.splice(i, 1); },
    deleteMany: async q => { for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], q)) rows.splice(i, 1); },
  };
}

let classes, bookings, sessions, refunds, emails, clock, svc;
const HOUR = 3600000;
const stripe = {
  checkout: { sessions: {
    create: async params => { const s = { id: `cs_test_${sessions.size + 1}`, url: `https://checkout.stripe.com/c/${sessions.size + 1}`, status: 'open', payment_status: 'unpaid', payment_intent: null, ...params }; sessions.set(s.id, s); return s; },
    retrieve: async id => { if (!sessions.has(id)) throw new Error('No such session'); return { ...sessions.get(id) }; },
    expire: async id => { const s = sessions.get(id); if (s.payment_status !== 'paid') s.status = 'expired'; return { ...s }; },
  } },
  refunds: { create: async p => { refunds.push(p.payment_intent); return { id: 're_1' }; } },
};
const email = {
  sendClassConfirmation: async (b, c) => emails.push(['confirm', b.email, c.title]),
  notifyOwnerClassBooking: async (b, c) => emails.push(['owner', b.email, c.title]),
  sendClassCancellation: async (b, c) => emails.push(['cancel', b.email, c.title]),
};
function pay(sessionId) { const s = sessions.get(sessionId); s.payment_status = 'paid'; s.status = 'complete'; s.payment_intent = `pi_${sessionId}`; }
const guest = (o = {}) => ({ name: 'Dana Reyes', email: 'Dana@Example.com', phone: '(415) 555-1234', quantity: 2, waiverAccepted: true, ...o });

beforeEach(() => {
  classes = fakeModel([], { reserved: 0, cancelled: false }); bookings = fakeModel([]); sessions = new Map(); refunds = []; emails = [];
  clock = new Date('2027-01-05T18:00:00Z');
  svc = createClassService({ ClassSession: classes, ClassBooking: bookings, stripe, email, now: () => clock, siteUrl: 'https://book.saunaman-sf.com' });
});

async function makeClass(o = {}) {
  return svc.adminCreate({ title: 'Sunset Sauna', date: '2027-01-10', startTime: '17:30', duration: 75, locationName: 'The Marina', locationAddress: '3 Marina Blvd, San Francisco, CA', details: 'Look for the black tent.', ...o });
}

test('admin create converts Pacific time and applies $30 / 12 spot defaults', async () => {
  const c = await makeClass();
  assert.equal(new Date(c.start).toISOString(), '2027-01-11T01:30:00.000Z'); // 5:30 PM PST
  assert.equal(c.price, 30);
  assert.equal(c.capacity, 12);
  assert.equal(c.duration, 75);
  const summer = rules.parseClassInput({ title: 'Summer', date: '2027-07-10', startTime: '09:00', locationName: 'Park' });
  assert.equal(summer.start.toISOString(), '2027-07-10T16:00:00.000Z'); // PDT
  await assert.rejects(makeClass({ date: '2027-01-01' }), /future/);
  assert.throws(() => rules.parseClassInput({ title: 'x', date: '2027-01-10', startTime: '17:00', locationName: 'Park' }), /Title/);
});

test('public list shows upcoming classes without the street address', async () => {
  await makeClass();
  await makeClass({ title: 'Earlier', date: '2027-01-08' });
  const cancelled = await makeClass({ title: 'Gone' });
  await svc.adminCancel(cancelled._id);
  const list = await svc.listUpcoming();
  assert.deepEqual(list.map(c => c.title), ['Earlier', 'Sunset Sauna']);
  assert.equal(list[0].spotsLeft, 12);
  assert.equal(list[0].locationName, 'The Marina');
  assert.equal('address' in list[0], false);
  assert.equal(JSON.stringify(list).includes('3 Marina Blvd'), false);
});

test('checkout holds spots, charges $30 per spot and validates input', async () => {
  const c = await makeClass();
  const { url, bookingId } = await svc.createCheckout(c._id, guest());
  assert.match(url, /checkout\.stripe\.com/);
  const s = [...sessions.values()][0];
  assert.equal(s.line_items[0].price_data.unit_amount, 3000);
  assert.equal(s.line_items[0].quantity, 2);
  assert.equal(s.metadata.bookingId, bookingId);
  assert.equal(s.success_url, 'https://book.saunaman-sf.com/classes/confirmed?session_id={CHECKOUT_SESSION_ID}');
  assert.ok(s.expires_at * 1000 - clock.getTime() >= 30 * 60000);
  assert.equal(classes.rows[0].reserved, 2);
  assert.equal(bookings.rows[0].email, 'dana@example.com');
  assert.equal(bookings.rows[0].amount, 60);
  await assert.rejects(svc.createCheckout(c._id, guest({ waiverAccepted: false })), /waiver/);
  await assert.rejects(svc.createCheckout(c._id, guest({ quantity: 5 })), /1–4/);
  await assert.rejects(svc.createCheckout(c._id, guest({ email: 'nope' })), /email/);
  assert.equal(classes.rows[0].reserved, 2);
});

test('capacity is enforced and a sold-out class refuses bookings', async () => {
  const c = await makeClass({ capacity: 5 });
  await svc.createCheckout(c._id, guest({ quantity: 4 }));
  await assert.rejects(svc.createCheckout(c._id, guest({ quantity: 2 })), /Only 1 spot left/);
  await svc.createCheckout(c._id, guest({ quantity: 1 }));
  const [view] = await svc.listUpcoming();
  assert.equal(view.soldOut, true);
  assert.equal(view.spotsLeft, 0);
  await assert.rejects(svc.createCheckout(c._id, guest({ quantity: 1 })), /sold out/);
});

test('confirm after payment marks paid and sends booker + owner email exactly once', async () => {
  const c = await makeClass();
  await svc.createCheckout(c._id, guest());
  const sid = [...sessions.keys()][0];
  const unpaid = await svc.confirm(sid);
  assert.equal(unpaid.status, 'pending');
  assert.equal(emails.length, 0);
  pay(sid);
  const done = await svc.confirm(sid);
  assert.equal(done.status, 'paid');
  assert.equal(done.class.address, '3 Marina Blvd, San Francisco, CA');
  assert.match(done.class.mapsUrl, /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=3%20Marina/);
  await svc.confirm(sid);
  await svc.tick();
  assert.deepEqual(emails, [['confirm', 'dana@example.com', 'Sunset Sauna'], ['owner', 'dana@example.com', 'Sunset Sauna']]);
  assert.equal(bookings.rows[0].stripePaymentIntentId, `pi_${sid}`);
  await assert.rejects(svc.confirm('not-a-session'), /Invalid/);
});

test('tick finishes paid checkouts and releases expired holds', async () => {
  const c = await makeClass();
  await svc.createCheckout(c._id, guest({ quantity: 3 }));
  await svc.createCheckout(c._id, guest({ quantity: 2, email: 'b@example.com' }));
  const [first, second] = [...sessions.keys()];
  pay(first);
  sessions.get(second).status = 'expired';
  await svc.tick();
  assert.equal(bookings.rows[0].status, 'paid');
  assert.equal(bookings.rows[1].status, 'expired');
  assert.equal(classes.rows[0].reserved, 3);
  assert.equal(emails.filter(e => e[0] === 'confirm').length, 1);

  // An abandoned open checkout past its expiry is expired at Stripe and released.
  await svc.createCheckout(c._id, guest({ quantity: 4, email: 'c@example.com' }));
  assert.equal(classes.rows[0].reserved, 7);
  clock = new Date(clock.getTime() + 40 * 60000);
  await svc.tick();
  assert.equal(bookings.rows[2].status, 'expired');
  assert.equal(classes.rows[0].reserved, 3);
});

test('admin edit guards capacity, roster lists bookings, cancel refunds and emails', async () => {
  const c = await makeClass();
  await svc.createCheckout(c._id, guest({ quantity: 4 }));
  pay([...sessions.keys()][0]);
  await svc.tick();
  await assert.rejects(svc.adminUpdate(c._id, { capacity: 3 }), /below/);
  const edited = await svc.adminUpdate(c._id, { capacity: 8, details: 'Park on Marina Blvd.', price: 35 });
  assert.equal(edited.capacity, 8);
  assert.equal(edited.spotsLeft, 4);
  assert.equal(edited.paidSpots, 4);
  assert.equal(edited.revenue, 120);
  const roster = await svc.roster(c._id);
  assert.equal(roster.bookings.length, 1);
  assert.equal(roster.bookings[0].phone, '(415) 555-1234');
  await assert.rejects(svc.adminDelete(c._id), /Cancel it instead/);
  const result = await svc.adminCancel(c._id);
  assert.equal(result.refunded, 1);
  assert.deepEqual(refunds, [bookings.rows[0].stripePaymentIntentId]);
  assert.equal(bookings.rows[0].status, 'refunded');
  assert.ok(emails.some(e => e[0] === 'cancel'));
  assert.deepEqual(await svc.listUpcoming(), []);
});

test('a class with no paid bookings can be deleted', async () => {
  const c = await makeClass();
  await svc.createCheckout(c._id, guest());
  sessions.get([...sessions.keys()][0]).status = 'expired';
  await svc.tick();
  assert.deepEqual(await svc.adminDelete(c._id), { deleted: true });
  assert.equal(classes.rows.length, 0);
  assert.equal(bookings.rows.length, 0);
});

test('calendar invite and confirmation email carry the class details', () => {
  const cls = { title: 'Sunset Sauna, Round 2', start: new Date('2027-01-11T01:30:00Z'), duration: 75, location: { name: 'The Marina', address: '3 Marina Blvd, San Francisco, CA' }, details: 'Look for the black tent.', capacity: 12, reserved: 2 };
  const booking = { _id: 'b1', name: 'Dana', email: 'd@example.com', quantity: 2, amount: 60, waiverAcceptedAt: new Date() };
  const ics = rules.buildClassICS(cls, booking);
  assert.match(ics, /DTSTART:20270111T013000Z/);
  assert.match(ics, /DTEND:20270111T024500Z/);
  assert.match(ics, /SUMMARY:Sunset Sauna\\, Round 2/);
  assert.match(ics, /LOCATION:The Marina\\, 3 Marina Blvd/);
  assert.ok(ics.split('\r\n').every(line => line.length <= 75));
  assert.equal(rules.formatWhen(cls.start, cls.duration), 'Sunday, January 10 · 5:30 PM–6:45 PM PST');
  const html = require('../utils/classEmail').confirmationHtml(booking, cls);
  for (const s of ['Sunset Sauna, Round 2', '5:30 PM', 'The Marina', '3 Marina Blvd', 'google.com/maps/search/?api=1&amp;query=', 'What to bring', 'Arrival', 'support@saunaman-sf.com']) {
    assert.ok(html.includes(s) || html.includes(s.replace('&amp;', '&')), `email missing ${s}`);
  }
  for (const banned of [/wood-fired/i, /therapy/i, /permitted/i, /beach/i, /heal|detox|immun/i]) assert.doesNotMatch(html, banned);
});
