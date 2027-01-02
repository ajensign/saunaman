// Open-water swim coaching requests: save, then email the owner and the requester.
// Built as a factory so tests can pass fake models and email.
const { SWIM_CONFIG, parseSwimRequest } = require('./swimRules');

function createSwimService(deps = {}) {
  const SwimRequest = deps.SwimRequest || require('../models/SwimRequest');
  const getEmail = () => deps.email || require('./swimEmail');
  const config = deps.config || SWIM_CONFIG;
  const now = deps.now || (() => new Date());

  function options() {
    return { packages: config.packages, gear: config.gear, experienceLevels: config.experienceLevels };
  }

  async function createRequest(body) {
    const input = parseSwimRequest(body, config);
    const doc = await SwimRequest.create(input);
    const email = getEmail();
    const stamps = {};
    try { await email.notifyOwnerSwimRequest(doc); stamps.ownerEmailSentAt = now(); }
    catch (e) { console.error('Swim request owner email failed:', doc._id, e.message); }
    try { await email.sendSwimConfirmation(doc); stamps.confirmationSentAt = now(); }
    catch (e) { console.error('Swim request confirmation email failed:', doc._id, e.message); }
    if (Object.keys(stamps).length) {
      Object.assign(doc, stamps);
      if (SwimRequest.updateOne) await SwimRequest.updateOne({ _id: doc._id }, { $set: stamps });
    }
    return {
      ok: true,
      id: doc._id,
      package: doc.package, gear: doc.gear, estimatedTotal: doc.estimatedTotal,
      confirmationSent: !!stamps.confirmationSentAt,
    };
  }

  async function adminList() {
    const rows = await SwimRequest.find({});
    return rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 500);
  }

  return { options, createRequest, adminList };
}

let shared;
const service = () => (shared ||= createSwimService());

module.exports = { createSwimService, service };
