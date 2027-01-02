import React, { useCallback, useEffect, useState } from 'react';
import classesApi from '../classesApi';

const ZONE = 'America/Los_Angeles';
const EMPTY = { title: 'Group Sauna Session', date: '', startTime: '18:00', duration: 60, locationName: '', locationAddress: '', details: '', capacity: 12, price: 30 };

const fmt = d => new Date(d).toLocaleString('en-US', { timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// Pacific date and 24h time strings for the edit form.
function pacificParts(d) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(d)).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, startTime: `${parts.hour}:${parts.minute}` };
}
const errMsg = e => e.response?.data?.error || e.message || 'Something went wrong';

// Admin "Classes" tab: drop-in group sauna sessions on AJ's API (separate admin sign-in there).
function AdminClasses() {
  const [authed, setAuthed] = useState(!!classesApi.defaults.headers.common['x-admin-token']);
  const [password, setPassword] = useState('');
  const [classes, setClasses] = useState([]);
  const [form, setForm] = useState(null); // { ...fields, _id? }
  const [roster, setRoster] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await classesApi.get('/admin/classes');
      setClasses(data); setAuthed(true);
    } catch (e) {
      if (e.response?.status === 403) setAuthed(false); else setMsg(errMsg(e));
    }
  }, []);

  useEffect(() => {
    // The dashboard login signs in to the classes API in the background; give it a moment.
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

  const save = async e => {
    e.preventDefault();
    setBusy(true); setMsg('');
    const body = { ...form, duration: Number(form.duration), capacity: Number(form.capacity), price: Number(form.price) };
    delete body._id;
    try {
      if (form._id) await classesApi.put(`/admin/classes/${form._id}`, body);
      else await classesApi.post('/admin/classes', body);
      setMsg(form._id ? 'Class updated.' : 'Class posted. It is now live on /classes.');
      setForm(null); load();
    } catch (err) { setMsg(errMsg(err)); } finally { setBusy(false); }
  };

  const edit = c => setForm({ _id: c._id, title: c.title, ...pacificParts(c.start), duration: c.duration, locationName: c.location.name, locationAddress: c.location.address, details: c.details, capacity: c.capacity, price: c.price });

  const showRoster = async c => {
    try { const { data } = await classesApi.get(`/admin/classes/${c._id}/roster`); setRoster(data); } catch (err) { setMsg(errMsg(err)); }
  };

  const cancel = async c => {
    const paid = c.paidSpots > 0;
    if (!window.confirm(`Cancel "${c.title}" on ${fmt(c.start)}?${paid ? `\n\nAll ${c.paidSpots} paid spot(s) (${'$' + c.revenue}) will be refunded in full and everyone gets a cancellation email.` : ''}`)) return;
    try {
      const { data } = await classesApi.post(`/admin/classes/${c._id}/cancel`, { refund: true });
      setMsg(`Cancelled. ${data.refunded} booking(s) refunded.${data.failed.length ? ` ${data.failed.length} refund(s) FAILED: ${data.failed.map(f => f.name).join(', ')}. Refund them in Stripe.` : ''}`);
      setRoster(null); load();
    } catch (err) { setMsg(errMsg(err)); }
  };

  const remove = async c => {
    if (!window.confirm(`Delete "${c.title}"? Only possible when nobody has booked.`)) return;
    try { await classesApi.delete(`/admin/classes/${c._id}`); setMsg('Class deleted.'); setRoster(null); load(); } catch (err) { setMsg(errMsg(err)); }
  };

  if (!authed) return (
    <form onSubmit={signIn} style={{ padding: 16 }}>
      <h3>Sign in to Classes</h3>
      <p style={{ color: '#6b7280' }}>Classes run on a separate server. Enter the admin password again.</p>
      <input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />{' '}
      <button className="btn btn-primary" type="submit">Sign in</button>
      {msg && <p role="alert">{msg}</p>}
    </form>
  );

  const field = (key, label, props = {}) => (
    <label style={{ display: 'block', marginBottom: 10 }}>{label}<br />
      {props.textarea
        ? <textarea rows={3} style={{ width: '100%' }} value={form[key]} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} />
        : <input style={{ width: '100%' }} {...props} value={form[key]} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} />}
    </label>
  );

  return (
    <div>
      {msg && <p role="status" style={{ background: '#fef3c7', padding: 10, borderRadius: 8 }}>{msg}</p>}
      {!form && <button className="btn btn-primary" style={{ marginBottom: 16 }} onClick={() => { setForm({ ...EMPTY }); setMsg(''); }}>+ Post a class</button>}

      {form && (
        <form onSubmit={save} style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 16, maxWidth: 560 }}>
          <h3 style={{ marginTop: 0 }}>{form._id ? 'Edit class' : 'Post a class'}</h3>
          {field('title', 'Title', { required: true })}
          <div style={{ display: 'flex', gap: 12 }}>
            <div style={{ flex: 1 }}>{field('date', 'Date', { type: 'date', required: true })}</div>
            <div style={{ flex: 1 }}>{field('startTime', 'Start time (Pacific)', { type: 'time', required: true })}</div>
            <div style={{ flex: 1 }}>{field('duration', 'Minutes', { type: 'number', min: 15, max: 480, required: true })}</div>
          </div>
          {field('locationName', 'Location name (shown publicly)', { required: true, placeholder: 'e.g. Marina Green' })}
          {field('locationAddress', 'Address (sent in the confirmation email)', { placeholder: 'Street address or landmark' })}
          {field('details', 'Notes / details (shown publicly and in the email)', { textarea: true })}
          <div style={{ display: 'flex', gap: 12 }}>
            <div style={{ flex: 1 }}>{field('capacity', 'Capacity (spots)', { type: 'number', min: 1, max: 100, required: true })}</div>
            <div style={{ flex: 1 }}>{field('price', 'Price per spot ($)', { type: 'number', min: 1, step: '0.01', required: true })}</div>
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : form._id ? 'Save changes' : 'Post class'}</button>{' '}
          <button className="btn" type="button" onClick={() => setForm(null)}>Cancel</button>
        </form>
      )}

      <ul className="admin-list">
        {classes.map(c => (
          <li key={c._id} style={{ display: 'block', opacity: c.cancelled ? 0.5 : 1 }}>
            <div>
              <strong>{c.title}</strong>{c.cancelled && <em> (cancelled)</em>}
              <span style={{ color: '#6b7280', marginLeft: 12 }}>{fmt(c.start)} · {c.duration} min · {c.location.name}</span>
            </div>
            <div style={{ color: '#6b7280', fontSize: '0.9rem', margin: '4px 0' }}>
              {c.paidSpots} paid / {c.capacity} spots · {c.spotsLeft} left{c.reserved > c.paidSpots ? ` (${c.reserved - c.paidSpots} in checkout)` : ''} · ${c.price}/spot · ${c.revenue} collected
            </div>
            <button className="btn" onClick={() => showRoster(c)}>Roster</button>{' '}
            {!c.cancelled && <><button className="btn" onClick={() => edit(c)}>Edit</button>{' '}
              <button className="btn" onClick={() => cancel(c)}>Cancel class</button>{' '}</>}
            {c.paidSpots === 0 && <button className="btn" onClick={() => remove(c)}>Delete</button>}
          </li>
        ))}
        {classes.length === 0 && <p style={{ color: '#6b7280', padding: 16 }}>No classes yet. Post one and it appears on /classes, the homepage and the nav.</p>}
      </ul>

      {roster && (
        <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginTop: 16 }}>
          <h3 style={{ marginTop: 0 }}>Roster: {roster.class.title} · {fmt(roster.class.start)}</h3>
          <p>{roster.class.paidSpots} paid spots of {roster.class.capacity}</p>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Name', 'Email', 'Phone', 'Spots', 'Paid', 'Status'].map(h => <th key={h} style={{ textAlign: 'left', borderBottom: '1px solid #e5e7eb' }}>{h}</th>)}</tr></thead>
            <tbody>
              {roster.bookings.map(b => (
                <tr key={b._id}>
                  <td>{b.name}</td><td><a href={`mailto:${b.email}`}>{b.email}</a></td><td><a href={`tel:${b.phone}`}>{b.phone}</a></td>
                  <td>{b.quantity}</td><td>${b.amount}</td><td>{b.status === 'pending' ? 'in checkout' : b.status}</td>
                </tr>
              ))}
              {roster.bookings.length === 0 && <tr><td colSpan={6} style={{ color: '#6b7280' }}>No bookings yet.</td></tr>}
            </tbody>
          </table>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => setRoster(null)}>Close</button>
        </div>
      )}
    </div>
  );
}

export default AdminClasses;
