import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import classesApi from '../classesApi';
import { SiteHeader, SiteFooter, money } from './Classes';
import '../styles/site.css';
import '../styles/site-extra.css';

// Stripe Checkout returns here with ?session_id=cs_... The API verifies payment with Stripe,
// records the shop order and sends the receipt (once), then this page shows it.
function ShopOrderConfirmed() {
  const [params] = useSearchParams();
  const sessionId = params.get('session_id');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Order confirmed · Sauna Man SF';
    let tries = 0;
    let timer;
    let active = true;
    const check = async () => {
      try {
        const { data } = await classesApi.post('/shop/confirm', { sessionId });
        if (!active) return;
        setResult(data);
        if (data.status === 'pending' && tries++ < 10) timer = setTimeout(check, 2000);
      } catch (err) {
        if (active) setError(err.response?.data?.error || 'We could not confirm your order yet. If you were charged, your receipt is on its way.');
      }
    };
    if (sessionId) check(); else setError('Missing checkout session.');
    return () => { active = false; clearTimeout(timer); };
  }, [sessionId]);

  const paid = result && ['paid-unfulfilled', 'shipped'].includes(result.status);
  const a = result?.shippingAddress;

  return (
    <div className="sm-site">
      <div className="page">
        <SiteHeader current="shop" />
        <main className="main">
          <section className="section">
            {error && <><h1 style={{ font: 'var(--type-title)' }}>Almost there</h1><p role="alert">{error}</p><p>Questions? <a className="link" href="mailto:support@saunaman-sf.com">support@saunaman-sf.com</a></p></>}
            {!error && !result && <p role="status">Confirming your order…</p>}
            {result?.status === 'pending' && <p role="status">Waiting for payment confirmation from Stripe…</p>}
            {paid && (
              <div className="head">
                <p className="head__eyebrow">Order confirmed</p>
                <h1 style={{ font: 'var(--type-display)' }}>Thanks, your order is in.</h1>
                <div className="breakdown" style={{ marginTop: 24 }}>
                  <dl>
                    {result.items.map(i => <div className="row" key={i.id}><dt>{i.label} × {i.quantity}</dt><dd>{money(i.amount)}</dd></div>)}
                    <div className="row"><dt>Shipping</dt><dd>{result.shipping ? money(result.shipping) : 'Free'}</dd></div>
                    <div className="row row--total"><dt>Paid</dt><dd>{money(result.total)}</dd></div>
                  </dl>
                </div>
                {a && <p className="head__sub" style={{ marginTop: 16 }}>Shipping to {result.shippingName}, {[a.line1, a.line2, a.city, a.state, a.postal_code].filter(Boolean).join(', ')}.</p>}
                <p className="head__sub">It ships within {result.shipsWithin}. A receipt is on its way to {result.email}.</p>
                <p style={{ marginTop: 16 }}><Link className="x-cta x-cta--quiet" to="/shop">Back to the shop</Link></p>
              </div>
            )}
            {result && !paid && result.status !== 'pending' && <p role="alert">This checkout expired before payment. <Link className="link" to="/shop">Try again</Link>.</p>}
          </section>
        </main>
        <SiteFooter />
      </div>
    </div>
  );
}

export default ShopOrderConfirmed;
