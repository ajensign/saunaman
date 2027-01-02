// Emails for open-water swim coaching requests, sent through Resend from the site's usual sender.
const { Resend } = require('resend');

const SENDER = 'Sauna Man SF <support@saunaman-sf.com>';
const OWNER = 'support@saunaman-sf.com';

let client;
const resend = () => (client ||= new Resend(process.env.RESEND_API_KEY));

const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = n => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;
const wrap = inner => `<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;color:#1d1d1f">${inner}</div>`;
const row = (k, v) => `<p style="margin:0 0 8px"><strong>${esc(k)}:</strong> ${v}</p>`;

function orderLines(r) {
  const gear = r.gear?.length
    ? r.gear.map(g => `${esc(g.label)} (${money(g.price)})`).join('<br>')
    : 'None';
  return row('Package', `${esc(r.package.label)} · ${money(r.package.price)}`)
    + row('Gear add-ons', gear)
    + row('Estimated total', `${money(r.estimatedTotal)} <span style="color:#636366">(nothing charged yet)</span>`);
}

function ownerHtml(r) {
  return wrap(`
    <h1 style="font-size:22px">New swim coaching request: ${esc(r.name)}</h1>
    <div style="background:#f4f4f6;padding:20px;border-radius:12px;margin:20px 0">
      ${row('Name', esc(r.name))}
      ${row('Email', `<a href="mailto:${esc(r.email)}" style="color:#1d1d1f">${esc(r.email)}</a>`)}
      ${row('Phone', `<a href="tel:${esc(r.phone)}" style="color:#1d1d1f">${esc(r.phone)}</a>`)}
      ${row('Experience', esc(r.experience))}
      ${orderLines(r)}
      ${row('Preferred days/times', `<span style="white-space:pre-wrap">${esc(r.availability)}</span>`)}
      ${row('Goals', `<span style="white-space:pre-wrap">${esc(r.goals || '—')}</span>`)}
    </div>
    <p>Reply to this email to answer ${esc(r.name)} directly. Confirm a time within 24 hours, then arrange payment.</p>`);
}

function confirmationHtml(r) {
  return wrap(`
    <h1 style="font-size:22px">Got your swim coaching request</h1>
    <p>Hi ${esc(r.name)}, thanks for reaching out about open-water swim coaching at Aquatic Park.</p>
    <p><strong>AJ will reply within 24 hours to confirm a time; payment is arranged after confirmation.</strong> Nothing has been charged.</p>
    <div style="background:#f4f4f6;padding:20px;border-radius:12px;margin:20px 0">
      ${orderLines(r)}
      ${row('Preferred days/times', `<span style="white-space:pre-wrap">${esc(r.availability)}</span>`)}
    </div>
    <p>We meet on Aquatic Park beach near Hyde St &amp; Jefferson St. Bring a wetsuit (recommended for beginners), a bright cap, goggles, a towel and warm layers.</p>
    <p>Questions? Just reply to this email.</p>
    <p style="color:#636366;font-size:13px;margin-top:28px">AJ, Sauna Man SF · <a href="mailto:support@saunaman-sf.com" style="color:#1d1d1f">support@saunaman-sf.com</a></p>`);
}

async function send(payload) {
  const { data, error } = await resend().emails.send(payload);
  if (error) throw new Error(error.message || 'Resend error');
  return data;
}

function notifyOwnerSwimRequest(r) {
  return send({ from: SENDER, to: OWNER, replyTo: r.email, subject: `Swim coaching request: ${r.name} · ${r.package.label}`, html: ownerHtml(r) });
}

function sendSwimConfirmation(r) {
  return send({ from: SENDER, to: r.email, replyTo: OWNER, subject: 'We got your swim coaching request', html: confirmationHtml(r) });
}

module.exports = { notifyOwnerSwimRequest, sendSwimConfirmation, ownerHtml, confirmationHtml };

// ---- Cold-water kit orders ----
function itemsTable(order) {
  const rows = order.items.map(l => `<tr><td style="padding:4px 0">${esc(l.label)} × ${l.quantity}</td><td style="text-align:right">${money(l.amount)}</td></tr>`).join('');
  return `<table style="width:100%;border-collapse:collapse">${rows}
    <tr><td style="padding:4px 0;border-top:1px solid #d1d1d6">Subtotal</td><td style="text-align:right;border-top:1px solid #d1d1d6">${money(order.subtotal)}</td></tr>
    <tr><td style="padding:4px 0">Shipping</td><td style="text-align:right">${order.shipping ? money(order.shipping) : 'Free'}</td></tr>
    <tr><td style="padding:4px 0"><strong>Total</strong></td><td style="text-align:right"><strong>${money(order.total)}</strong></td></tr></table>`;
}
function addressBlock(order) {
  const a = order.shippingAddress || {};
  return [order.shippingName, a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(', '), a.country].filter(Boolean).map(esc).join('<br>');
}

function gearOwnerHtml(order) {
  return wrap(`
    <h1 style="font-size:22px">New gear order to ship</h1>
    <div style="background:#f4f4f6;padding:20px;border-radius:12px;margin:20px 0">${itemsTable(order)}</div>
    <p><strong>Ship to:</strong><br>${addressBlock(order)}</p>
    <p><strong>Buyer:</strong> ${esc(order.name || order.shippingName || '')} · <a href="mailto:${esc(order.email)}" style="color:#1d1d1f">${esc(order.email)}</a>${order.phone ? ` · ${esc(order.phone)}` : ''}</p>
    <p style="color:#636366">Order ${esc(order._id)} · Stripe ${esc(order.stripePaymentIntentId || order.stripeSessionId || '')}. Mark it shipped in the admin Swim › Gear orders tab or via POST /api/gear-orders/:id/fulfill (the buyer gets an email with the tracking number).</p>`);
}

function gearReceiptHtml(order, shipsWithin) {
  return wrap(`
    <h1 style="font-size:22px">Thanks for your order</h1>
    <p>Hi${order.name || order.shippingName ? ` ${esc(order.name || order.shippingName)}` : ''}, here's your receipt for your Sauna Man shop order. It ships within ${esc(shipsWithin)}, and we'll email you when it's on the way.</p>
    <div style="background:#f4f4f6;padding:20px;border-radius:12px;margin:20px 0">${itemsTable(order)}</div>
    <p><strong>Shipping to:</strong><br>${addressBlock(order)}</p>
    <p>Questions? Just reply to this email.</p>
    <p style="color:#636366;font-size:13px;margin-top:28px">AJ, Sauna Man SF · <a href="mailto:support@saunaman-sf.com" style="color:#1d1d1f">support@saunaman-sf.com</a></p>`);
}

function gearShippedHtml(order) {
  return wrap(`
    <h1 style="font-size:22px">Your Sauna Man order has shipped</h1>
    <p>Hi${order.name || order.shippingName ? ` ${esc(order.name || order.shippingName)}` : ''}, your order is on its way.</p>
    ${order.trackingNumber ? `<p><strong>Tracking${order.carrier ? ` (${esc(order.carrier)})` : ''}:</strong> ${esc(order.trackingNumber)}</p>` : ''}
    <div style="background:#f4f4f6;padding:20px;border-radius:12px;margin:20px 0">${itemsTable(order)}</div>
    <p><strong>Shipping to:</strong><br>${addressBlock(order)}</p>
    <p>See you in the water. Questions? Just reply to this email.</p>
    <p style="color:#636366;font-size:13px;margin-top:28px">AJ, Sauna Man SF · <a href="mailto:support@saunaman-sf.com" style="color:#1d1d1f">support@saunaman-sf.com</a></p>`);
}

function notifyOwnerGearOrder(order) {
  return send({ from: SENDER, to: OWNER, replyTo: order.email, subject: `New gear order to ship: ${money(order.total)} · ${order.shippingName || order.email}`, html: gearOwnerHtml(order) });
}
function sendGearReceipt(order, shipsWithin) {
  return send({ from: SENDER, to: order.email, replyTo: OWNER, subject: 'Your Sauna Man shop receipt', html: gearReceiptHtml(order, shipsWithin) });
}
function sendGearShipped(order) {
  return send({ from: SENDER, to: order.email, replyTo: OWNER, subject: 'Your Sauna Man order has shipped', html: gearShippedHtml(order) });
}

Object.assign(module.exports, { notifyOwnerGearOrder, sendGearReceipt, sendGearShipped, gearOwnerHtml, gearReceiptHtml, gearShippedHtml });
