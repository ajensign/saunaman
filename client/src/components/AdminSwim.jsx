import React, { useCallback, useEffect, useState } from 'react';
import classesApi from '../classesApi';

// Admin "Swim" tab: swim coaching requests and shop (gear) orders (both on AJ's API, same sign-in as Classes).
const ZONE = 'America/Los_Angeles';
const fmt = d => new Date(d).toLocaleString('en-US', { timeZone: ZONE, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const money = n => `$${Number(n || 0).toFixed(2).replace(/\.00$/, '')}`;
const errMsg = e => e.response?.data?.error || e.message || 'Something went wrong';
const addr = a => (a ? [a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(', '), a.country].filter(Boolean).join(' · ') : '');

function AdminSwim() {
  const [authed, setAuthed] = useState(!!classesApi.defaults.headers.common['x-admin-token']);
  const [password, setPassword] = useState('');
  const [view, setView] = useState('requests');
  const [requests, setRequests] = useState([]);
  const [orders, setOrders] = useState([]);
  const [ful, setFul] = useState({}); // { [orderId]: { supplierOrderId, carrier, trackingNumber } }
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const [r, o] = await Promise.all([classesApi.get('/admin/swim/requests'), classesApi.get('/gear-orders')]);
      setRequests(r.data); setOrders(o.data); setAuthed(true);
    } catch (e) {
      if (e.response?.status === 403) setAuthed(false); else setMsg(errMsg(e));
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(load, classesApi.defaults.headers.common['x-admin-token'] ? 0 : 800);
    return () => clearTimeout(t);
  }, [load]);

  const signIn = async e => {
    e.preventDefault();
    try {
      const { data } = await classesApi.post('/admin/verify', { path: window.location.pathname, password });
      if (!data.valid) { setMsg('Incorrect password'); return; }
      classesApi.defaults.headers.common['x-admin-token'] = data.token;
      setPassword(''); setMsg(''); load();
    } catch (err) { setMsg(errMsg(err)); }
  };

  const setF = (id, k, v) => setFul(f => ({ ...f, [id]: { ...(f[id] || {}), [k]: v } }));
  const ship = async o => {
    const f = ful[o._id] || {};
    const t = (f.trackingNumber || '').trim();
    if (!window.confirm(`Mark order for ${o.shippingName || o.buyerEmail} shipped${t ? ` with tracking ${t}` : ''}? The buyer gets an email.`)) return;
    try {
      const { data } = await classesApi.post(`/gear-orders/${o._id}/fulfill`, { supplierOrderId: f.supplierOrderId || '', carrier: f.carrier || '', trackingNumber: t });
      setMsg(data.emailed ? 'Marked shipped. Buyer emailed.' : 'Marked shipped, but the email to the buyer failed.');
      load();
    } catch (err) { setMsg(errMsg(err)); }
  };

  if (!authed) return (
    <form onSubmit={signIn} style={{ padding: 16 }}>
      <h3>Sign in to Swim</h3>
      <p style={{ color: '#6b7280' }}>Swim runs on the same separate server as Classes. Enter the admin password again.</p>
      <input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />{' '}
      <button className="btn btn-primary" type="submit">Sign in</button>
      {msg && <p role="alert">{msg}</p>}
    </form>
  );

  const toShip = orders.filter(o => o.status === 'paid-unfulfilled').length;

  return (
    <div>
      {msg && <p role="status" style={{ background: '#fef3c7', padding: 10, borderRadius: 8 }}>{msg}</p>}
      <div style={{ marginBottom: 16 }}>
        <button className={`btn ${view === 'requests' ? 'btn-primary' : ''}`} onClick={() => setView('requests')}>Swim requests ({requests.length})</button>{' '}
        <button className={`btn ${view === 'orders' ? 'btn-primary' : ''}`} onClick={() => setView('orders')}>Gear orders{toShip ? ` (${toShip} to ship)` : ''}</button>{' '}
        <button className="btn" onClick={load}>Refresh</button>
      </div>

      {view === 'requests' && (
        <ul className="admin-list">
          {requests.map(r => (
            <li key={r._id} style={{ display: 'block' }}>
              <div><strong>{r.name}</strong><span style={{ color: '#6b7280', marginLeft: 12 }}>{fmt(r.createdAt)}</span></div>
              <div style={{ fontSize: '0.9rem', margin: '4px 0' }}>
                <a href={`mailto:${r.email}`}>{r.email}</a> · <a href={`tel:${r.phone}`}>{r.phone}</a> · {r.experience}
              </div>
              <div style={{ fontSize: '0.9rem' }}>
                {r.package?.label} ({money(r.package?.price)})
                {r.gear?.length > 0 && <> · Gear (pickup): {r.gear.map(g => `${g.label} ${money(g.price)}`).join(', ')}</>}
                {' '}· <strong>Est. {money(r.estimatedTotal)}</strong>
              </div>
              <div style={{ color: '#374151', fontSize: '0.9rem', marginTop: 4, whiteSpace: 'pre-wrap' }}><em>When:</em> {r.availability}{r.goals ? <><br /><em>Goals:</em> {r.goals}</> : null}</div>
            </li>
          ))}
          {requests.length === 0 && <p style={{ color: '#6b7280', padding: 16 }}>No swim requests yet. They come from /swim.</p>}
        </ul>
      )}

      {view === 'orders' && (
        <ul className="admin-list">
          {orders.map(o => (
            <li key={o._id} style={{ display: 'block' }}>
              <div>
                <strong>{o.shippingName || o.buyerName || o.buyerEmail}</strong>
                <span style={{ color: '#6b7280', marginLeft: 12 }}>{fmt(o.paidAt || o.createdAt)}</span>
                <span style={{ marginLeft: 12, fontWeight: 600, color: o.status === 'shipped' ? '#059669' : '#b45309' }}>{o.status === 'shipped' ? 'Shipped' : 'To ship'}</span>
              </div>
              <div style={{ fontSize: '0.9rem', margin: '4px 0' }}>
                {o.items.map(i => `${i.name} × ${i.quantity}`).join(', ')} · Subtotal {money(o.subtotal)} · Shipping {o.shipping ? money(o.shipping) : 'free'} · <strong>{money(o.total)}</strong>
              </div>
              <div style={{ fontSize: '0.9rem' }}>
                Supplier cost {money(o.supplierCost)} · Stripe fee ~{money(o.estStripeFee)} · <strong>Est. margin {money(o.estimatedMargin)}</strong>
              </div>
              <div style={{ fontSize: '0.85rem', color: '#374151', margin: '4px 0' }}>
                To buy: {o.toBuy.map((b, k) => <span key={b.id}>{k > 0 && ', '}{b.supplierUrl ? <a href={b.supplierUrl} target="_blank" rel="noopener noreferrer">{b.supplierName}</a> : b.supplierName} × {b.quantity} (~{money(b.supplierCost)} ea)</span>)}
              </div>
              <div style={{ fontSize: '0.9rem' }}>Ship to: {addr(o.shippingAddress)}</div>
              <div style={{ fontSize: '0.9rem', color: '#6b7280' }}><a href={`mailto:${o.buyerEmail}`}>{o.buyerEmail}</a>{o.phone ? ` · ${o.phone}` : ''}</div>
              {o.status === 'shipped'
                ? <div style={{ fontSize: '0.9rem', color: '#6b7280', marginTop: 4 }}>Shipped {fmt(o.shippedAt)}{o.carrier ? ` · ${o.carrier}` : ''}{o.trackingNumber ? ` · Tracking ${o.trackingNumber}` : ''}{o.supplierOrderId ? ` · Supplier order ${o.supplierOrderId}` : ''}</div>
                : <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <input placeholder="Supplier order # (optional)" value={ful[o._id]?.supplierOrderId || ''} onChange={e => setF(o._id, 'supplierOrderId', e.target.value)} />
                    <input placeholder="Carrier (optional)" style={{ width: 120 }} value={ful[o._id]?.carrier || ''} onChange={e => setF(o._id, 'carrier', e.target.value)} />
                    <input placeholder="Tracking number (optional)" value={ful[o._id]?.trackingNumber || ''} onChange={e => setF(o._id, 'trackingNumber', e.target.value)} />
                    <button className="btn btn-primary" onClick={() => ship(o)}>Mark shipped</button>
                  </div>}
            </li>
          ))}
          {orders.length === 0 && <p style={{ color: '#6b7280', padding: 16 }}>No paid gear orders yet. They come from /shop.</p>}
        </ul>
      )}
    </div>
  );
}

export default AdminSwim;
