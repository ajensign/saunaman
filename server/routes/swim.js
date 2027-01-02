// Open-water swim coaching. Public: /api/swim. Admin (behind requireAdmin): /api/admin/swim.
const express = require('express');
const { service } = require('../utils/swim');
const { createRateLimiter } = require('../utils/swimRules');

function fail(res, e, fallback) {
  if (!e.status) console.error(fallback, e);
  res.status(e.status || 500).json({ error: e.status ? e.message : fallback });
}

const requestLimit = createRateLimiter({ windowMs: 15 * 60000, max: 5 });

const publicRouter = express.Router();

// Packages, gear add-ons and experience levels with prices (utils/swimRules.js; gear from config/shopCatalog.js).
publicRouter.get('/options', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(service().options()); });

// Body: { name, email, phone, experience, package, gear: [ids], availability, goals, website (honeypot) }.
publicRouter.post('/requests', requestLimit, async (req, res) => {
  try {
    if (req.body?.website) return res.status(201).json({ ok: true }); // bot honeypot: pretend success
    res.status(201).json(await service().createRequest(req.body || {}));
  } catch (e) { fail(res, e, 'Unable to send your request. Please try again or email support@saunaman-sf.com.'); }
});

const adminRouter = express.Router();

adminRouter.get('/requests', async (req, res) => {
  try { res.json(await service().adminList()); } catch (e) { fail(res, e, 'Unable to load swim requests.'); }
});

module.exports = { publicRouter, adminRouter, requestLimit };
