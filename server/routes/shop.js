// Sauna Man shop. Public: /api/shop. Orders + fulfillment: /api/gear-orders (admin token or fulfillment key).
const express = require('express');
const shop = require('../utils/shop');
const { createRateLimiter } = require('../utils/swimRules');

function fail(res, e, fallback) {
  if (!e.status) console.error(fallback, e);
  res.status(e.status || 500).json({ error: e.status ? e.message : fallback });
}

const checkoutLimit = createRateLimiter({ windowMs: 15 * 60000, max: 15 });

const publicRouter = express.Router();

// Products, categories, shipping (config/shopCatalog.js). No supplier info.
publicRouter.get('/catalog', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(shop.service().catalogView()); });

// Body: { items: [{ id, quantity }], email? }. Returns { url } for Stripe Checkout.
publicRouter.post('/checkout', checkoutLimit, async (req, res) => {
  try { res.json(await shop.service().createCheckout(req.body || {})); }
  catch (e) { fail(res, e, 'Unable to start checkout. Please try again.'); }
});

// Body: { sessionId }. Called from /shop/order-confirmed after Stripe Checkout.
publicRouter.post('/confirm', async (req, res) => {
  try { res.json(await shop.service().confirm(req.body?.sessionId)); }
  catch (e) { fail(res, e, 'Unable to confirm your order yet.'); }
});

const ordersRouter = express.Router();

// ?status=paid-unfulfilled | shipped | pending | expired | all (default: paid-unfulfilled + shipped).
ordersRouter.get('/', async (req, res) => {
  try { res.json(await shop.service().adminList({ status: req.query.status })); } catch (e) { fail(res, e, 'Unable to load gear orders.'); }
});

// Body: { supplierOrderId?, carrier?, trackingNumber? }. Sets status shipped and emails the buyer.
ordersRouter.post('/:id/fulfill', async (req, res) => {
  try { res.json(await shop.service().fulfill(req.params.id, req.body || {})); } catch (e) { fail(res, e, 'Unable to mark the order shipped.'); }
});

module.exports = { publicRouter, ordersRouter, checkoutLimit };
