// Open-water swim coaching: prices and request validation.
// AJ: change prices here. This is the single source for the /swim page, emails and admin.
const { SHOP_CATALOG, supplierParts } = require('../config/shopCatalog');

// Pickup add-ons on the request form come from the shop catalog (products with swimAddOn: true).
const swimGear = (catalog = SHOP_CATALOG) => catalog.products
  .filter(p => p.swimAddOn && p.available)
  .map(p => ({ id: p.id, label: p.name, price: p.price, why: p.description }));

const SWIM_CONFIG = {
  packages: [
    { id: 'single', label: 'Single session', detail: '60-min 1:1', price: 110 },
    { id: 'four-pack', label: '4-pack', detail: 'Four 60-min 1:1 sessions', price: 400 },
  ],
  experienceLevels: [
    { id: 'new', label: 'New to open water' },
    { id: 'pool', label: 'Pool swimmer' },
    { id: 'event', label: 'Triathlete or event swimmer' },
  ],
  get gear() { return swimGear(); },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function err(status, message) { const e = new Error(message); e.status = status; return e; }
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Returns a clean request or throws a 400 with a message for the first problem.
function parseSwimRequest(body = {}, config = SWIM_CONFIG) {
  const name = str(body.name, 100);
  const email = str(body.email, 200).toLowerCase();
  const phone = str(body.phone, 40);
  const availability = str(body.availability, 1000);
  const goals = str(body.goals, 2000);
  if (name.length < 2) throw err(400, 'Please enter your name.');
  if (!EMAIL_RE.test(email)) throw err(400, 'Please enter a valid email.');
  if (phone.replace(/\D/g, '').length < 10) throw err(400, 'Please enter a valid phone number.');
  const level = config.experienceLevels.find(l => l.id === body.experience);
  if (!level) throw err(400, 'Please choose your experience level.');
  const pkg = config.packages.find(p => p.id === body.package);
  if (!pkg) throw err(400, 'Please choose a package.');
  if (availability.length < 2) throw err(400, 'Please tell us which days and times work for you.');
  const raw = body.gear === undefined ? [] : body.gear;
  if (!Array.isArray(raw) || raw.length > config.gear.length) throw err(400, 'Invalid gear selection.');
  const gear = [];
  for (const id of raw) {
    const item = config.gear.find(g => g.id === id);
    if (!item) throw err(400, 'Invalid gear selection.');
    if (!gear.some(g => g.id === id)) gear.push({ id: item.id, label: item.label, price: item.price });
  }
  const gearTotal = gear.reduce((s, g) => s + g.price, 0);
  return {
    name, email, phone,
    experience: level.label,
    package: { id: pkg.id, label: pkg.label, price: pkg.price },
    gear, gearTotal,
    estimatedTotal: pkg.price + gearTotal,
    availability, goals,
  };
}

function shippingFor(subtotal, catalog = SHOP_CATALOG) {
  const sh = catalog.shipping;
  return subtotal >= sh.freeAt ? 0 : sh.flat;
}

// Body: { items: [{ id, quantity }], email? }. Returns priced lines and totals, or throws 400.
function parseCart(body = {}, catalog = SHOP_CATALOG) {
  const products = catalog.products;
  const max = catalog.maxQuantityPerItem;
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > products.length) throw err(400, 'Your cart is empty.');
  const lines = [];
  for (const line of body.items) {
    const item = products.find(i => i.id === line?.id);
    const quantity = Number(line?.quantity);
    if (!item) throw err(400, 'Unknown item in cart.');
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > max) throw err(400, `Quantity must be between 0 and ${max}.`);
    if (quantity === 0) continue;
    if (!item.available) throw err(400, `${item.name} is coming soon and can't be ordered yet.`);
    if (lines.some(l => l.id === item.id)) throw err(400, 'Duplicate item in cart.');
    const supplier = supplierParts(item.id, catalog);
    const unitSupplierCost = Math.round(supplier.reduce((t, x) => t + x.supplierCost, 0) * 100) / 100;
    lines.push({ id: item.id, label: item.name, unitPrice: item.price, quantity, amount: item.price * quantity, supplier, unitSupplierCost });
  }
  if (!lines.length) throw err(400, 'Your cart is empty.');
  const subtotal = lines.reduce((t, l) => t + l.amount, 0);
  const shipping = shippingFor(subtotal, catalog);
  let email;
  if (body.email !== undefined && body.email !== '') {
    email = str(body.email, 200).toLowerCase();
    if (!EMAIL_RE.test(email)) throw err(400, 'Please enter a valid email.');
  }
  return { items: lines, subtotal, shipping, total: subtotal + shipping, email };
}

// Public view of the catalog.
function publicCatalog(catalog = SHOP_CATALOG) {
  return {
    categories: catalog.categories,
    products: catalog.products.map(p => ({ id: p.id, name: p.name, category: p.category, price: p.price, description: p.description, image: p.image || null, available: !!p.available })),
    maxQuantityPerItem: catalog.maxQuantityPerItem,
    shipping: { flat: catalog.shipping.flat, freeAt: catalog.shipping.freeAt },
    shipsWithin: catalog.shipsWithin,
  };
}

// Small in-memory fixed-window limiter keyed by client IP (per server instance).
function createRateLimiter({ windowMs = 15 * 60000, max = 5, now = () => Date.now() } = {}) {
  const hits = new Map();
  return function rateLimit(req, res, next) {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'unknown';
    const t = now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= t) hits.delete(k);
    let h = hits.get(ip);
    if (!h || h.reset <= t) { h = { count: 0, reset: t + windowMs }; hits.set(ip, h); }
    h.count += 1;
    if (h.count > max) {
      res.set('Retry-After', String(Math.ceil((h.reset - t) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please try again in a few minutes, or email support@saunaman-sf.com.' });
    }
    next();
  };
}

module.exports = { SWIM_CONFIG, swimGear, parseSwimRequest, parseCart, publicCatalog, shippingFor, createRateLimiter };
