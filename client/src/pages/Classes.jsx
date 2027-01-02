import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import classesApi from '../classesApi';
import '../styles/site.css';
import '../styles/site-extra.css';

const ZONE = 'America/Los_Angeles';
const INSTAGRAM = 'https://www.instagram.com/saunamansf/';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const money = n => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;
export function classWhen(start, duration) {
  const s = new Date(start);
  const e = new Date(s.getTime() + (duration || 60) * 60000);
  const day = s.toLocaleDateString('en-US', { timeZone: ZONE, weekday: 'long', month: 'long', day: 'numeric' });
  const t = d => d.toLocaleTimeString('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' });
  return { day, time: `${t(s)}–${t(e)}` };
}

export function SiteHeader({ current = 'classes' }) {
  return (
    <header className="x-topnav">
      <Link className="x-logo" to="/" aria-label="Sauna Man home"><img className="x-logo__mark" src="/logo-mark.png" alt="Sauna Man logo" width="56" height="56" /></Link>
      <nav className="x-topnav__links" aria-label="Main">
        <Link to="/">Home</Link>
        <Link to="/classes" aria-current={current === 'classes' ? 'page' : undefined}>Classes</Link>
        <Link to="/private">Private sessions</Link>
        <Link to="/waiver">Waiver</Link>
      </nav>
      <Link className="x-cta" to="/classes">Book a class</Link>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="foot">
      <p><strong>Sauna Man SF</strong> · San Francisco · <a className="link" href="mailto:support@saunaman-sf.com">support@saunaman-sf.com</a> · <a className="link" href={INSTAGRAM} target="_blank" rel="noopener noreferrer">Instagram @saunamansf</a></p>
      <nav aria-label="Footer">
        <Link to="/waiver">Sign the waiver</Link>
        <Link to="/gift-cards">Gift cards</Link>
        <Link to="/private">Private sessions</Link>
        <Link to="/swim">Swim coaching</Link>
        <Link to="/shop">Shop</Link>
      </nav>
    </footer>
  );
}

function BookDialog({ cls, onClose }) {
  const [form, setForm] = useState({ name: '', email: '', phone: '', quantity: 1, waiver: false });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');
  const panelRef = useRef(null);
  const { day, time } = classWhen(cls.start, cls.duration);
  const maxQ = Math.max(1, cls.maxQuantity || 1);

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    panelRef.current?.querySelector('input')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const update = (k, v) => { setForm(f => ({ ...f, [k]: v })); setErrors(e => ({ ...e, [k]: '' })); };

  const submit = async e => {
    e.preventDefault();
    const errs = {};
    if (form.name.trim().length < 2) errs.name = 'Please enter your name.';
    if (!EMAIL_RE.test(form.email.trim())) errs.email = 'Please enter a valid email.';
    if (form.phone.replace(/\D/g, '').length < 10) errs.phone = 'Please enter a valid phone number.';
    if (!form.waiver) errs.waiver = 'Please accept the waiver to book.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSubmitting(true);
    setServerError('');
    try {
      const { data } = await classesApi.post(`/classes/${cls._id}/checkout`, {
        name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim(), quantity: Number(form.quantity), waiverAccepted: true,
      });
      window.location.assign(data.url);
    } catch (err) {
      setServerError(err.response?.data?.error || 'Unable to start checkout. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div className="x-book" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="x-book__panel" role="dialog" aria-modal="true" aria-labelledby="class-book-title" ref={panelRef} onSubmit={submit} noValidate>
        <div className="x-book__top">
          <div className="x-book__bar">
            <div>
              <p className="x-book__title" id="class-book-title">Book a spot: {cls.title}</p>
              <p className="x-steplabel">{day} · {time} · {cls.locationName}</p>
            </div>
            <button type="button" className="x-close" onClick={onClose} aria-label="Close">×</button>
          </div>
        </div>
        <div className="x-book__body">
          <div className="x-fields">
            <div className="x-field x-field--full">
              <label htmlFor="cl-name">Name</label>
              <input className="x-input" id="cl-name" autoComplete="name" value={form.name} aria-invalid={!!errors.name} onChange={e => update('name', e.target.value)} />
              <p className="x-err" aria-live="polite">{errors.name || ''}</p>
            </div>
            <div className="x-field">
              <label htmlFor="cl-email">Email</label>
              <input className="x-input" id="cl-email" type="email" autoComplete="email" value={form.email} aria-invalid={!!errors.email} onChange={e => update('email', e.target.value)} />
              <p className="x-err" aria-live="polite">{errors.email || ''}</p>
            </div>
            <div className="x-field">
              <label htmlFor="cl-phone">Phone</label>
              <input className="x-input" id="cl-phone" type="tel" autoComplete="tel" value={form.phone} aria-invalid={!!errors.phone} onChange={e => update('phone', e.target.value)} />
              <p className="x-err" aria-live="polite">{errors.phone || ''}</p>
            </div>
            <div className="x-field x-field--full">
              <label htmlFor="cl-qty">Spots <small>{money(cls.price)} each · up to {maxQ}</small></label>
              <select className="x-input" id="cl-qty" value={form.quantity} onChange={e => update('quantity', Number(e.target.value))}>
                {Array.from({ length: maxQ }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n} spot{n > 1 ? 's' : ''} · {money(cls.price * n)}</option>)}
              </select>
            </div>
          </div>
          <div className="x-group" style={{ marginTop: 16 }}>
            <label className="x-check">
              <input type="checkbox" id="cl-waiver" checked={form.waiver} aria-invalid={!!errors.waiver} onChange={e => update('waiver', e.target.checked)} />
              {' '}<span>I have read and agree to the <Link className="link" to="/waiver" target="_blank" rel="noopener noreferrer">Waiver, Release &amp; Booking Terms</Link>, for myself and everyone I'm booking for.</span>
            </label>
            <p className="x-err" aria-live="polite">{errors.waiver || ''}</p>
          </div>
          {serverError && <p className="x-err" role="alert">{serverError}</p>}
          <p className="x-hint">You'll pay securely with Stripe. Your confirmation email has the exact address, a map link and a calendar invite.</p>
        </div>
        <div className="x-book__foot">
          <button type="button" className="x-cta x-cta--quiet" onClick={onClose}>Cancel</button>
          <button type="submit" className="x-cta" disabled={submitting}>{submitting ? 'Opening checkout…' : `Continue to payment · ${money(cls.price * form.quantity)}`}</button>
        </div>
      </form>
    </div>
  );
}

function Classes() {
  const [params] = useSearchParams();
  const [classes, setClasses] = useState(null);
  const [error, setError] = useState('');
  const [booking, setBooking] = useState(null);

  const load = () => classesApi.get('/classes')
    .then(res => { setClasses(res.data); setError(''); })
    .catch(() => { setClasses([]); setError('Unable to load classes right now. Please refresh in a moment.'); });

  useEffect(() => { document.title = 'Classes · Sauna Man SF'; load(); }, []);

  return (
    <div className="sm-site">
      <div className="page" id="top">
        <SiteHeader />
        <main className="main">
          <section className="section">
            <div className="head">
              <p className="head__eyebrow">Drop-in classes</p>
              <h1 style={{ font: 'var(--type-display)' }}>Group sauna sessions.</h1>
              <p className="head__sub">Grab a spot in a group sauna session: heat, an optional cold dip, and good people. Book per spot, up to 4 at a time.</p>
            </div>
            {params.get('canceled') && <p className="callout__lead" role="status">Checkout was cancelled and you have not been charged. Your spot is released in about 30 minutes, or pick another class below.</p>}
            {error && <p className="x-err" role="alert">{error}</p>}
            {classes === null ? <p role="status">Loading classes…</p> : classes.length === 0 ? (
              <aside className="callout">
                <p className="callout__head">No classes posted right now</p>
                <p className="callout__lead">New dates drop on Instagram first. <a className="link" href={INSTAGRAM} target="_blank" rel="noopener noreferrer">Follow @saunamansf</a> or <Link className="link" to="/private">book a private session</Link>.</p>
              </aside>
            ) : (
              <div className="cards sm-classes">
                {classes.map(c => {
                  const { day, time } = classWhen(c.start, c.duration);
                  return (
                    <article key={c._id} className="sm-class">
                      <p className="head__eyebrow">{day}</p>
                      <h3>{c.title}</h3>
                      <p>{time} · {c.duration} min</p>
                      <p>{c.locationName}</p>
                      {c.details && <p className="fineprint" style={{ whiteSpace: 'pre-wrap' }}>{c.details}</p>}
                      <p className="x-price">{money(c.price)} <small className="fineprint">per spot</small></p>
                      {!c.soldOut && <p className="fineprint">{c.spotsLeft} of {c.capacity} spots left</p>}
                      {c.soldOut
                        ? <span className="chip">Sold out</span>
                        : <button type="button" className="x-cta" onClick={() => setBooking(c)}>Book a spot</button>}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          <section className="section">
            <div className="head">
              <p className="head__eyebrow">Good to know</p>
            </div>
            <div className="cards">
              <div><h3>What to bring</h3><p>Swimsuit, towel, warm layers, sandals and a water bottle.</p></div>
              <div><h3>Arrival</h3><p>Arrive 10 minutes early to check in. The cold dip is always optional.</p></div>
              <div><h3>Waiver</h3><p>Everyone in the sauna needs a signed <Link className="link" to="/waiver">waiver</Link>.</p></div>
            </div>
          </section>
        </main>
        <SiteFooter />
      </div>
      {booking && <BookDialog cls={booking} onClose={() => { setBooking(null); load(); }} />}
    </div>
  );
}

export default Classes;
