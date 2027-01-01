// Shared HTTP + OAuth helpers for platform connectors.
import crypto from 'node:crypto';
import { classifyHttpError, ConnectorError } from './base.js';
import { currentEnv } from '../lib/appkeys.js';

export async function request(fetchImpl, url, { method = 'GET', headers = {}, json, form, body, raw = false } = {}) {
  let res;
  const h = { ...headers };
  let payload = body;
  if (json !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(json); }
  if (form) { h['Content-Type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(form).toString(); }
  try { res = await fetchImpl(url, { method, headers: h, body: payload }); } catch (e) { throw new ConnectorError(`Network error: ${e.message}`, { retryable: true, code: 'network' }); }
  if (!res.ok) throw classifyHttpError(res.status, await res.text().catch(() => ''));
  if (raw) return res;
  const t = await res.text();
  return t ? JSON.parse(t) : {};
}

export function pkcePair() {
  const verifier = crypto.randomBytes(48).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
}

// OAuth endpoints and scopes per provider (official authorization flows only).
export const OAUTH = {
  linkedin: { authorize: 'https://www.linkedin.com/oauth/v2/authorization', token: 'https://www.linkedin.com/oauth/v2/accessToken', scopes: ['r_organization_admin', 'w_organization_social', 'r_organization_social', 'rw_organization_admin'], env: 'LINKEDIN' },
  meta: { authorize: 'https://www.facebook.com/{v}/dialog/oauth', token: 'https://graph.facebook.com/{v}/oauth/access_token', scopes: ['pages_show_list', 'pages_manage_posts', 'pages_read_engagement', 'read_insights', 'instagram_basic', 'instagram_content_publish', 'instagram_manage_insights', 'business_management'], env: 'META' },
  threads: { authorize: 'https://threads.net/oauth/authorize', token: 'https://graph.threads.net/oauth/access_token', scopes: ['threads_basic', 'threads_content_publish', 'threads_manage_insights'], env: 'THREADS' },
  youtube: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scopes: ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'], env: 'GOOGLE', extra: { access_type: 'offline', prompt: 'consent' } },
  pinterest: { authorize: 'https://www.pinterest.com/oauth/', token: 'https://api.pinterest.com/v5/oauth/token', scopes: ['boards:read', 'pins:read', 'pins:write', 'user_accounts:read'], env: 'PINTEREST', basicAuth: true },
  // Ads accounts, connected once by an admin in Connect apps (tokens stored encrypted in app keys)
  linkedin_ads: { authorize: 'https://www.linkedin.com/oauth/v2/authorization', token: 'https://www.linkedin.com/oauth/v2/accessToken', scopes: ['rw_ads', 'r_ads', 'r_ads_reporting', 'w_organization_social', 'r_organization_social'], env: 'LINKEDIN' },
  google_ads: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scopes: ['https://www.googleapis.com/auth/adwords'], env: 'GOOGLE', extra: { access_type: 'offline', prompt: 'consent' } },
  x: { authorize: 'https://x.com/i/oauth2/authorize', token: 'https://api.x.com/2/oauth2/token', scopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'], env: 'X', pkce: true, basicAuth: true },
};
// Which OAuth provider connects which SampBuzz platform(s).
export const PROVIDER_FOR = { linkedin: 'linkedin', facebook: 'meta', instagram: 'meta', threads: 'threads', youtube: 'youtube', pinterest: 'pinterest', x: 'x' };

export function clientFor(provider, env = currentEnv()) {
  const p = OAUTH[provider];
  return { id: env[`${p.env}_CLIENT_ID`] || env[`${p.env}_APP_ID`], secret: env[`${p.env}_CLIENT_SECRET`] || env[`${p.env}_APP_SECRET`] };
}

export function authorizeUrl(provider, { redirectUri, state, codeChallenge, env = currentEnv(), graphVersion = 'v21.0' }) {
  const p = OAUTH[provider];
  const c = clientFor(provider, env);
  if (!c.id) throw new ConnectorError(`${provider} app credentials are not configured`, { code: 'not_configured' });
  const u = new URL(p.authorize.replace('{v}', graphVersion));
  u.search = new URLSearchParams({ response_type: 'code', client_id: c.id, redirect_uri: redirectUri, scope: p.scopes.join(provider === 'pinterest' || provider === 'meta' || provider === 'threads' ? ',' : ' '), state, ...(p.extra || {}), ...(p.pkce ? { code_challenge: codeChallenge, code_challenge_method: 'S256' } : {}) }).toString();
  return u.toString();
}

export async function exchangeCode(provider, { code, redirectUri, codeVerifier, fetchImpl = fetch, env = currentEnv(), graphVersion = 'v21.0' }) {
  const p = OAUTH[provider];
  const c = clientFor(provider, env);
  const form = { grant_type: 'authorization_code', code, redirect_uri: redirectUri, ...(p.pkce ? { code_verifier: codeVerifier, client_id: c.id } : {}), ...(p.basicAuth ? {} : { client_id: c.id, client_secret: c.secret }) };
  const headers = p.basicAuth ? { Authorization: 'Basic ' + Buffer.from(`${c.id}:${c.secret}`).toString('base64') } : {};
  const t = await request(fetchImpl, p.token.replace('{v}', graphVersion), { method: 'POST', form, headers });
  return { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000) : null, scope: t.scope };
}

export async function refreshAccessToken(provider, { refreshToken, fetchImpl = fetch, env = currentEnv() }) {
  const p = OAUTH[provider];
  const c = clientFor(provider, env);
  const headers = p.basicAuth ? { Authorization: 'Basic ' + Buffer.from(`${c.id}:${c.secret}`).toString('base64') } : {};
  const form = { grant_type: 'refresh_token', refresh_token: refreshToken, ...(p.basicAuth ? (p.pkce ? { client_id: c.id } : {}) : { client_id: c.id, client_secret: c.secret }) };
  const t = await request(fetchImpl, p.token, { method: 'POST', form, headers });
  return { accessToken: t.access_token, refreshToken: t.refresh_token || refreshToken, expiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000) : null };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
