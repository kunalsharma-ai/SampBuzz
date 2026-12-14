// First-party tracking helpers: UTM building, bot/link-scanner filtering, privacy-safe visitor hashing.
import crypto from 'node:crypto';

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

export function buildDestination(dest, utm = {}) {
  const u = new URL(dest);
  if (!['https:', 'http:'].includes(u.protocol)) throw new Error('Destination must be http(s)');
  for (const k of UTM_KEYS) if (utm[k]) u.searchParams.set(k, String(utm[k]).trim());
  return u.toString();
}

// Prevent open redirects: destination host must belong to the organization's verified domains.
export function isAllowedDestination(dest, allowedDomains = []) {
  let host;
  try { host = new URL(dest).hostname.toLowerCase(); } catch { return false; }
  return allowedDomains.some((d) => host === d.toLowerCase() || host.endsWith('.' + d.toLowerCase()));
}

// Link previewers and scanners fetch links automatically; they must not inflate click counts.
const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|linkedinbot|twitterbot|slackbot|whatsapp|telegrambot|discordbot|pinterest|embedly|preview|skypeuripreview|bitlybot|curl\/|wget\/|python-requests|python-urllib|go-http-client|axios\/|node-fetch|headlesschrome|phantomjs|lighthouse|safelinks|proofpoint|mimecast|barracuda/i;

export function classifyRequest({ method = 'GET', userAgent = '', purpose = '' }) {
  if (method === 'HEAD') return 'scanner';
  if (!userAgent) return 'bot';
  if (/prefetch|preview/i.test(purpose)) return 'prefetch';
  return BOT_RE.test(userAgent) ? 'bot' : 'human';
}

export function deviceCategory(ua = '') {
  if (/ipad|tablet|kindle|silk/i.test(ua)) return 'tablet';
  if (/mobi|iphone|android/i.test(ua)) return 'mobile';
  return 'desktop';
}

// Daily-rotating salt: the same visitor gets the same hash within one UTC day only.
// No raw IP address or user agent is ever stored.
export function visitorHash(secret, ip, ua, date = new Date()) {
  if (!secret) throw new Error('TRACKING_SECRET is required');
  const day = date.toISOString().slice(0, 10);
  const salt = crypto.createHmac('sha256', secret).update(day).digest();
  return crypto.createHmac('sha256', salt).update(`${ip}|${ua}`).digest('base64url').slice(0, 22);
}

export function newSlug(len = 7) {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const b = crypto.randomBytes(len);
  return [...b].map((x) => abc[x % abc.length]).join('');
}

export function referrerHost(ref) {
  try { return ref ? new URL(ref).hostname : null; } catch { return null; }
}
