import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import classesApi from '../classesApi';
import { SiteHeader, SiteFooter, money } from './Classes';
import { useCatalog } from './Shop';
import heroImg from '../images/site/swim_aquatic_park_hero.jpg';
import crewImg from '../images/site/swim_crew_beach.jpg';
import '../styles/site.css';
import '../styles/site-extra.css';

// Open-water swim coaching at Aquatic Park, with a Swim kit teaser linking into /shop.
// Prices come from the API (server/utils/swimRules.js packages; gear from server/config/shopCatalog.js).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const WHO = [
  ['First-time Bay swimmers', 'Curious about the cove but not sure where to start. We take it one step at a time, from the first cold steps in.'],
  ['Pool swimmers moving to open water', 'You can swim laps. Now learn to sight, navigate and stay relaxed without a wall or a black line.'],
  ['Triathletes & event swimmers', 'Training for Alcatraz, the Trans Tahoe Relay, Bridge to Bridge or your next triathlon. Sharpen sighting, pacing and cold-water starts.'],
];

const STEPS = [
  ['01', 'Goals', 'A quick chat on the beach about your swimming background and what you want to get out of the water.'],
  ['02', 'Entry & breathing', 'How to get into cold water calmly, settle your breathing and find a comfortable rhythm.'],
  ['03', 'Stroke, sighting & navigation', 'Stroke tweaks for open water, sighting, and navigating the cove along the pier and the buoy line.'],
  ['04', 'Your solo plan', 'Leave with a plan for swimming on your own: where to go, how far and what to watch for.'],
];

const FAQ = [
  ['Do I need to be a strong swimmer?', 'You should be able to swim a few pool lengths without stopping. We go at your pace from there.'],
  ['How cold is the water?', 'In winter the Bay at Aquatic Park is usually in the low-to-mid 50s °F, and it warms into the 60s by late summer. A wetsuit is recommended for beginners.'],
  ['What if conditions are unsafe?', "If wind, fog, currents or water quality make it unsafe to swim, we'll reschedule for free."],
  ['Where do we meet?', 'On Aquatic Park beach near Hyde St & Jefferson St. AJ confirms the exact spot when he confirms your time.'],
  ['When do I pay?', 'After AJ confirms a time. Nothing is charged when you send a request.'],
];

const BRING = ['Wetsuit (recommended for beginners)', 'Bright swim cap', 'Goggles', 'Towel', 'Warm layers for after'];

function RequestForm({ options }) {
  const empty = { name: '', email: '', phone: '', experience: '', package: 'single', gear: [], availability: '', goals: '', website: '' };
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');
  const [done, setDone] = useState(null);

  const update = (k, v) => { setForm(f => ({ ...f, [k]: v })); setErrors(e => ({ ...e, [k]: '' })); };
  const toggleGear = id => setForm(f => ({ ...f, gear: f.gear.includes(id) ? f.gear.filter(g => g !== id) : [...f.gear, id] }));

  const pkg = options?.packages.find(p => p.id === form.package);
  const gearTotal = (options?.gear || []).filter(g => form.gear.includes(g.id)).reduce((s, g) => s + g.price, 0);
  const estimate = (pkg?.price || 0) + gearTotal;

  const submit = async e => {
    e.preventDefault();
    const errs = {};
    if (form.name.trim().length < 2) errs.name = 'Please enter your name.';
    if (!EMAIL_RE.test(form.email.trim())) errs.email = 'Please enter a valid email.';
    if (form.phone.replace(/\D/g, '').length < 10) errs.phone = 'Please enter a valid phone number.';
    if (!form.experience) errs.experience = 'Please choose your experience level.';
    if (!form.package) errs.package = 'Please choose a package.';
    if (form.availability.trim().length < 2) errs.availability = 'Please tell us which days and times work for you.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSubmitting(true);
    setServerError('');
    try {
      const { data } = await classesApi.post('/swim/requests', {
        name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim(), experience: form.experience,
        package: form.package, gear: form.gear, availability: form.availability.trim(), goals: form.goals.trim(), website: form.website,
      });
      setDone({ email: form.email.trim(), estimatedTotal: data.estimatedTotal ?? estimate });
      setForm(empty);
    } catch (err) {
      setServerError(err.response?.data?.error || 'Unable to send your request. Please try again or email support@saunaman-sf.com.');
    } finally { setSubmitting(false); }
  };

  if (done) return (
    <aside className="callout" role="status">
      <p className="callout__head">Request sent</p>
      <p className="callout__lead">Thanks! AJ will reply within 24 hours to confirm a time; payment is arranged after confirmation. A copy is on its way to {done.email}.</p>
      <p className="fineprint">Estimated total: {money(done.estimatedTotal)}. Nothing has been charged.</p>
      <button type="button" className="x-cta x-cta--quiet" onClick={() => setDone(null)}>Send another request</button>
    </aside>
  );

  if (!options) return <p role="status">Loading…</p>;

  return (
    <form className="sm-swim-form" onSubmit={submit} noValidate>
      <div className="x-fields">
        <div className="x-field x-field--full">
          <label htmlFor="sw-name">Name</label>
          <input className="x-input" id="sw-name" autoComplete="name" value={form.name} aria-invalid={!!errors.name} onChange={e => update('name', e.target.value)} />
          <p className="x-err" aria-live="polite">{errors.name || ''}</p>
        </div>
        <div className="x-field">
          <label htmlFor="sw-email">Email</label>
          <input className="x-input" id="sw-email" type="email" autoComplete="email" value={form.email} aria-invalid={!!errors.email} onChange={e => update('email', e.target.value)} />
          <p className="x-err" aria-live="polite">{errors.email || ''}</p>
        </div>
        <div className="x-field">
          <label htmlFor="sw-phone">Phone</label>
          <input className="x-input" id="sw-phone" type="tel" autoComplete="tel" value={form.phone} aria-invalid={!!errors.phone} onChange={e => update('phone', e.target.value)} />
          <p className="x-err" aria-live="polite">{errors.phone || ''}</p>
        </div>
        <div className="x-field">
          <label htmlFor="sw-exp">Experience level</label>
          <select className="x-input" id="sw-exp" value={form.experience} aria-invalid={!!errors.experience} onChange={e => update('experience', e.target.value)}>
            <option value="">Choose one</option>
            {options.experienceLevels.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
          <p className="x-err" aria-live="polite">{errors.experience || ''}</p>
        </div>
        <div className="x-field">
          <label htmlFor="sw-pkg">Package</label>
          <select className="x-input" id="sw-pkg" value={form.package} aria-invalid={!!errors.package} onChange={e => update('package', e.target.value)}>
            {options.packages.map(p => <option key={p.id} value={p.id}>{p.label} · {money(p.price)}</option>)}
          </select>
          <p className="x-err" aria-live="polite">{errors.package || ''}</p>
        </div>
        <div className="x-field x-field--full">
          <label htmlFor="sw-when">Preferred days/times <small>Mornings and weekends</small></label>
          <input className="x-input" id="sw-when" placeholder="e.g. Sat or Sun 8–10 AM, weekdays before 8" value={form.availability} aria-invalid={!!errors.availability} onChange={e => update('availability', e.target.value)} />
          <p className="x-err" aria-live="polite">{errors.availability || ''}</p>
        </div>
        <div className="x-field x-field--full">
          <label htmlFor="sw-goals">Goals <small>Optional</small></label>
          <textarea className="x-input" id="sw-goals" placeholder="e.g. First Bay swim, or training for Alcatraz in June" value={form.goals} onChange={e => update('goals', e.target.value)} />
        </div>
      </div>

      <fieldset className="sm-swim-gear">
        <legend className="x-label">Add gear — ready at your first session <small>Optional</small></legend>
        {options.gear.map(g => (
          <label className="x-check" key={g.id}>
            <input type="checkbox" checked={form.gear.includes(g.id)} onChange={() => toggleGear(g.id)} />
            {' '}<span>{g.label} · {money(g.price)}</span>
          </label>
        ))}
      </fieldset>

      {/* Honeypot: hidden from people, bots fill it. */}
      <input type="text" name="website" value={form.website} onChange={e => update('website', e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }} />

      <div className="breakdown" style={{ marginTop: 16 }}>
        <dl>
          <div className="row"><dt>{pkg?.label}<small>{pkg?.detail}</small></dt><dd>{money(pkg?.price || 0)}</dd></div>
          {gearTotal > 0 && <div className="row"><dt>Gear add-ons</dt><dd>{money(gearTotal)}</dd></div>}
          <div className="row row--total"><dt>Estimated total</dt><dd>{money(estimate)}</dd></div>
        </dl>
      </div>
      {serverError && <p className="x-err" role="alert">{serverError}</p>}
      <p className="x-hint">No payment now. AJ will reply within 24 hours to confirm a time; payment is arranged after confirmation.</p>
      <button type="submit" className="x-cta" disabled={submitting} style={{ marginTop: 12 }}>{submitting ? 'Sending…' : 'Send request'}</button>
    </form>
  );
}

// Swim kit teaser: Swim products from the shop catalog, linking into /shop.
function SwimKit() {
  const { catalog } = useCatalog();
  if (!catalog) return null;
  const items = catalog.products.filter(p => p.category === 'Swim');
  return (
    <div>
      <div className="cards sm-kit">
        {items.map(p => (
          <article key={p.id} className="sm-kit__item">
            <h3>{p.name}</h3>
            <p className="fineprint">{p.description}</p>
            <p className="x-price">{money(p.price)}</p>
            {!p.available && <span className="chip">Coming soon</span>}
          </article>
        ))}
      </div>
      <div className="x-ctas" style={{ marginTop: 16 }}>
        <Link className="x-cta" to="/shop#swim">Shop the Swim kit</Link>
      </div>
      <p className="x-hint" style={{ marginTop: 8 }}>Shipped to your door (US), flat {money(catalog.shipping.flat)} shipping, free on orders {money(catalog.shipping.freeAt)}+. Or add gear to your coaching request above and pick it up at your first session.</p>
    </div>
  );
}

function Swim() {
  const [options, setOptions] = useState(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    document.title = 'Open-Water Swim Coaching at Aquatic Park · Sauna Man SF';
    classesApi.get('/swim/options')
      .then(res => setOptions(res.data))
      .catch(() => setLoadError('Unable to load prices right now. Please refresh in a moment, or email support@saunaman-sf.com.'));
  }, []);

  useEffect(() => {
    if (options && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [options]);

  const single = options?.packages.find(p => p.id === 'single');
  const four = options?.packages.find(p => p.id === 'four-pack');

  return (
    <div className="sm-site">
      <div className="page" id="top">
        <SiteHeader current="swim" />
        <main className="main">
          <section className="hero">
            <img className="hero__img" src={heroImg} alt="A lone swimmer crossing the cove at Aquatic Park at sunrise, the curved pier and the Golden Gate behind" />
            <div className="hero__copy">
              <p className="hero__eyebrow">Open-Water Swim Coaching at Aquatic Park</p>
              <h1>Swim the Bay with confidence.</h1>
              <p className="hero__sub">1:1 open-water coaching in the cove at Aquatic Park with AJ Ensign. Mornings and weekends.</p>
              <div className="x-ctas">
                <a className="x-cta x-cta--light" href="#request">Request a session</a>
                <a className="x-cta x-cta--ghost" href="#kit">See the Swim kit</a>
              </div>
            </div>
          </section>

          {loadError && <p className="x-err" role="alert">{loadError}</p>}

          <section className="section" id="coach">
            <div className="x-split x-split--even">
              <figure className="x-photo x-photo--square">
                <img src={crewImg} alt="AJ and the morning swim crew smiling on the beach by the pier" loading="lazy" />
              </figure>
              <div className="x-letter">
                <p className="head__eyebrow">Your coach</p>
                <h2>AJ Ensign</h2>
                <p>Ironman finisher who swims the Bay most mornings. AJ coaches you one-on-one in the calm water of the cove, so you can get comfortable in the cold, find your rhythm and learn to swim it on your own.</p>
              </div>
            </div>
          </section>

          <section className="section" id="who">
            <div className="head">
              <p className="head__eyebrow">Who it's for</p>
              <h2>From first dip to race day.</h2>
            </div>
            <div className="cards">
              {WHO.map(([h, p]) => <div key={h}><h3>{h}</h3><p>{p}</p></div>)}
            </div>
          </section>

          <section className="section" id="session">
            <div className="head">
              <p className="head__eyebrow">How a session goes</p>
              <h2>60 minutes, one-on-one.</h2>
            </div>
            <div className="steps">
              {STEPS.map(([num, eyebrow, text]) => (
                <article className="step" key={num}>
                  <div className="step__intro"><p className="step__num">{num}</p><p className="step__eyebrow">{eyebrow}</p></div>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="section" id="pricing">
            <div className="head">
              <p className="head__eyebrow">Pricing &amp; where</p>
              <h2>Simple pricing.</h2>
            </div>
            <div className="cards">
              <div className="x-pkg"><h3>Single session</h3><p className="x-price">{single ? money(single.price) : '—'}</p><p className="fineprint">60-min 1:1</p></div>
              <div className="x-pkg"><h3>4-pack</h3><p className="x-price">{four ? money(four.price) : '—'}</p><p className="fineprint">Four 60-min 1:1 sessions</p></div>
              <div><h3>Where &amp; when</h3><p>Meet on Aquatic Park beach near Hyde St &amp; Jefferson St. Mornings and weekends.</p></div>
            </div>
          </section>

          <section className="section" id="bring">
            <div className="head">
              <p className="head__eyebrow">What to bring</p>
              <h2>Pack for the cold.</h2>
              <p className="head__sub">Winter water is usually in the low-to-mid 50s °F.</p>
            </div>
            <ul className="sm-swim-list">{BRING.map(b => <li key={b}>{b}</li>)}</ul>
          </section>

          <section className="section" id="request">
            <div className="head">
              <p className="head__eyebrow">Request a session</p>
              <h2>Tell us about your swimming.</h2>
              <p className="head__sub">AJ will reply within 24 hours to confirm a time; payment is arranged after confirmation.</p>
            </div>
            <RequestForm options={options} />
          </section>

          <section className="section" id="kit">
            <div className="head">
              <p className="head__eyebrow">Swim kit</p>
              <h2>Cold-water kit for 50s °F water.</h2>
              <p className="head__sub">A thermal cap adds warmth, tinted anti-fog goggles help you spot the buoys and the pier, and moldable ear plugs keep cold water out of your ears.</p>
            </div>
            <SwimKit />
          </section>

          <section className="section" id="faq">
            <div className="head">
              <p className="head__eyebrow">FAQ</p>
              <h2>Good to know.</h2>
            </div>
            <div className="x-faq">
              {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
            </div>
          </section>

          <section className="x-band" aria-label="Sauna">
            <h2>Warm up after in a Sauna Man sauna.</h2>
            <p>Book a private sauna session for your crew at Aquatic Park or anywhere around the Bay.</p>
            <Link className="x-cta x-cta--light" to="/private">Book a sauna</Link>
          </section>
        </main>
        <SiteFooter />
      </div>
    </div>
  );
}

export default Swim;
