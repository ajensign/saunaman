// Drop-in classes. Public: /api/classes. Admin (behind requireAdmin): /api/admin/classes.
const express = require('express');
const { service } = require('../utils/classes');

function fail(res, e, fallback) {
  if (!e.status) console.error(fallback, e);
  res.status(e.status || 500).json({ error: e.status ? e.message : fallback });
}

const publicRouter = express.Router();

publicRouter.get('/', async (req, res) => {
  try { res.set('Cache-Control', 'no-store'); res.json(await service().listUpcoming()); }
  catch (e) { fail(res, e, 'Unable to load classes.'); }
});

// Body: { sessionId }. Called from the success page after Stripe Checkout.
publicRouter.post('/confirm', async (req, res) => {
  try { res.json(await service().confirm(req.body?.sessionId)); }
  catch (e) { fail(res, e, 'Unable to confirm your booking yet.'); }
});

publicRouter.get('/:id', async (req, res) => {
  try { res.json(await service().getPublic(req.params.id)); }
  catch (e) { fail(res, e, 'Unable to load this class.'); }
});

// Body: { name, email, phone, quantity, waiverAccepted: true }. Returns { url } for Stripe Checkout.
publicRouter.post('/:id/checkout', async (req, res) => {
  try { res.json(await service().createCheckout(req.params.id, req.body || {})); }
  catch (e) { fail(res, e, 'Unable to start checkout. Please try again.'); }
});

const adminRouter = express.Router();

adminRouter.get('/', async (req, res) => {
  try { res.json(await service().adminList()); } catch (e) { fail(res, e, 'Unable to load classes.'); }
});
adminRouter.post('/', async (req, res) => {
  try { res.status(201).json(await service().adminCreate(req.body || {})); } catch (e) { fail(res, e, 'Unable to create the class.'); }
});
adminRouter.put('/:id', async (req, res) => {
  try { res.json(await service().adminUpdate(req.params.id, req.body || {})); } catch (e) { fail(res, e, 'Unable to update the class.'); }
});
adminRouter.get('/:id/roster', async (req, res) => {
  try { res.json(await service().roster(req.params.id)); } catch (e) { fail(res, e, 'Unable to load the roster.'); }
});
// Body: { refund: true } (default) refunds every paid booking and emails them.
adminRouter.post('/:id/cancel', async (req, res) => {
  try { res.json(await service().adminCancel(req.params.id, { refund: req.body?.refund !== false })); } catch (e) { fail(res, e, 'Unable to cancel the class.'); }
});
adminRouter.delete('/:id', async (req, res) => {
  try { res.json(await service().adminDelete(req.params.id)); } catch (e) { fail(res, e, 'Unable to delete the class.'); }
});

module.exports = { publicRouter, adminRouter };
