// Moderation console. Talks to /api/admin/* with the ADMIN_TOKEN as a bearer token.
import { apiUrl } from './api.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids.filter((k) => k != null)); return e; };
let token = sessionStorage.getItem('wr.admin') || '';
let filter = 'pending';

async function call(method, path, body) {
  const res = await fetch(apiUrl(path), { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) { let msg = `Error ${res.status}`; try { msg = (await res.json()).error || msg; } catch {} throw new Error(msg); }
  return res.headers.get('content-type')?.includes('json') ? res.json() : res.blob();
}

async function load() {
  const list = $('list'); list.replaceChildren(); $('status').textContent = 'Loading…';
  try {
    const { messages } = await call('GET', `/api/admin/messages?filter=${filter}`);
    $('status').textContent = messages.length ? '' : 'Nothing here.';
    for (const m of messages) {
      const li = el('li', {},
        el('div', { className: 'meta' }, el('span', { textContent: `No. ${String(m.serial).padStart(6, '0')}` }), el('span', { textContent: `${m.date} ${m.time} ${m.tz}` }),
          el('span', { className: `badge ${m.status}`, textContent: m.status }), m.holdReason ? el('span', { textContent: `held: ${m.holdReason}` }) : null),
        el('p', { className: 'body', textContent: m.body }),
        el('div', { className: 'muted', textContent: `— ${m.name}` }),
        m.reports.length ? el('div', { className: 'reports', textContent: `${m.reports.length} report(s): ${m.reports.map((r) => r.reason || '(no reason)').join(' · ')}` }) : null);
      const actions = el('div', { className: 'row-end' });
      for (const [status, label] of [['visible', 'Publish'], ['pending', 'Back to review'], ['hidden', 'Hide']]) {
        if (status === m.status) continue;
        const b = el('button', { textContent: label, className: status === 'visible' ? 'primary' : '' });
        b.onclick = async () => { b.disabled = true; try { await call('POST', `/api/admin/messages/${m.serial}`, { status }); load(); } catch (e) { b.textContent = e.message; } };
        actions.append(b);
      }
      li.append(actions); list.append(li);
    }
  } catch (e) { $('status').textContent = e.message; if (/Unauth/.test(e.message)) { $('console').hidden = true; } }
}
$('login').onsubmit = async (e) => {
  e.preventDefault(); token = $('token').value; $('login-error').textContent = '';
  try { await call('GET', '/api/admin/messages?filter=pending'); sessionStorage.setItem('wr.admin', token); $('console').hidden = false; $('login').hidden = true; load(); }
  catch (err) { $('login-error').textContent = err.message; }
};
for (const b of document.querySelectorAll('[data-filter]')) b.onclick = () => {
  filter = b.dataset.filter; document.querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); load();
};
if (token) { $('token').value = token; $('login').requestSubmit(); }
