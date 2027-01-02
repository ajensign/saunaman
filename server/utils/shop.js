// Sauna Man shop (/shop): Stripe Checkout (shipping + phone collected by Stripe), then the same
// success-page verify + background reconcile pattern as drop-in classes (utils/classes.js).
// Built as a factory so tests can pass fake models, Stripe and email.
const { parseCart, publicCatalog } = require('./swimRules');
const { SHOP_CATALOG } = require('../config/shopCatalog');

const CHECKOUT_MINUTES = 30; // Stripe's minimum Checkout expiry

function err(status, message) { const e = new Error(message); e.status = status; return e; }
const cents = d => Math.round(d * 100);

function createShop(deps = {}) {
  const GearOrder = deps.GearOrder || require('../models/GearOrder');
  const getStripe = () => deps.stripe || require('./stripe').stripe;
  const getEmail = () => deps.email || require('./swimEmail');
  const catalog = deps.catalog || SHOP_CATALOG;
  const now = deps.now || (() => new Date());
  const siteUrl = () => (deps.siteUrl || process.env.CLASSES_SITE_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

  async function createCheckout(body) {
    const cart = parseCart(body, catalog);
    const ship = catalog.shipping;
    const expiresAt = new Date(now().getTime() + CHECKOUT_MINUTES * 60000 + 60000);
    const order = await GearOrder.create({ items: cart.items, subtotal: cart.subtotal, shipping: cart.shipping, total: cart.total, email: cart.email, status: 'pending', expiresAt });
    try {
      const site = siteUrl();
      const params = {
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: cart.items.map(l => ({
          quantity: l.quantity,
          price_data: { currency: 'usd', unit_amount: cents(l.unitPrice), product_data: { name: `${l.label} (Sauna Man shop)` } },
        })),
        shipping_address_collection: { allowed_countries: ship.countries },
        shipping_options: [{
          shipping_rate_data: {
            type: 'fixed_amount',
            display_name: cart.shipping ? ship.label : `${ship.label} (free on orders $${ship.freeAt}+)`,
            fixed_amount: { amount: cents(cart.shipping), currency: 'usd' },
          },
        }],
        phone_number_collection: { enabled: true },
        metadata: { kind: 'gear', orderId: order._id },
        payment_intent_data: { metadata: { kind: 'gear', orderId: order._id } },
        expires_at: Math.floor(expiresAt.getTime() / 1000),
        success_url: `${site}/shop/order-confirmed?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${site}/shop?canceled=1`,
      };
      if (cart.email) params.customer_email = cart.email;
      const session = await getStripe().checkout.sessions.create(params, { idempotencyKey: `gear-checkout-${order._id}` });
      await GearOrder.findOneAndUpdate({ _id: order._id }, { $set: { stripeSessionId: session.id, expiresAt: new Date(session.expires_at * 1000) } }, { returnDocument: 'after' });
      return { url: session.url, orderId: order._id };
    } catch (e) {
      await GearOrder.findOneAndUpdate({ _id: order._id, status: 'pending' }, { $set: { status: 'expired' } }, { returnDocument: 'after' });
      console.error('Gear checkout error:', e.message);
      throw e.status ? e : err(503, 'Unable to start checkout. Please try again.');
    }
  }

  // Given a Stripe Checkout session, record payment + shipping details and send emails exactly once.
  async function finalize(session) {
    if (!session || session.metadata?.kind !== 'gear') throw err(404, 'Order not found.');
    let order = await GearOrder.findById(session.metadata.orderId);
    if (!order || order.stripeSessionId !== session.id) throw err(404, 'Order not found.');
    if (session.payment_status !== 'paid') return order;

    const shippingDetails = session.collected_information?.shipping_details || session.shipping_details || null;
    const a = shippingDetails?.address || {};
    const paid = {
      status: 'paid-unfulfilled', paidAt: now(),
      stripePaymentIntentId: (typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id) || null,
      email: (session.customer_details?.email || order.email || '').toLowerCase(),
      name: session.customer_details?.name || shippingDetails?.name || '',
      phone: session.customer_details?.phone || '',
      shippingName: shippingDetails?.name || session.customer_details?.name || '',
      shippingAddress: { line1: a.line1 || '', line2: a.line2 || '', city: a.city || '', state: a.state || '', postal_code: a.postal_code || '', country: a.country || '' },
      amountPaid: typeof session.amount_total === 'number' ? session.amount_total / 100 : order.total,
    };
    // Accept a late payment on an order we had marked expired (buyer paid at the last second).
    const updated = await GearOrder.findOneAndUpdate({ _id: order._id, status: { $in: ['pending', 'expired'] } }, { $set: paid }, { returnDocument: 'after' });
    if (updated) order = updated;

    if (order.status !== 'pending' && order.status !== 'expired' && !order.receiptSentAt) {
      const claimed = await GearOrder.findOneAndUpdate({ _id: order._id, receiptSentAt: null }, { $set: { receiptSentAt: now() } }, { returnDocument: 'after' });
      if (claimed) {
        order = claimed;
        const email = getEmail();
        try { await email.sendGearReceipt(order, catalog.shipsWithin); } catch (e) { console.error('Gear receipt email error:', e.message); }
        try { await email.notifyOwnerGearOrder(order); } catch (e) { console.error('Gear owner email error:', e.message); }
      }
    }
    return order;
  }

  async function confirm(sessionId) {
    if (typeof sessionId !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) throw err(400, 'Invalid checkout session.');
    let session;
    try { session = await getStripe().checkout.sessions.retrieve(sessionId); } catch { throw err(404, 'Order not found.'); }
    const order = await finalize(session);
    return {
      status: order.status, email: order.email, items: order.items, subtotal: order.subtotal, shipping: order.shipping, total: order.total,
      shippingName: order.shippingName || '', shippingAddress: order.shippingAddress || null, shipsWithin: catalog.shipsWithin,
    };
  }

  // Background reconcile: finish paid checkouts whose buyer never returned; expire abandoned ones.
  async function tick() {
    try {
      for (const order of await GearOrder.find({ status: 'pending' })) {
        try {
          if (!order.stripeSessionId) {
            if (new Date(order.createdAt || 0).getTime() < now().getTime() - 10 * 60000) await GearOrder.findOneAndUpdate({ _id: order._id, status: 'pending' }, { $set: { status: 'expired' } }, { returnDocument: 'after' });
            continue;
          }
          const session = await getStripe().checkout.sessions.retrieve(order.stripeSessionId);
          if (session.payment_status === 'paid') await finalize(session);
          else if (session.status === 'expired') await GearOrder.findOneAndUpdate({ _id: order._id, status: 'pending' }, { $set: { status: 'expired' } }, { returnDocument: 'after' });
        } catch (e) { console.error('Gear order reconcile error:', order._id, e.message); }
      }
    } catch (e) { console.error('Gear reconcile error:', e.message); }
  }

  // ---- admin / fulfillment ----
  const round2 = n => Math.round(n * 100) / 100;
  const STATUSES = ['pending', 'paid-unfulfilled', 'shipped', 'expired'];

  // Order as the fulfillment API and admin list see it, with supplier cost and estimated margin.
  function fulfillmentView(o) {
    const items = (o.items || []).map(l => ({
      id: l.id, name: l.label, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.amount,
      supplier: (l.supplier || []).map(p => ({ id: p.id, supplierName: p.supplierName, supplierUrl: p.supplierUrl, supplierCost: p.supplierCost, quantity: l.quantity })),
      unitSupplierCost: l.unitSupplierCost || 0,
      supplierCost: round2((l.unitSupplierCost || 0) * l.quantity),
    }));
    // Flat list of what to buy, merged across lines (a kit plus a single cap = 2 caps).
    const toBuy = [];
    for (const it of items) for (const p of it.supplier) {
      const row = toBuy.find(r => r.id === p.id);
      if (row) row.quantity += p.quantity; else toBuy.push({ ...p });
    }
    const supplierCost = round2(items.reduce((t, i) => t + i.supplierCost, 0));
    const revenue = typeof o.amountPaid === 'number' ? o.amountPaid : o.total;
    const estStripeFee = revenue ? round2(revenue * 0.029 + 0.3) : 0;
    return {
      _id: o._id, status: o.status, createdAt: o.createdAt, paidAt: o.paidAt || null,
      buyerEmail: o.email || '', buyerName: o.name || '', phone: o.phone || '',
      shippingName: o.shippingName || '', shippingAddress: o.shippingAddress || null,
      items, toBuy,
      subtotal: o.subtotal, shipping: o.shipping, total: o.total, amountPaid: o.amountPaid ?? null,
      supplierCost, estStripeFee, estimatedMargin: round2(revenue - supplierCost - estStripeFee),
      supplierOrderId: o.supplierOrderId || '', carrier: o.carrier || '', trackingNumber: o.trackingNumber || '', shippedAt: o.shippedAt || null,
      stripeSessionId: o.stripeSessionId || '', stripePaymentIntentId: o.stripePaymentIntentId || '',
    };
  }

  // status: one of STATUSES, or omitted for paid orders (paid-unfulfilled + shipped).
  async function adminList({ status } = {}) {
    if (status !== undefined && status !== '' && status !== 'all' && !STATUSES.includes(status)) throw err(400, `status must be one of ${STATUSES.join(', ')}, all`);
    const q = status === 'all' ? {} : status ? { status } : { status: { $in: ['paid-unfulfilled', 'shipped'] } };
    const rows = await GearOrder.find(q);
    return rows.sort((x, y) => new Date(y.createdAt) - new Date(x.createdAt)).slice(0, 500).map(fulfillmentView);
  }

  // Body: { supplierOrderId?, carrier?, trackingNumber? }. paid-unfulfilled → shipped, emails the buyer.
  async function fulfill(id, body = {}) {
    const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const set = { status: 'shipped', shippedAt: now(), supplierOrderId: clean(body.supplierOrderId, 100), carrier: clean(body.carrier, 60), trackingNumber: clean(body.trackingNumber, 100) };
    const order = await GearOrder.findOneAndUpdate({ _id: id, status: 'paid-unfulfilled' }, { $set: set }, { returnDocument: 'after' });
    if (!order) throw err(409, 'Order not found or not awaiting shipment.');
    let emailed = false;
    if (order.email) {
      try { await getEmail().sendGearShipped(order); emailed = true; } catch (e) { console.error('Gear shipped email error:', e.message); }
      if (emailed) await GearOrder.findOneAndUpdate({ _id: id }, { $set: { shippedEmailSentAt: now() } }, { returnDocument: 'after' });
    }
    return { order: fulfillmentView(order), emailed };
  }

  const catalogView = () => publicCatalog(catalog);

  return { catalogView, createCheckout, finalize, confirm, tick, adminList, fulfill, fulfillmentView };
}

let shared;
const service = () => (shared ||= createShop());

module.exports = { createShop, service };
