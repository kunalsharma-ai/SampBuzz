// 2-step verification (authenticator app, email codes, recovery codes, admin rules) and Google / Microsoft sign-in.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose';
import { createApp } from '../src/app.js';
import { createMemoryRepo } from '../src/repo/memory.js';
import { createMemoryAdsStore } from '../src/ads/store.js';
import { createVault } from '../src/lib/vault.js';
import { localAuth, combinedVerifier, hashPassword } from '../src/auth/local.js';
import { hotp, verifyTotp, base32Encode, stepOf } from '../src/auth/totp.js';

const ENV = { VAULT_KEY: crypto.randomBytes(32).toString('base64'), EMAIL_FROM: 'no-reply@fr.test', EMAIL_API_URL: 'http://mail', EMAIL_API_KEY: 'k', GOOGLE_LOGIN_CLIENT_ID: 'g-client.apps.googleusercontent.com', GOOGLE_LOGIN_CLIENT_SECRET: 'gs', MS_LOGIN_CLIENT_ID: '11111111-2222-3333-4444-555555555555', MS_LOGIN_CLIENT_SECRET: 'ms', MS_LOGIN_TENANT: 'common' };
const outbox = []; const mail = async (_e, m) => { outbox.push(m); return {}; };
let server, base, store, idp, idpKid = 'g1', nextIdToken = null;
const lastCode = () => outbox.at(-1).subject.match(/\d{6}/)?.[0] || outbox.at(-1).html.match(/>(\d{6})</)[1];
const fakeFetch = async (url) => {
  if (String(url).includes('oauth2.googleapis.com/token') || String(url).includes('login.microsoftonline.com')) return new Response(JSON.stringify({ id_token: nextIdToken }), { status: 200, headers: { 'content-type': 'application/json' } });
  throw new Error('unexpected ' + url);
};
const idToken = (claims) => new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: idpKid }).setIssuedAt().setExpirationTime('5m').sign(idp.privateKey);

before(async () => {
  idp = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(idp.publicKey)), kid: idpKid, alg: 'RS256' };
  const ks = createLocalJWKSet({ keys: [jwk] });
  store = createMemoryAdsStore({ users: [], orgMembers: [] });
  const vault = createVault({ keyId: 't', key: ENV.VAULT_KEY });
  const auth = localAuth({ store, appBaseUrl: 'https://buzz.test', publicBaseUrl: 'https://buzz.test', vault, env: () => ENV, mail, attemptsPer15Min: 1000, fetchImpl: fakeFetch, jwks: { google: ks, microsoft: ks } });
  const resolveUser = async (c) => {
    const u = await store.col('users').findOne({ sub: c.sub }); if (!u) return null;
    const m = await store.col('orgMembers').find({ userId: u._id });
    return m.length || u.isConsoleAdmin ? { id: String(u._id), email: c.email, isConsoleAdmin: !!u.isConsoleAdmin, memberships: m.map((x) => ({ workspaceId: String(x.workspaceId), level: x.level, organizationIds: [] })), advertisers: [] } : null;
  };
  const app = createApp({ config: { trackingSecret: 's'.repeat(32) }, repo: createMemoryRepo(), verifyToken: combinedVerifier({ local: auth.verify }), resolveUser, extra: { public: [auth.pub], authed: [auth.authed], workspace: [auth.admin] } });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  // an active admin with a password
  const acc = await store.col('accounts').create({ email: 'admin@fr.test', name: 'Admin', kind: 'team', passHash: hashPassword('Admin-Strong-1'), pv: 1, emailVerified: true, status: 'active', failed: 0, workspaceId: 'w1' });
  const u = await store.col('users').create({ sub: `local:${acc._id}`, email: 'admin@fr.test', isConsoleAdmin: false });
  await store.col('orgMembers').create({ workspaceId: 'w1', userId: u._id, level: 'super_workspace', organizationIds: [] });
  await store.col('authSettings').create({ key: 'global', signup: 'approval', verifyEmail: true, autoDomains: ['fr.test'], autoLevel: 'executive', workspaceId: 'w1', mfa: 'optional', google: true, microsoft: true });
});
after(() => server.close());
const call = (p, body, { token, method } = {}) => fetch(base + p, { method: method || (body ? 'POST' : 'GET'), redirect: 'manual', headers: { 'content-type': 'application/json', 'x-workspace-id': 'w1', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
const j = async (r) => ({ s: r.status, b: await r.json() });
const login = async (email = 'admin@fr.test', password = 'Admin-Strong-1') => (await j(await call('/auth/login', { email, password }))).b;
const frag = (r) => Object.fromEntries(new URLSearchParams(new URL(r.headers.get('location')).hash.slice(1)));

test('totp: RFC 6238 test vector and drift window', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(hotp(secret, Math.floor(59 / 30)), '287082');
  assert.equal(hotp(secret, Math.floor(1111111109 / 30)), '081804');
  const now = Date.now(); const c = hotp(secret, stepOf(now) - 1);
  assert.equal(verifyTotp(secret, c, { now }), stepOf(now) - 1);
  assert.equal(verifyTotp(secret, c, { now, after: stepOf(now) - 1 }), -1, 'a used code cannot be replayed');
  assert.equal(verifyTotp(secret, hotp(secret, stepOf(now) - 3), { now }), -1);
});

let secret, recovery;
test('2fa: set up an authenticator app (QR + confirm) and get recovery codes', async () => {
  const t = (await login()).token;
  const st = await j(await call('/auth/2fa/totp/start', {}, { token: t }));
  assert.match(st.b.qrSvg, /^<svg/); assert.match(st.b.uri, /^otpauth:\/\/totp\/SampBuzz:admin%40fr\.test\?secret=/);
  secret = st.b.secret.replace(/ /g, '');
  const raw = (await store.col('accounts').findOne({ email: 'admin@fr.test' })).mfa.totp.pending;
  assert.notEqual(raw, secret, 'secret is stored encrypted');
  assert.equal((await call('/auth/2fa/totp/confirm', { code: '000000' }, { token: t })).status, 400);
  const ok = await j(await call('/auth/2fa/totp/confirm', { code: hotp(secret, stepOf()) }, { token: t }));
  assert.equal(ok.s, 200); assert.equal(ok.b.recoveryCodes.length, 10); recovery = ok.b.recoveryCodes;
  assert.ok(outbox.some((m) => /2-step verification is on/.test(m.subject)));
});

test('2fa: sign-in now asks for the code; wrong codes count, right code gives a session', async () => {
  const r = await login();
  assert.equal(r.mfa, true); assert.ok(!r.token); assert.deepEqual(r.methods, ['totp', 'recovery']); assert.equal(r.email, 'a•••@fr.test');
  assert.equal((await call('/me', null, { token: r.mfaToken })).status, 401, 'the 2-step ticket is not a session');
  assert.equal((await call('/auth/mfa/verify', { mfaToken: r.mfaToken, method: 'totp', code: '123456' })).status, 401);
  const v = await j(await call('/auth/mfa/verify', { mfaToken: r.mfaToken, method: 'totp', code: hotp(secret, stepOf() + 1) }));
  assert.equal(v.s, 200); assert.equal((await call('/me', null, { token: v.b.token })).status, 200);
  const again = await login();
  assert.equal((await call('/auth/mfa/verify', { mfaToken: again.mfaToken, method: 'totp', code: hotp(secret, stepOf() + 1) })).status, 401, 'same code cannot be used twice');
});

test('2fa: recovery code works once', async () => {
  const r = await login();
  const v = await j(await call('/auth/mfa/verify', { mfaToken: r.mfaToken, method: 'recovery', code: recovery[0].toUpperCase() }));
  assert.equal(v.s, 200); assert.equal(v.b.recoveryLeft, 9);
  const r2 = await login();
  assert.equal((await call('/auth/mfa/verify', { mfaToken: r2.mfaToken, method: 'recovery', code: recovery[0] })).status, 401);
});

test('2fa: email codes as a method', async () => {
  const r = await login(); const t = (await j(await call('/auth/mfa/verify', { mfaToken: r.mfaToken, method: 'recovery', code: recovery[1] }))).b.token;
  await call('/auth/2fa/email/start', {}, { token: t });
  assert.equal((await call('/auth/2fa/email/confirm', { code: lastCode() }, { token: t })).status, 200);
  const r2 = await login(); assert.ok(r2.methods.includes('email'));
  await call('/auth/mfa/email-code', { mfaToken: r2.mfaToken });
  const code = lastCode();
  assert.equal((await call('/auth/mfa/verify', { mfaToken: r2.mfaToken, method: 'email', code: code === '000000' ? '111111' : '000000' })).status, 401);
  assert.equal((await call('/auth/mfa/verify', { mfaToken: r2.mfaToken, method: 'email', code })).status, 200);
});

test('2fa: admin rule "everyone" forces setup before anything else; admin can reset a lost phone', async () => {
  const s = await store.col('authSettings').findOne({ key: 'global' }); await store.col('authSettings').update({ _id: s._id }, { mfa: 'everyone' });
  const acc = await store.col('accounts').create({ email: 'exec@fr.test', name: 'Exec', kind: 'team', passHash: hashPassword('Exec-Strong-22'), pv: 1, emailVerified: true, status: 'active', failed: 0, workspaceId: 'w1' });
  const u = await store.col('users').create({ sub: `local:${acc._id}`, email: 'exec@fr.test' }); await store.col('orgMembers').create({ workspaceId: 'w1', userId: u._id, level: 'executive', organizationIds: [] });
  const r = await login('exec@fr.test', 'Exec-Strong-22');
  assert.equal(r.mfaSetupRequired, true);
  assert.equal((await j(await call('/me', null, { token: r.token }))).b.mfaSetupRequired, true);
  assert.equal((await j(await call('/auth/admin/accounts', null, { token: r.token }))).b.error, 'mfa_setup_required', 'blocked until set up');
  const st = await j(await call('/auth/2fa/totp/start', {}, { token: r.token }));
  const done = await j(await call('/auth/2fa/totp/confirm', { code: hotp(st.b.secret.replace(/ /g, ''), stepOf()) }, { token: r.token }));
  assert.equal((await j(await call('/me', null, { token: done.b.token }))).b.mfaSetupRequired, false, 'the new session is unlocked');
  assert.equal((await j(await call('/auth/2fa/disable', { method: 'totp', password: 'Exec-Strong-22' }, { token: done.b.token }))).b.error, 'mfa_required');
  // admin resets exec's 2-step (lost phone)
  const a = await login(); const at = (await j(await call('/auth/mfa/verify', { mfaToken: a.mfaToken, method: 'recovery', code: recovery[2] }))).b.token;
  await call(`/auth/admin/accounts/${acc._id}/reset-2fa`, {}, { token: at });
  assert.equal((await call('/me', null, { token: done.b.token })).status, 401, 'old sessions end');
  assert.equal((await login('exec@fr.test', 'Exec-Strong-22')).mfaSetupRequired, true);
  await store.col('authSettings').update({ _id: s._id }, { mfa: 'optional' });
});

async function socialStart(p, q = '') {
  const r = await call(`/auth/social/${p}/start${q}`);
  assert.equal(r.status, 302); const u = new URL(r.headers.get('location'));
  return { state: u.searchParams.get('state'), nonce: (await store.col('authTokens').find({ purpose: 'social' })).at(-1).meta.nonce, url: u };
}
test('google: new person signs up with Google → auto-approved by domain → signed in', async () => {
  const s = await socialStart('google', '?as=team');
  assert.equal(s.url.origin + s.url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(s.url.searchParams.get('redirect_uri'), 'https://buzz.test/api/v1/auth/social/google/callback');
  assert.equal(s.url.searchParams.get('code_challenge_method'), 'S256');
  nextIdToken = await idToken({ iss: 'https://accounts.google.com', aud: ENV.GOOGLE_LOGIN_CLIENT_ID, sub: 'g-123', email: 'riya@fr.test', email_verified: true, name: 'Riya', nonce: s.nonce });
  const f = frag(await call(`/auth/social/google/callback?code=abc&state=${s.state}`));
  assert.ok(f.token, JSON.stringify(f));
  assert.equal((await j(await call('/me', null, { token: f.token }))).b.memberships[0].level, 'executive');
  // second time: same Google account → same SampBuzz account
  const s2 = await socialStart('google');
  nextIdToken = await idToken({ iss: 'https://accounts.google.com', aud: ENV.GOOGLE_LOGIN_CLIENT_ID, sub: 'g-123', email: 'riya@fr.test', email_verified: true, nonce: s2.nonce });
  assert.ok(frag(await call(`/auth/social/google/callback?code=abc&state=${s2.state}`)).token);
  assert.equal(await store.col('accounts').count({ email: 'riya@fr.test' }), 1);
});

test('google: wrong nonce, reused state or wrong audience are refused', async () => {
  const s = await socialStart('google');
  nextIdToken = await idToken({ iss: 'https://accounts.google.com', aud: ENV.GOOGLE_LOGIN_CLIENT_ID, sub: 'g-9', email: 'x@fr.test', email_verified: true, nonce: 'other' });
  assert.ok(frag(await call(`/auth/social/google/callback?code=a&state=${s.state}`)).error);
  assert.match(frag(await call(`/auth/social/google/callback?code=a&state=${s.state}`)).error, /expired/);
  const s2 = await socialStart('google');
  nextIdToken = await idToken({ iss: 'https://accounts.google.com', aud: 'someone-else', sub: 'g-9', email: 'x@fr.test', email_verified: true, nonce: s2.nonce });
  assert.ok(frag(await call(`/auth/social/google/callback?code=a&state=${s2.state}`)).error);
});

test('google: existing account with 2-step still needs the code', async () => {
  const s = await socialStart('google');
  nextIdToken = await idToken({ iss: 'https://accounts.google.com', aud: ENV.GOOGLE_LOGIN_CLIENT_ID, sub: 'g-admin', email: 'admin@fr.test', email_verified: true, nonce: s.nonce });
  const f = frag(await call(`/auth/social/google/callback?code=a&state=${s.state}`));
  assert.ok(f.mfa && !f.token);
  assert.equal((await call('/auth/mfa/verify', { mfaToken: f.mfa, method: 'recovery', code: recovery[3] })).status, 200);
});

test('microsoft: work account from another tenant cannot take over an existing email; personal account can sign up', async () => {
  const tid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const s = await socialStart('microsoft');
  assert.match(s.url.href, /^https:\/\/login\.microsoftonline\.com\/common\/oauth2\/v2\.0\/authorize/);
  nextIdToken = await idToken({ iss: `https://login.microsoftonline.com/${tid}/v2.0`, tid, oid: 'o1', aud: ENV.MS_LOGIN_CLIENT_ID, email: 'admin@fr.test', nonce: s.nonce });
  assert.match(frag(await call(`/auth/social/microsoft/callback?code=a&state=${s.state}`)).error, /already exists/);
  const msa = '9188040d-6c67-4c5b-b112-36a304b66dad';
  const s2 = await socialStart('microsoft', '?as=advertiser');
  nextIdToken = await idToken({ iss: `https://login.microsoftonline.com/${msa}/v2.0`, tid: msa, oid: 'o2', aud: ENV.MS_LOGIN_CLIENT_ID, email: 'buyer@outlook.test', name: 'Buyer', nonce: s2.nonce });
  assert.equal(frag(await call(`/auth/social/microsoft/callback?code=a&state=${s2.state}`)).pending, 'approval');
  const a = await store.col('accounts').findOne({ email: 'buyer@outlook.test' }); assert.equal(a.emailVerified, true); assert.deepEqual(a.idKeys, [`microsoft:${msa}:o2`]);
});

test('link: signed-in user connects Google from Security; unlink keeps a way to sign in', async () => {
  const r = await login('exec@fr.test', 'Exec-Strong-22'); // setup required again after reset → session allows /auth/social/*/link
  const l = await j(await call('/auth/social/google/link', {}, { token: r.token }));
  const state = new URL(l.b.url).searchParams.get('state'); const nonce = (await store.col('authTokens').find({ purpose: 'social' })).at(-1).meta.nonce;
  nextIdToken = await idToken({ iss: 'https://accounts.google.com', aud: ENV.GOOGLE_LOGIN_CLIENT_ID, sub: 'g-exec', email: 'exec.personal@gmail.test', email_verified: true, nonce });
  assert.equal(frag(await call(`/auth/social/google/callback?code=a&state=${state}`)).linked, 'google');
  assert.deepEqual((await store.col('accounts').findOne({ email: 'exec@fr.test' })).idKeys, ['google:g-exec']);
  assert.equal((await call('/auth/social/google/unlink', {}, { token: r.token })).status, 200, 'has a password, so unlinking is fine');
});
