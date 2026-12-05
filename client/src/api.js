
// HTTP helpers. When the client is hosted separately (e.g. Cloudflare Pages),
// build with VITE_SERVER_URL=https://your-server so API + WebSocket calls go there.

const SERVER = (import.meta.env.VITE_SERVER_URL || '').replace(/\/$/, '');

export const apiUrl = (p) => `${SERVER}${p}`;

// Resolve static assets relative to the app's deployment directory.
// Supports both Pages root and custom-domain subpath deployments.
export const assetUrl = (path) =>
  new URL(String(path).replace(/^\/+/, ''), document.baseURI).href;

export const wsUrl = () => {
  const base = SERVER || location.origin;
  return base.replace(/^http/, 'ws') + '/ws';
};

/** A random, private token that identifies this browser to the server. */
export function visitorToken() {
  let t = null;
  try { t = localStorage.getItem('wr.token'); } catch {}

  if (!t || !/^[a-f0-9]{48}$/.test(t)) {
    const b = new Uint8Array(24);
    crypto.getRandomValues(b);
    t = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    try { localStorage.setItem('wr.token', t); } catch {}
  }

  return t;
}

async function call(method, path, body) {
  const res = await fetch(apiUrl(path), {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });

  // A static-only host (e.g. Cloudflare Pages without the Worker) answers
  // /api/... with the HTML page itself. Treat that as "no server", never as data.
  if (res.ok && !/json/i.test(res.headers.get('content-type') || '')) {
    throw Object.assign(
      new Error('The lounge server is not reachable from this page.'),
      { status: 0, noServer: true }
    );
  }

  let data = {};
  try { data = await res.json(); } catch {}

  if (!res.ok) {
    throw Object.assign(
      new Error(data.error || `Request failed (${res.status})`),
      { status: res.status }
    );
  }

  return data;
}

export const api = {
  config: () => call('GET', '/api/config'),
  boardMessages: () => call('GET', '/api/messages/board'),
  messages: (before, limit = 20) =>
    call('GET', `/api/messages?limit=${limit}${before ? `&before=${before}` : ''}`),
  message: (serial) => call('GET', `/api/messages/${serial}`),
  submit: (payload) =>
    call('POST', '/api/messages', { ...payload, token: visitorToken() }),
  helpfulList: (limit = 25) =>
    call('GET', `/api/messages/helpful?limit=${limit}`),
  setHelpful: (serial, on) =>
    call('POST', `/api/messages/${serial}/helpful`, { token: visitorToken(), on }),
  voted: (serials) =>
    call('POST', '/api/messages/voted', { token: visitorToken(), serials }),
  weather: () => call('GET', '/api/weather'),
  reportMessage: (serial, reason) =>
    call('POST', `/api/messages/${serial}/report`, { token: visitorToken(), reason }),
};
