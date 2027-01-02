// Emails for drop-in classes, sent through Resend from the site's usual sender.
const { Resend } = require('resend');
const rules = require('./classRules');

const SENDER = 'Sauna Man SF <support@saunaman-sf.com>';
const OWNER = 'support@saunaman-sf.com';
const WHAT_TO_BRING = 'Swimsuit, towel, warm layers, sandals and a water bottle.';
const ARRIVAL = 'Please arrive 10 minutes early to check in with AJ. Sessions start on time. The cold dip is always optional.';

let client;
const resend = () => (client ||= new Resend(process.env.RESEND_API_KEY));

const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = n => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;
const contactLine = () => {
  const phone = process.env.CLASSES_CONTACT_PHONE;
  return `AJ, Sauna Man SF · <a href="mailto:support@saunaman-sf.com" style="color:#1d1d1f">support@saunaman-sf.com</a>${phone ? ` · ${esc(phone)}` : ''}`;
};

function confirmationHtml(booking, cls) {
  const when = rules.formatWhen(cls.start, cls.duration);
  const maps = rules.mapsUrl(cls.location);
  return `
  <div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;color:#1d1d1f">
    <h1 style="font-size:22px">You're booked: ${esc(cls.title)}</h1>
    <p>Hi ${esc(booking.name)}, thanks for booking. Here are the details.</p>
    <div style="background:#f4f4f6;padding:20px;border-radius:12px;margin:20px 0">
      <p style="margin:0 0 8px"><strong>${esc(cls.title)}</strong></p>
      <p style="margin:0 0 8px"><strong>When:</strong> ${esc(when)}</p>
      <p style="margin:0 0 8px"><strong>Where:</strong> ${esc(cls.location?.name)}${cls.location?.address ? `<br>${esc(cls.location.address)}` : ''}</p>
      <p style="margin:0 0 8px"><a href="${maps}" style="color:#1d1d1f">Open in Google Maps</a></p>
      <p style="margin:0 0 8px"><strong>Spots:</strong> ${booking.quantity} · <strong>Paid:</strong> ${money(booking.amount)}</p>
    </div>
    <p><strong>What to bring:</strong> ${WHAT_TO_BRING}</p>
    <p><strong>Arrival:</strong> ${ARRIVAL}</p>
    ${cls.details ? `<p style="white-space:pre-wrap"><strong>From AJ:</strong> ${esc(cls.details)}</p>` : ''}
    <p>Haven't signed the waiver yet? <a href="https://book.saunaman-sf.com/waiver" style="color:#1d1d1f">Sign it here</a> before you come.</p>
    <p>A calendar invite is attached. Questions or need to change something? Just reply to this email.</p>
    <p style="color:#636366;font-size:13px;margin-top:28px">${contactLine()}</p>
  </div>`;
}

async function sendClassConfirmation(booking, cls) {
  const ics = rules.buildClassICS(cls, booking);
  await resend().emails.send({
    from: SENDER,
    to: booking.email,
    replyTo: OWNER,
    subject: `You're booked: ${cls.title}, ${rules.formatWhen(cls.start, cls.duration).split(' · ')[0]}`,
    html: confirmationHtml(booking, cls),
    attachments: [{ filename: 'sauna-class.ics', content: Buffer.from(ics).toString('base64') }],
  });
  console.log(`Class confirmation sent to ${booking.email}`);
}

async function notifyOwnerClassBooking(booking, cls) {
  const spotsLeft = rules.spotsLeft(cls);
  await resend().emails.send({
    from: SENDER,
    to: OWNER,
    replyTo: booking.email,
    subject: `Class booking: ${booking.name} ×${booking.quantity} · ${cls.title}`,
    html: `
    <div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto">
      <h2>New class booking${booking.overCapacity ? ' (over capacity, check roster)' : ''}</h2>
      <p><strong>${esc(cls.title)}</strong><br>${esc(rules.formatWhen(cls.start, cls.duration))}<br>${esc(cls.location?.name)}</p>
      <p><strong>Name:</strong> ${esc(booking.name)}<br><strong>Email:</strong> ${esc(booking.email)}<br><strong>Phone:</strong> ${esc(booking.phone)}<br>
      <strong>Spots:</strong> ${booking.quantity} · <strong>Paid:</strong> ${money(booking.amount)}<br>
      <strong>Waiver accepted:</strong> ${new Date(booking.waiverAcceptedAt).toLocaleString('en-US', { timeZone: rules.ZONE })}</p>
      <p>${cls.reserved || 0} of ${cls.capacity} spots taken or held · ${spotsLeft} left.</p>
    </div>`,
  });
}

async function sendClassCancellation(booking, cls) {
  await resend().emails.send({
    from: SENDER,
    to: booking.email,
    replyTo: OWNER,
    subject: `Cancelled: ${cls.title}, ${rules.formatWhen(cls.start, cls.duration).split(' · ')[0]}`,
    html: `
    <div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;color:#1d1d1f">
      <h1 style="font-size:22px">This class is cancelled</h1>
      <p>Hi ${esc(booking.name)}, sorry: <strong>${esc(cls.title)}</strong> on ${esc(rules.formatWhen(cls.start, cls.duration))} is cancelled.</p>
      <p>Your ${money(booking.amount)} has been refunded to your card. It usually shows up within 5–10 business days.</p>
      <p>New dates go up at <a href="https://book.saunaman-sf.com/classes" style="color:#1d1d1f">book.saunaman-sf.com/classes</a>.</p>
      <p style="color:#636366;font-size:13px;margin-top:28px">${contactLine()}</p>
    </div>`,
  });
}

module.exports = { sendClassConfirmation, notifyOwnerClassBooking, sendClassCancellation, confirmationHtml, WHAT_TO_BRING, ARRIVAL };
