// WebSocket connection to the shared lounge, with automatic reconnection and
// server clock synchronisation.
import { wsUrl, visitorToken } from './api.js';

/* global __BUILD_ID__ */
const BUILD = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev';

export class Net extends EventTarget {
  constructor() {
    super();
    this.ws = null;
    this.offset = 0;            // serverTime - Date.now()
    this.bestRtt = Infinity;
    this.retry = 0;
    this.closedByUs = false;
    this.profile = { name: '', look: null };
    this.status = 'idle';
  }
  now() { return Date.now() + this.offset; }
  syncFrom(serverTime, rtt = 0) {
    if (!Number.isFinite(serverTime)) return; // never let a bad reply break the clock
    if (rtt <= this.bestRtt * 1.5 || this.bestRtt === Infinity) {
      this.bestRtt = Math.min(this.bestRtt, rtt || 1000);
      this.offset = serverTime + rtt / 2 - Date.now();
    }
  }
  setStatus(s) { this.status = s; this.dispatchEvent(new CustomEvent('status', { detail: s })); }

  connect(profile) {
    if (profile) this.profile = profile;
    this.closedByUs = false;
    this.setStatus(this.retry ? 'reconnecting' : 'connecting');
    const ws = this.ws = new WebSocket(wsUrl());
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: 'hello', token: visitorToken(), name: this.profile.name, look: this.profile.look, build: BUILD, at: this.where?.() || undefined }));
      this.ping();
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.ping(), 15_000);
    };
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.t === 'pong') { const rtt = Date.now() - msg.c; this.syncFrom(msg.s, rtt); return; }
      if (msg.t === 'welcome') { this.retry = 0; this.setStatus('connected'); this.syncFrom(msg.serverTime, 200); }
      if (msg.t === 'replaced') { this.closedByUs = true; this.setStatus('replaced'); }
      this.dispatchEvent(new CustomEvent(msg.t, { detail: msg }));
    };
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      if (this.closedByUs) { if (this.status !== 'replaced') this.setStatus('closed'); return; }
      this.setStatus('reconnecting');
      const delay = Math.min(15_000, 600 * 2 ** this.retry++) + Math.random() * 400;
      setTimeout(() => this.connect(), delay);
    };
    ws.onerror = () => {};
  }
  ping() { this.send({ t: 'ping', c: Date.now() }); }
  send(msg) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg)); }
  leave() { this.closedByUs = true; this.send({ t: 'leave' }); this.ws?.close(); }
}
