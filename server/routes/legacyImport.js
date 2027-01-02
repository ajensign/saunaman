// One-time move of data from the old backend (api.saunaman-sf.com) into this API.
// Admin only. Reads the old backend through its own admin API (read-only GETs) and
// inserts records that are not already here. Existing records are never overwritten.
const router = require('express').Router();

const LEGACY_API = () => (process.env.LEGACY_API_URL || 'https://api.saunaman-sf.com/api').replace(/\/$/, '');
const ADMIN_PATH = () => process.env.ADMIN_PATH || '/admin-secret-dashboard-254';

async function legacyFetch(path, options = {}) {
  const res = await fetch(`${LEGACY_API()}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  if (!res.ok) { const e = new Error(`Old backend ${path} returned ${res.status}`); e.status = 502; throw e; }
  return body;
}

// Export: signs in to the old backend with the same admin password (header x-admin-password)
// and returns its admin lists. Nothing is written anywhere.
router.post('/export', async (req, res) => {
  try {
    const password = req.headers['x-admin-password'];
    if (typeof password !== 'string' || !password) return res.status(400).json({ error: 'x-admin-password header required' });
    const login = await legacyFetch('/admin/verify', { method: 'POST', body: JSON.stringify({ path: ADMIN_PATH(), password }) });
    if (!login?.valid || !login.token) return res.status(401).json({ error: 'Old backend rejected the admin password' });
    const h = { headers: { 'x-admin-token': login.token } };
    const get = async (path, fallback) => { try { return await legacyFetch(path, h); } catch (e) { return fallback !== undefined ? fallback : { error: e.message }; } };
    const [bookingRequests, events, users, reservations, invoices, donations, giftCards, sessionReviews, availability, reviews, calendarStatus] = await Promise.all([
      get('/private-booking-requests'), get('/admin/events'), get('/users'), get('/reservations'), get('/invoices'),
      get('/donations'), get('/gift-cards'), get('/session-reviews'), get('/admin/availability'), get('/reviews'), get('/google-calendar/status'),
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ exportedAt: new Date().toISOString(), source: LEGACY_API(), bookingRequests, events, users, reservations, invoices, donations, giftCards, sessionReviews, availability, reviews, calendarStatus });
  } catch (e) { res.status(e.status || 503).json({ error: e.message || 'Export failed' }); }
});

const idOf = v => (v && typeof v === 'object' ? v._id : v);
const strip = (doc, drop = []) => { const o = { ...doc }; for (const k of ['__v', ...drop]) delete o[k]; return o; };

// Import: body { collections: { Model: [docs] }, dryRun }. Inserts docs whose _id is not present.
router.post('/import', async (req, res) => {
  const models = {
    User: require('../models/User'),
    Event: require('../models/Event'),
    Reservation: require('../models/Reservation'),
    Invoice: require('../models/Invoice'),
    Donation: require('../models/Donation'),
    GiftCard: require('../models/GiftCard'),
    SessionReview: require('../models/SessionReview'),
    Review: require('../models/Review'),
    BookingRequest: require('../models/BookingRequest'),
    Payment: require('../models/Payment'),
    AvailabilityRule: require('../models/Availability').Rule,
    AvailabilitySchedule: require('../models/Availability').Schedule,
  };
  const refs = { Reservation: ['event', 'user'], Invoice: ['user'], Donation: ['user'], Review: ['reservation', 'user', 'event'], Payment: ['reservation'] };
  const drop = { BookingRequest: ['tipLinkActive', 'eventCancellationState', 'eventDeleted', 'leaseUntil', 'leaseOwner'], User: ['reservations', 'donations'], AvailabilitySchedule: ['syncLease', 'syncOwner', 'syncError'] };
  const dryRun = req.body?.dryRun !== false;
  const report = {};
  try {
    const order = ['User', 'Event', 'Reservation', 'Payment', 'Invoice', 'Donation', 'GiftCard', 'BookingRequest', 'SessionReview', 'Review', 'AvailabilityRule', 'AvailabilitySchedule'];
    for (const name of order) {
      const docs = req.body?.collections?.[name];
      if (!Array.isArray(docs)) continue;
      const Model = models[name];
      const prepared = docs.filter(d => d && d._id).map(d => {
        const o = strip(d, drop[name] || []);
        for (const r of refs[name] || []) if (o[r] !== undefined) o[r] = idOf(o[r]);
        return o;
      });
      const ids = prepared.map(d => d._id);
      const existing = new Set((await Model.find({ _id: { $in: ids } }).select('_id').lean()).map(d => d._id));
      let fresh = prepared.filter(d => !existing.has(d._id));
      // Users are unique by email too; skip an email that already exists under another id.
      const skippedEmail = [];
      if (name === 'User' && fresh.length) {
        const emails = new Set((await Model.find({ email: { $in: fresh.map(d => d.email) } }).select('email').lean()).map(d => d.email));
        skippedEmail.push(...fresh.filter(d => emails.has(d.email)).map(d => d._id));
        fresh = fresh.filter(d => !emails.has(d.email));
      }
      if (name === 'GiftCard' && fresh.length) {
        const codes = new Set((await Model.find({ code: { $in: fresh.map(d => d.code) } }).select('code').lean()).map(d => d.code));
        fresh = fresh.filter(d => !codes.has(d.code));
      }
      let inserted = 0; const errors = [];
      if (!dryRun && fresh.length) {
        // Model.collection keeps createdAt/updatedAt from the old database; cast through the schema first.
        const castDocs = fresh.map(d => new Model(d).toObject({ depopulate: true }));
        for (const [i, d] of castDocs.entries()) {
          if (fresh[i].createdAt) d.createdAt = new Date(fresh[i].createdAt);
          if (fresh[i].updatedAt) d.updatedAt = new Date(fresh[i].updatedAt);
        }
        try { const r = await Model.collection.insertMany(castDocs, { ordered: false }); inserted = r.insertedCount; }
        catch (e) { inserted = e.result?.insertedCount ?? e.insertedCount ?? 0; errors.push(String(e.message).slice(0, 300)); }
      }
      if (name === 'AvailabilitySchedule' && req.body?.replaceSchedule === true && prepared[0]?.weekly) {
        report.scheduleReplaced = dryRun ? 'would replace' : (await Model.updateOne({ _id: 'saunaman' }, { $set: { weekly: prepared[0].weekly }, $inc: { revision: 1 } }, { upsert: true })).modifiedCount;
      }
      report[name] = { received: docs.length, alreadyPresent: existing.size, skippedEmail: skippedEmail.length, toInsert: fresh.length, inserted, errors };
    }
    res.json({ dryRun, report });
  } catch (e) { res.status(503).json({ error: String(e.message).slice(0, 300), report }); }
});

module.exports = router;
