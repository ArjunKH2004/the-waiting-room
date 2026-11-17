// Small in-memory sliding-window limiter. Good enough for a single server
// process; swap for a shared store if the server is ever scaled horizontally.
export class RateLimiter {
  constructor({ windowMs, max }) { this.windowMs = windowMs; this.max = max; this.hits = new Map(); }
  /** Returns 0 if allowed (and records the hit), otherwise ms until allowed. */
  take(key, now = Date.now()) {
    const list = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) { this.hits.set(key, list); return this.windowMs - (now - list[0]); }
    list.push(now);
    this.hits.set(key, list);
    return 0;
  }
  sweep(now = Date.now()) {
    for (const [k, list] of this.hits) {
      const keep = list.filter((t) => now - t < this.windowMs);
      if (keep.length) this.hits.set(k, keep); else this.hits.delete(k);
    }
  }
}
