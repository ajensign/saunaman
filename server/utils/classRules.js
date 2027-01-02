// Pure validation and formatting for drop-in classes. No database, Stripe or email here.
const { DateTime } = require('luxon');

const ZONE = 'America/Los_Angeles';
const DEFAULT_PRICE = 30;
const DEFAULT_CAPACITY = 12;
const DEFAULT_DURATION = 60;
const MAX_QUANTITY = 4;

function bad(message) { const e = new Error(message); e.status = 400; return e; }
const str = v => (typeof v === 'string' ? v.trim() : '');

// Admin input: { title, date: 'YYYY-MM-DD', startTime: 'HH:MM' (Pacific), duration, locationName,
// locationAddress, details, capacity, price }. With `partial`, only the fields present are checked.
function parseClassInput(body = {}, { partial = false, reserved = 0 } = {}) {
  const out = {};
  const has = k => body[k] !== undefined;

  if (!partial || has('title')) {
    const title = str(body.title);
    if (title.length < 2 || title.length > 120) throw bad('Title must be 2–120 characters.');
    out.title = title;
  }
  if (!partial || has('date') || has('startTime')) {
    const date = str(body.date);
    const time = str(body.startTime);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad('Date must be YYYY-MM-DD.');
    if (!/^\d{1,2}:\d{2}$/.test(time)) throw bad('Start time must be HH:MM (24-hour, Pacific).');
    const dt = DateTime.fromFormat(`${date} ${time.padStart(5, '0')}`, 'yyyy-MM-dd HH:mm', { zone: ZONE });
    if (!dt.isValid) throw bad('Date or start time is not valid.');
    out.start = dt.toJSDate();
  }
  if (!partial || has('duration')) {
    const duration = has('duration') && body.duration !== '' ? Number(body.duration) : DEFAULT_DURATION;
    if (!Number.isInteger(duration) || duration < 15 || duration > 480) throw bad('Duration must be 15–480 minutes.');
    out.duration = duration;
  }
  if (!partial || has('locationName')) {
    const name = str(body.locationName);
    if (name.length < 2 || name.length > 120) throw bad('Location name must be 2–120 characters.');
    out['location.name'] = name;
  }
  if (!partial || has('locationAddress')) {
    const address = str(body.locationAddress);
    if (address.length > 300) throw bad('Address must be 300 characters or fewer.');
    out['location.address'] = address;
  }
  if (!partial || has('details')) {
    const details = str(body.details);
    if (details.length > 2000) throw bad('Details must be 2000 characters or fewer.');
    out.details = details;
  }
  if (!partial || has('capacity')) {
    const capacity = has('capacity') && body.capacity !== '' ? Number(body.capacity) : DEFAULT_CAPACITY;
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) throw bad('Capacity must be 1–100.');
    if (capacity < reserved) throw bad(`Capacity can't go below the ${reserved} spots already booked or held.`);
    out.capacity = capacity;
  }
  if (!partial || has('price')) {
    const price = has('price') && body.price !== '' ? Number(body.price) : DEFAULT_PRICE;
    if (!Number.isFinite(price) || price < 1 || price > 1000 || Math.round(price * 100) !== price * 100) throw bad('Price must be $1–$1000.');
    out.price = price;
  }
  return out;
}

// Turn dotted keys from parseClassInput into a nested document for create().
function toDocument(fields) {
  const doc = { location: {} };
  for (const [k, v] of Object.entries(fields)) {
    if (k.startsWith('location.')) doc.location[k.slice(9)] = v; else doc[k] = v;
  }
  return doc;
}

// Public booking input: { name, email, phone, quantity, waiverAccepted }.
function parseBookingInput(body = {}) {
  const name = str(body.name);
  const email = str(body.email).toLowerCase();
  const phone = str(body.phone);
  const quantity = Number(body.quantity ?? 1);
  if (name.length < 2 || name.length > 100) throw bad('Please enter your name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw bad('Please enter a valid email.');
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15 || phone.length > 30) throw bad('Please enter a valid phone number.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) throw bad(`You can book 1–${MAX_QUANTITY} spots at a time.`);
  if (body.waiverAccepted !== true) throw bad('Please accept the waiver to book.');
  return { name, email, phone, quantity };
}

const spotsLeft = cls => Math.max(0, (cls.capacity || 0) - (cls.reserved || 0));

function formatWhen(start, duration) {
  const s = DateTime.fromJSDate(new Date(start), { zone: ZONE });
  const e = s.plus({ minutes: duration || DEFAULT_DURATION });
  return `${s.toFormat('cccc, LLLL d')} · ${s.toFormat('h:mm a')}–${e.toFormat('h:mm a ZZZZ')}`;
}

const mapsUrl = location => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location?.address || location?.name || '')}`;

// What anyone can see on /classes. The street address is sent after booking.
function publicView(cls) {
  const left = spotsLeft(cls);
  return {
    _id: cls._id,
    title: cls.title,
    start: new Date(cls.start).toISOString(),
    duration: cls.duration,
    locationName: cls.location?.name || '',
    details: cls.details || '',
    price: cls.price,
    capacity: cls.capacity,
    spotsLeft: left,
    soldOut: left === 0,
    maxQuantity: Math.min(MAX_QUANTITY, left),
  };
}

// RFC 5545 text escaping.
const icsText = v => String(v || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = d => new Date(d).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
function foldLine(line) {
  const parts = [];
  let rest = line;
  while (rest.length > 74) { parts.push(rest.slice(0, 74)); rest = ' ' + rest.slice(74); }
  parts.push(rest);
  return parts.join('\r\n');
}

function buildClassICS(cls, booking, now = new Date()) {
  const start = new Date(cls.start);
  const end = new Date(start.getTime() + (cls.duration || DEFAULT_DURATION) * 60000);
  const where = [cls.location?.name, cls.location?.address].filter(Boolean).join(', ');
  const description = [
    `${booking.quantity} spot${booking.quantity > 1 ? 's' : ''} booked for ${booking.name}.`,
    cls.details || '',
    `Map: ${mapsUrl(cls.location)}`,
    'Questions: support@saunaman-sf.com',
  ].filter(Boolean).join('\n');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Sauna Man SF//Classes//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:class-${booking._id}@saunaman-sf.com`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(`${cls.title} · Sauna Man SF`)}`,
    `DESCRIPTION:${icsText(description)}`,
    `LOCATION:${icsText(where)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].map(foldLine).join('\r\n') + '\r\n';
}

module.exports = {
  ZONE, DEFAULT_PRICE, DEFAULT_CAPACITY, DEFAULT_DURATION, MAX_QUANTITY,
  parseClassInput, toDocument, parseBookingInput, spotsLeft, formatWhen, mapsUrl, publicView, buildClassICS,
};
