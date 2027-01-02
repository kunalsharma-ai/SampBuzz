// Signed ad tokens, member references and partner-traffic quality checks.
import crypto from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url');
const mac = (secret, s) => crypto.createHmac('sha256', secret).update(s).digest('base64url').slice(0, 32);
const safeEq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Every served ad carries a token; events and clicks are only counted for valid, fresh tokens,
// so nobody can forge impressions or clicks for a campaign.
export function signToken(secret, payload) {
  const body = b64(JSON.stringify({ ...payload, ts: Date.now() }));
  return `${body}.${mac(secret, 'ad:' + body)}`;
}
export function verifyToken(secret, token, maxAgeMs = 6 * 3600e3) {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig || !safeEq(sig, mac(secret, 'ad:' + body))) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return Date.now() - p.ts <= maxAgeMs ? p : null; } catch { return null; }
}

// A website's backend signs the logged-in member's opaque reference with the site's ads secret,
// so audience campaigns can run for members without any personal data reaching SampBuzz's browser code.
export function signMemberRef(siteSecret, memberRef, ttlSec = 3600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `${b64(memberRef)}.${exp}.${mac(siteSecret, `m:${memberRef}:${exp}`)}`;
}
export function verifyMemberRef(siteSecret, token) {
  if (!siteSecret || typeof token !== 'string') return null;
  const [r, exp, sig] = token.split('.');
  if (!r || !exp || !sig) return null;
  const ref = Buffer.from(r, 'base64url').toString();
  if (Number(exp) < Date.now() / 1000 || !safeEq(sig, mac(siteSecret, `m:${ref}:${exp}`))) return null;
  return ref;
}

// Partner click quality. Invalid clicks are recorded but never paid.
export function clickVerdict({ traffic, clicksToday = 0, maxPerDay = 3 }) {
  if (traffic !== 'human') return { valid: false, reason: traffic };
  if (clicksToday >= maxPerDay) return { valid: false, reason: 'repeat_clicks' };
  return { valid: true };
}
export function conversionVerdict({ msSinceClick, minMs = 5000 }) {
  if (msSinceClick < minMs) return { valid: false, reason: 'too_fast' };
  return { valid: true };
}
// Auto-pause a partner once enough traffic is in and the invalid share passes the threshold.
export const shouldAutoPause = ({ clicks, invalid }, threshold = 0.4, minClicks = 50) => clicks >= minClicks && invalid / clicks > threshold;

export const newCode = (n = 8) => { const abc = 'abcdefghijkmnpqrstuvwxyz23456789'; return [...crypto.randomBytes(n)].map((x) => abc[x % abc.length]).join(''); };
export const safeHttpUrl = (u) => { try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) ? x.toString() : null; } catch { return null; } };
