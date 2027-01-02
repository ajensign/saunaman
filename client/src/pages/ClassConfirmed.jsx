import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import classesApi from '../classesApi';
import { SiteHeader, SiteFooter, classWhen, money } from './Classes';
import '../styles/site.css';
import '../styles/site-extra.css';

// Stripe Checkout returns here with ?session_id=cs_... The API verifies payment with Stripe
// and sends the confirmation email (once), then this page shows the details.
function ClassConfirmed() {
  const [params] = useSearchParams();
  const sessionId = params.get('session_id');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let tries = 0;
    let timer;
    let active = true;
    const check = async () => {
      try {
        const { data } = await classesApi.post('/classes/confirm', { sessionId });
        if (!active) return;
        setResult(data);
        if (data.status === 'pending' && tries++ < 10) timer = setTimeout(check, 2000);
      } catch (err) {
        if (active) setError(err.response?.data?.error || 'We could not confirm your booking yet. If you were charged, your confirmation email is on its way.');
      }
    };
    if (sessionId) check(); else setError('Missing checkout session.');
    return () => { active = false; clearTimeout(timer); };
  }, [sessionId]);

  const cls = result?.class;
  const when = cls && classWhen(cls.start, cls.duration);

  return (
    <div className="sm-site">
      <div className="page">
        <SiteHeader />
        <main className="main">
          <section className="section">
            {error && <><h1 style={{ font: 'var(--type-title)' }}>Almost there</h1><p role="alert">{error}</p><p>Questions? <a className="link" href="mailto:support@saunaman-sf.com">support@saunaman-sf.com</a></p></>}
            {!error && !result && <p role="status">Confirming your booking…</p>}
            {result?.status === 'pending' && <p role="status">Waiting for payment confirmation from Stripe…</p>}
            {result?.status === 'paid' && cls && (
              <div className="head">
                <p className="head__eyebrow">You're booked</p>
                <h1 style={{ font: 'var(--type-display)' }}>See you there, {result.name.split(' ')[0]}.</h1>
                <div className="breakdown" style={{ marginTop: 24 }}>
                  <dl>
                    <div className="row"><dt>Class</dt><dd>{cls.title}</dd></div>
                    <div className="row"><dt>When</dt><dd>{when.day} · {when.time}</dd></div>
                    <div className="row"><dt>Where</dt><dd>{cls.locationName}{cls.address && <><br /><small>{cls.address}</small></>}</dd></div>
                    <div className="row"><dt>Spots</dt><dd>{result.quantity}</dd></div>
                    <div className="row row--total"><dt>Paid</dt><dd>{money(result.amount)}</dd></div>
                  </dl>
                </div>
                <p style={{ marginTop: 16 }}><a className="link" href={cls.mapsUrl} target="_blank" rel="noopener noreferrer">Open in Google Maps</a></p>
                <p className="head__sub">A confirmation with a calendar invite is on its way to {result.email}. Haven't signed the waiver? <Link className="link" to="/waiver">Sign it here</Link>.</p>
                <p style={{ marginTop: 16 }}><Link className="link" to="/shop">Add to your session: shop sauna &amp; swim gear &rarr;</Link></p>
                <p style={{ marginTop: 16 }}><Link className="x-cta x-cta--quiet" to="/classes">Back to classes</Link></p>
              </div>
            )}
            {result && !['paid', 'pending'].includes(result.status) && <p role="alert">This checkout expired before payment. <Link className="link" to="/classes">Pick a class again</Link>.</p>}
          </section>
        </main>
        <SiteFooter />
      </div>
    </div>
  );
}

export default ClassConfirmed;
