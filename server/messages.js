// Validation, automatic safeguards and public formatting for board messages.
// Message text is stored as plain text and must always be rendered with
// textContent / canvas fillText on the client - never as HTML.

import fs from 'node:fs';
import path from 'node:path';
import { LIMITS } from '../shared/config.js';

// Characters that are never useful in a message: control chars, zero-width
// joiners used for spoofing, and bidi overrides.
const STRIP = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/g;

export function cleanText(input, max) {
  if (typeof input !== 'string') return '';
  let s = input.normalize('NFC').replace(STRIP, '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  // Count user-perceived characters, not UTF-16 units.
  const chars = Array.from(s);
  if (chars.length > max) s = chars.slice(0, max).join('');
  return s;
}
export const charLength = (s) => Array.from(s).length;

const URL_RE = /(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|net|org|io|in|co|me|app|xyz|ly|gg|info|biz|link|site|online|tk|ru|cn)\b)/i;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const HANDLE_RE = /(^|\s)@[a-z0-9_.]{3,}/i;
const REPEAT_RE = /(.)\1{9,}/u;

let blocklist = null;
function loadBlocklist() {
  if (blocklist) return blocklist;
  const file = process.env.BLOCKLIST_FILE || path.resolve('server/blocklist.txt');
  try {
    blocklist = fs.readFileSync(file, 'utf8').split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith('#'));
  } catch { blocklist = []; }
  return blocklist;
}

function digitsIn(s) { return (s.match(/\d/g) || []).length; }

/**
 * Decide whether a message can go straight onto the board.
 * Returns null (publish) or a short reason it should wait for a moderator.
 */
export function holdReason(text, name, { premoderate = false } = {}) {
  const both = `${name} ${text}`;
  if (premoderate) return 'premoderation';
  if (URL_RE.test(both)) return 'link';
  if (EMAIL_RE.test(both)) return 'email';
  if (HANDLE_RE.test(both)) return 'handle';
  // Phone numbers, ID numbers etc: long digit runs (allowing separators).
  for (const run of both.match(/[+\d][\d\s\-().]{6,}\d/g) || []) if (digitsIn(run) >= 8) return 'number';
  if (REPEAT_RE.test(both)) return 'repetition';
  const lower = both.toLowerCase();
  for (const w of loadBlocklist()) {
    const re = new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'u');
    if (re.test(lower)) return 'language';
  }
  return null;
}

/** Validate a submission. Returns { ok, error?, name, body }. */
export function validateSubmission(payload) {
  if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid request.' };
  if (typeof payload.website === 'string' && payload.website.length) return { ok: false, error: 'Invalid request.' }; // honeypot
  const rawBody = typeof payload.message === 'string' ? payload.message : '';
  if (charLength(rawBody.trim()) > LIMITS.messageMax + 20) return { ok: false, error: `Messages can be up to ${LIMITS.messageMax} characters.` };
  const body = cleanText(rawBody, LIMITS.messageMax);
  if (!body) return { ok: false, error: 'The message is empty.' };
  if (!/[\p{L}\p{N}]/u.test(body)) return { ok: false, error: 'The message needs at least one letter or number.' };
  let name = payload.anonymous ? '' : cleanText(payload.name, LIMITS.nameMax);
  if (!name || /^anonymous$/i.test(name)) name = 'ANONYMOUS';
  return { ok: true, name, body };
}

// ---------------------------------------------------------------- formatting
export function makeFormatter(timeZone) {
  const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: 'short', year: 'numeric' });
  const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const label = process.env.TIMEZONE_LABEL || (timeZone === 'Asia/Kolkata' ? 'IST'
    : (new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || timeZone));
  return (iso) => {
    const d = new Date(iso);
    const parts = Object.fromEntries(dateFmt.formatToParts(d).map((p) => [p.type, p.value]));
    return {
      date: `${parts.day} ${String(parts.month).toUpperCase().slice(0, 3)} ${parts.year}`,
      time: timeFmt.format(d),
      tz: label,
    };
  };
}

/** What the public may see of a stored message. */
export function publicMessage(m, fmt) {
  if (!m) return null;
  const base = { serial: m.serial, ...fmt(m.createdAt), createdAt: m.createdAt };
  if (m.status === 'visible') return { ...base, status: 'visible', name: m.name, body: m.body, helpful: m.helpful || 0 };
  if (m.status === 'pending') return { ...base, status: 'pending' };
  return { ...base, status: 'withheld' };
}

export const serialLabel = (n) => `#${String(n).padStart(6, '0')}`;
