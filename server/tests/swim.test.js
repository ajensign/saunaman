// Swim coaching requests and the Cold-water kit shop with fake models, Stripe and email.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../utils/swimRules');
const { createSwimService } = require('../utils/swim');
const { createShop } = require('../utils/shop');
const emailTpl = require('../utils/swimEmail');

function matches(doc, q) {
  return Object.entries(q).every(([k, c]) => {
    const v = doc[k];
    if (c === null) return v === null || v === undefined;
    if (c && typeof c === 'object' && '$in' in c) return c.$in.includes(v);
    return v === c;
  });
}
function fakeModel(rows) {
  let n = 0;
  return {
    rows,
    create: async d => { const r = { _id: `id-${++n}`, createdAt: new Date(Date.now() + n), ...structuredClone(d) }; rows.push(r); return r; },
    findById: async id => rows.find(r => r._id === id) || null,
    find: async q => rows.filter(r => matches(r, q)),
    findOneAndUpdate: async (q, u) => { const r = rows.find(d => matches(d, q)); if (!r) return null; Object.assign(r, u.$set || {}); return r; },
    updateOne: async (q, u) => { const r = rows.find(d => matches(d, q)); if (r) Object.assign(r, u.$set || {}); },
  };
}

const goodRequest = (o = {}) => ({ name: 'Dana Reyes', email: 'Dana@Example.com', phone: '(415) 555-1234', experience: 'pool', package: 'four-pack', gear: ['goggles', 'ear-plugs'], availability: 'Weekday mornings', goals: 'Alcatraz in June', ...o });

let requests, emails, svc;
beforeEach(() => {
  requests = fakeModel([]); emails = [];
  svc = createSwimService({ SwimRequest: requests, email: {
    notifyOwnerSwimRequest: async r => emails.push(['owner', r.email]),
    sendSwimConfirmation: async r => emails.push(['confirm', r.email]),
  } });
});

test('swim request: saves with package + gear totals and emails owner and requester', async () => {
  const out = await svc.createRequest(goodRequest());
  assert.equal(out.ok, true);
  assert.equal(out.estimatedTotal, 440);
  const saved = requests.rows[0];
  assert.equal(saved.email, 'dana@example.com');
  assert.equal(saved.experience, 'Pool swimmer');
  assert.deepEqual(saved.gear.map(g => g.id), ['goggles', 'ear-plugs']);
  assert.equal(saved.gearTotal, 40);
  assert.deepEqual(emails, [['owner', 'dana@example.com'], ['confirm', 'dana@example.com']]);
  assert.ok(saved.ownerEmailSentAt && saved.confirmationSentAt);
});

test('swim request: validation', async () => {
  for (const bad of [{ name: 'A' }, { email: 'nope' }, { phone: '123' }, { experience: 'x' }, { package: 'free' }, { availability: '' }, { gear: ['jetpack'] }, { gear: 'goggles' }]) {
    await assert.rejects(svc.createRequest(goodRequest(bad)), e => e.status === 400);
  }
  assert.equal(requests.rows.length, 0);
  const none = await svc.createRequest(goodRequest({ gear: undefined, package: 'single' }));
  assert.equal(none.estimatedTotal, 110);
});

test('swim request: email failure still saves', async () => {
  svc = createSwimService({ SwimRequest: requests, email: { notifyOwnerSwimRequest: async () => { throw new Error('down'); }, sendSwimConfirmation: async () => {} } });
  const out = await svc.createRequest(goodRequest());
  assert.equal(out.ok, true);
  assert.equal(requests.rows[0].ownerEmailSentAt, undefined);
});

test('admin list is newest first', async () => {
  await svc.createRequest(goodRequest({ name: 'First One' }));
  await svc.createRequest(goodRequest({ name: 'Second One' }));
  assert.deepEqual((await svc.adminList()).map(r => r.name), ['Second One', 'First One']);
});

test('rate limiter: blocks after max per window', () => {
  let t = 0;
  const limit = rules.createRateLimiter({ windowMs: 1000, max: 2, now: () => t });
  const call = () => { let status = 200; const res = { set() {}, status(s) { status = s; return { json() {} }; } }; limit({ headers: { 'x-forwarded-for': '1.2.3.4' } }, res, () => {}); return status; };
  assert.deepEqual([call(), call(), call()], [200, 200, 429]);
  t = 1001;
  assert.equal(call(), 200);
});

test('gear cart: prices, shipping threshold and validation', () => {
  assert.equal(rules.parseCart({ items: [{ id: 'ear-plugs', quantity: 2 }] }).total, 28);
  const c = rules.parseCart({ items: [{ id: 'thermal-cap', quantity: 1 }, { id: 'goggles', quantity: 1 }] });
  assert.deepEqual([c.subtotal, c.shipping, c.total], [60, 0, 60]);
  assert.equal(rules.parseCart({ items: [{ id: 'full-kit', quantity: 1 }] }).shipping, 0);
  assert.throws(() => rules.parseCart({ items: [{ id: 'wool-sauna-hat', quantity: 1 }] }), e => e.status === 400 && /coming soon/.test(e.message));
  const mixed = rules.parseCart({ items: [{ id: 'full-kit', quantity: 1 }, { id: 'thermal-cap', quantity: 1 }] });
  assert.equal(mixed.items[1].unitSupplierCost, 15.99);
  assert.ok(!JSON.stringify(rules.publicCatalog()).includes('supplier'));
  for (const bad of [{}, { items: [] }, { items: [{ id: 'x', quantity: 1 }] }, { items: [{ id: 'goggles', quantity: 11 }] }, { items: [{ id: 'goggles', quantity: 0 }] }, { items: [{ id: 'goggles', quantity: 1.5 }] }]) {
    assert.throws(() => rules.parseCart(bad), e => e.status === 400);
  }
});

let orders, sessions, gearEmails, shop;
const stripe = { checkout: { sessions: {
  create: async p => { const s = { id: `cs_test_${sessions.size + 1}`, url: `https://checkout.stripe.com/c/${sessions.size + 1}`, status: 'open', payment_status: 'unpaid', expires_at: Math.floor(Date.now() / 1000) + 1800, ...p }; sessions.set(s.id, s); return s; },
  retrieve: async id => { if (!sessions.has(id)) throw new Error('No such session'); return { ...sessions.get(id) }; },
} } };
function pay(id) {
  Object.assign(sessions.get(id), { payment_status: 'paid', status: 'complete', payment_intent: 'pi_1', amount_total: 6500,
    customer_details: { email: 'Buyer@Example.com', name: 'Buyer Person', phone: '+14155551234' },
    collected_information: { shipping_details: { name: 'Buyer Person', address: { line1: '1 Main St', line2: null, city: 'San Francisco', state: 'CA', postal_code: '94123', country: 'US' } } } });
}
beforeEach(() => {
  orders = fakeModel([]); sessions = new Map(); gearEmails = [];
  shop = createShop({ GearOrder: orders, stripe, siteUrl: 'https://book.example.com', email: {
    sendGearReceipt: async (o, within) => gearEmails.push(['receipt', o.email, within]),
    notifyOwnerGearOrder: async o => gearEmails.push(['owner', o.shippingAddress.postal_code]),
    sendGearShipped: async o => gearEmails.push(['shipped', o.email, o.trackingNumber]),
  } });
});

test('gear checkout: Stripe session collects US shipping + phone, charges flat shipping under threshold', async () => {
  const { url, orderId } = await shop.createCheckout({ items: [{ id: 'ear-plugs', quantity: 1 }] });
  assert.match(url, /checkout\.stripe\.com/);
  const s = [...sessions.values()][0];
  assert.deepEqual(s.shipping_address_collection, { allowed_countries: ['US'] });
  assert.equal(s.phone_number_collection.enabled, true);
  assert.equal(s.shipping_options[0].shipping_rate_data.fixed_amount.amount, 800);
  assert.equal(s.line_items[0].price_data.unit_amount, 1000);
  assert.equal(s.metadata.kind, 'gear');
  assert.match(s.success_url, /\/shop\/order-confirmed\?session_id=\{CHECKOUT_SESSION_ID\}$/);
  assert.equal(orders.rows[0]._id, orderId);
  assert.equal(orders.rows[0].status, 'pending');
});

test('gear confirm: paid → paid-unfulfilled with address, emails once; ship emails tracking', async () => {
  await shop.createCheckout({ items: [{ id: 'full-kit', quantity: 1 }] });
  const sid = [...sessions.keys()][0];
  const unpaid = await shop.confirm(sid);
  assert.equal(unpaid.status, 'pending');
  pay(sid);
  const out = await shop.confirm(sid);
  assert.equal(out.status, 'paid-unfulfilled');
  assert.equal(out.shippingAddress.city, 'San Francisco');
  await shop.confirm(sid);
  await shop.tick();
  assert.deepEqual(gearEmails, [['receipt', 'buyer@example.com', '3–5 business days'], ['owner', '94123']]);
  const list = await shop.adminList();
  assert.equal(list.length, 1);
  const unf = await shop.adminList({ status: 'paid-unfulfilled' });
  assert.equal(unf.length, 1);
  const v = unf[0];
  assert.equal(v.supplierCost, 29.95);
  assert.deepEqual(v.toBuy.map(t => [t.id, t.quantity]), [['thermal-cap', 1], ['goggles', 1], ['ear-plugs', 1]]);
  assert.equal(v.estStripeFee, 2.19);
  assert.equal(v.estimatedMargin, 32.86);
  assert.equal(v.shippingAddress.postal_code, '94123');
  assert.equal(v.phone, '+14155551234');
  const { order, emailed } = await shop.fulfill(v._id, { supplierOrderId: '113-1234567', carrier: 'UPS', trackingNumber: ' 1Z999 ' });
  assert.equal(order.status, 'shipped');
  assert.equal(order.carrier, 'UPS');
  assert.equal(order.supplierOrderId, '113-1234567');
  assert.equal(emailed, true);
  assert.deepEqual(gearEmails.at(-1), ['shipped', 'buyer@example.com', '1Z999']);
  await assert.rejects(shop.fulfill(v._id, {}), e => e.status === 409);
  assert.equal((await shop.adminList({ status: 'paid-unfulfilled' })).length, 0);
  await assert.rejects(shop.adminList({ status: 'bogus' }), e => e.status === 400);
});

test('gear tick: finishes a paid checkout whose buyer never returned; expires abandoned', async () => {
  await shop.createCheckout({ items: [{ id: 'goggles', quantity: 1 }] });
  await shop.createCheckout({ items: [{ id: 'goggles', quantity: 2 }] });
  const [a, b] = [...sessions.keys()];
  pay(a); sessions.get(b).status = 'expired';
  await shop.tick();
  assert.deepEqual(orders.rows.map(o => o.status), ['paid-unfulfilled', 'expired']);
  assert.equal((await shop.adminList()).length, 1);
});

test('gear confirm rejects bad or foreign sessions', async () => {
  await assert.rejects(shop.confirm('nope'), e => e.status === 400);
  await assert.rejects(shop.confirm('cs_test_404'), e => e.status === 404);
});

test('email templates escape input and include totals + address', () => {
  const r = { name: '<b>x</b>', email: 'a@b.co', phone: '4155551234', experience: 'Pool swimmer', package: { label: '4-pack', price: 400 }, gear: [{ label: 'Moldable silicone ear plugs', price: 10 }], estimatedTotal: 410, availability: 'Sat', goals: '' };
  const owner = emailTpl.ownerHtml(r);
  assert.ok(!owner.includes('<b>x</b>') && owner.includes('$410') && owner.includes('ear plugs'));
  assert.ok(emailTpl.confirmationHtml(r).includes('AJ will reply within 24 hours to confirm a time; payment is arranged after confirmation.'));
  const o = { _id: 'o1', items: [{ label: 'Full kit', quantity: 1, amount: 65 }], subtotal: 65, shipping: 0, total: 65, email: 'a@b.co', shippingName: 'A B', shippingAddress: { line1: '1 Main', city: 'SF', state: 'CA', postal_code: '94123', country: 'US' } };
  assert.ok(emailTpl.gearOwnerHtml(o).includes('94123'));
  assert.ok(emailTpl.gearReceiptHtml(o, '3–5 business days').includes('ships within 3–5 business days'));
});
