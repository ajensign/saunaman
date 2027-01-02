import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import classesApi from '../classesApi';
import { SiteHeader, SiteFooter, money } from './Classes';
import '../styles/site.css';
import '../styles/site-extra.css';

// Sauna Man shop: products, prices and shipping come from the API (server/config/shopCatalog.js).
// Cart lives on this page; Stripe Checkout collects the US shipping address and phone.
export const useCatalog = () => {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    classesApi.get('/shop/catalog')
      .then(res => setCatalog(res.data))
      .catch(() => setError('Unable to load the shop right now. Please refresh in a moment.'));
  }, []);
  return { catalog, error };
};

const slug = c => c.toLowerCase().replace(/[^a-z0-9]+/g, '-');

function Shop() {
  const [params] = useSearchParams();
  const { catalog, error: loadError } = useCatalog();
  const [qty, setQty] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { document.title = 'Shop · Sauna Man SF'; }, []);
  useEffect(() => {
    if (catalog && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [catalog]);

  const products = catalog?.products || [];
  const max = catalog?.maxQuantityPerItem || 10;
  const subtotal = products.reduce((s, p) => s + (p.available ? p.price * (qty[p.id] || 0) : 0), 0);
  const ship = catalog?.shipping;
  const shipping = !ship || subtotal === 0 ? 0 : subtotal >= ship.freeAt ? 0 : ship.flat;
  const lines = products.filter(p => p.available && qty[p.id] > 0);

  const checkout = async () => {
    setSubmitting(true); setError('');
    try {
      const { data } = await classesApi.post('/shop/checkout', { items: lines.map(p => ({ id: p.id, quantity: qty[p.id] })) });
      window.location.assign(data.url);
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to start checkout. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div className="sm-site">
      <div className="page" id="top">
        <SiteHeader current="shop" />
        <main className="main">
          <section className="section">
            <div className="head">
              <p className="head__eyebrow">Sauna Man shop</p>
              <h1 style={{ font: 'var(--type-display)' }}>Gear for the heat and the cold.</h1>
              <p className="head__sub">Swim and sauna gear, shipped to your door anywhere in the US.{ship && ` Flat ${money(ship.flat)} shipping, free on orders ${money(ship.freeAt)}+.`}</p>
            </div>
            {params.get('canceled') && <p className="callout__lead" role="status">Checkout was cancelled and you have not been charged.</p>}
            {loadError && <p className="x-err" role="alert">{loadError}</p>}
            {!catalog && !loadError && <p role="status">Loading…</p>}
          </section>

          {catalog && catalog.categories.map(cat => {
            const items = products.filter(p => p.category === cat);
            if (!items.length) return null;
            return (
              <section className="section" id={slug(cat)} key={cat}>
                <div className="head">
                  <p className="head__eyebrow">{cat}</p>
                  {cat === 'Swim' && <p className="head__sub">A cold-water kit for 50s °F water: a thermal cap for warmth, tinted anti-fog goggles for seeing buoys and landmarks, and ear plugs to keep cold water out of your ears. <Link className="link" to="/swim">Swim coaching at Aquatic Park &rarr;</Link></p>}
                </div>
                <div className="cards sm-kit">
                  {items.map(p => (
                    <article key={p.id} className="sm-kit__item" style={{ opacity: p.available ? 1 : 0.7 }}>
                      {p.image && <img className="sm-kit__img" src={p.image} alt={p.name} loading="lazy" />}
                      <h3>{p.name}</h3>
                      <p className="fineprint">{p.description}</p>
                      <p className="x-price">{money(p.price)}</p>
                      {p.available ? (
                        <>
                          <label className="x-label" htmlFor={`shop-${p.id}`}>Quantity</label>
                          <select className="x-input" id={`shop-${p.id}`} value={qty[p.id] || 0} onChange={e => setQty(q => ({ ...q, [p.id]: Number(e.target.value) }))}>
                            {Array.from({ length: max + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                          </select>
                        </>
                      ) : <span className="chip">Coming soon</span>}
                    </article>
                  ))}
                </div>
              </section>
            );
          })}

          {catalog && (
            <section className="section" id="cart">
              <div className="head"><p className="head__eyebrow">Your cart</p></div>
              <div className="breakdown">
                <dl>
                  {lines.map(p => <div className="row" key={p.id}><dt>{p.name} × {qty[p.id]}</dt><dd>{money(p.price * qty[p.id])}</dd></div>)}
                  <div className="row"><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div>
                  <div className="row"><dt>US shipping<small>Flat {money(ship.flat)}, free on orders {money(ship.freeAt)}+</small></dt><dd>{subtotal === 0 ? '—' : shipping ? money(shipping) : 'Free'}</dd></div>
                  <div className="row row--total"><dt>Total</dt><dd>{money(subtotal + shipping)}</dd></div>
                </dl>
              </div>
              {error && <p className="x-err" role="alert">{error}</p>}
              <p className="x-hint">Ships to US addresses within {catalog.shipsWithin}. You'll pay securely with Stripe and enter your shipping address there.</p>
              <button type="button" className="x-cta" style={{ marginTop: 12 }} disabled={submitting || subtotal === 0} onClick={checkout}>
                {submitting ? 'Opening checkout…' : subtotal === 0 ? 'Choose items to check out' : `Checkout · ${money(subtotal + shipping)}`}
              </button>
            </section>
          )}
        </main>
        <SiteFooter />
      </div>
    </div>
  );
}

export default Shop;
