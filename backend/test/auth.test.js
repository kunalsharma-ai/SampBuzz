// Built-in sign-up, sign-in, forgot password, invites and admin approval — no developer needed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose';
import { createApp } from '../src/app.js';
import { createTokenVerifier } from '../src/auth/oidc.js';
import { createMemoryRepo } from '../src/repo/memory.js';
import { createMemoryAdsStore } from '../src/ads/store.js';
import { localAuth, combinedVerifier, hashPassword, checkPassword } from '../src/auth/local.js';

const ISS = 'https://sampguard.test';
let mailOn = true; const outbox = [];
const ENV = { VAULT_KEY: crypto.randomBytes(32).toString('base64') };
const env = () => (mailOn ? { ...ENV, EMAIL_FROM: 'no-reply@fr.test', EMAIL_API_URL: 'http://mail', EMAIL_API_KEY: 'k' } : ENV);
const mail = async (_e, m) => { outbox.push(m); return { id: 'm' }; };
const lastLink = (path) => { const m = [...outbox].reverse().find((x) => x.html.includes(path)); return m && m.html.match(new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`))[1]; };
let server, base, store, ssoToken;

before(async () => {
  store = createMemoryAdsStore({ users: [{ _id: 'a'.repeat(24), sub: 'boss', email: 'boss@fr.test', name: 'Boss', isConsoleAdmin: false }], orgMembers: [{ workspaceId: 'w1', userId: 'a'.repeat(24), level: 'super_workspace', organizationIds: [] }] });
  const auth = localAuth({ store, appBaseUrl: 'https://buzz.test', env, mail, attemptsPer15Min: 1000 });
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 't', alg: 'RS256' };
  ssoToken = await new SignJWT({ email: 'boss@fr.test' }).setProtectedHeader({ alg: 'RS256', kid: 't' }).setSubject('boss').setIssuer(ISS).setAudience('sampbuzz').setExpirationTime('5m').sign(privateKey);
  const resolveUser = async (c) => {
    const u = await store.col('users').findOne({ sub: c.sub }); if (!u) return null;
    const m = await store.col('orgMembers').find({ userId: u._id }); const a = await store.col('advUsers').find({ userId: u._id });
    if (!m.length && !a.length) return null;
    return { id: String(u._id), email: c.email, name: c.name, isConsoleAdmin: !!u.isConsoleAdmin, memberships: m.map((x) => ({ workspaceId: String(x.workspaceId), level: x.level, organizationIds: x.organizationIds || [] })), advertisers: a.map((x) => ({ workspaceId: String(x.workspaceId), advertiserId: String(x.advertiserId), role: x.role })) };
  };
  const verifyToken = combinedVerifier({ local: auth.verify, oidc: createTokenVerifier({ issuer: ISS, audience: 'sampbuzz', keySet: createLocalJWKSet({ keys: [jwk] }) }) });
  const app = createApp({ config: { trackingSecret: 's'.repeat(32) }, repo: createMemoryRepo(), verifyToken, resolveUser, extra: { public: [auth.pub], authed: [auth.authed], workspace: [auth.admin] } });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(() => server.close());
const call = (p, body, { token, method, ws = 'w1' } = {}) => fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', 'x-workspace-id': ws, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
const j = async (r) => ({ s: r.status, b: await r.json() });

test('auth: password hashing and strength rules', async () => {
  const h = hashPassword('Sunrise-2027!'); assert.ok(checkPassword('Sunrise-2027!', h)); assert.ok(!checkPassword('sunrise-2027!', h)); assert.ok(!checkPassword('x', 'garbage'));
  const r = await j(await call('/auth/signup', { name: 'Riya', email: 'riya@x.test', password: 'password123' }));
  assert.equal(r.s, 400); assert.match(r.b.message, /at least 10|too common/);
});

test('auth: admin sets sign-up rules in the app (super workspace only)', async () => {
  const r = await j(await call('/auth/admin/settings', { signup: 'open_advertiser', verifyEmail: true, autoDomains: ['frequentresearch.com'], autoLevel: 'executive', brand: 'SampBuzz' }, { token: ssoToken, method: 'PUT' }));
  assert.equal(r.s, 200);
  const cfg = (await j(await call('/auth/config'))).b; assert.equal(cfg.signup, 'open_advertiser'); assert.equal(cfg.verifyEmail, true);
});

test('auth: advertiser signs up → confirms email → signs in → lands in the client portal', async () => {
  const r = await j(await call('/auth/signup', { name: 'Neha Gupta', email: 'Neha@Brand.test', password: 'Brand-Growth-42', company: 'Brand Co', kind: 'advertiser' }));
  assert.equal(r.s, 201); assert.match(r.b.message, /confirmation link/);
  const early = await j(await call('/auth/login', { email: 'neha@brand.test', password: 'Brand-Growth-42' }));
  assert.equal(early.b.error, 'verify_email');
  const v = await j(await call('/auth/verify', { token: lastLink('/verify') })); assert.equal(v.b.status, 'active');
  assert.equal((await j(await call('/auth/verify', { token: lastLink('/verify') }))).s, 400, 'a link works only once');
  const li = await j(await call('/auth/login', { email: 'neha@brand.test', password: 'Brand-Growth-42' })); assert.ok(li.b.token);
  const me = (await j(await call('/me', null, { token: li.b.token }))).b;
  assert.equal(me.advertisers.length, 1); assert.equal(me.memberships.length, 0);
  assert.equal((await store.col('advertisers').findOne({ _id: me.advertisers[0].advertiserId })).name, 'Brand Co');
});

test('auth: team sign-up from an approved domain joins automatically; others wait for approval', async () => {
  await call('/auth/signup', { name: 'Aman', email: 'aman@frequentresearch.com', password: 'Team-Player-77', kind: 'team' });
  await call('/auth/verify', { token: lastLink('/verify') });
  const a = await j(await call('/auth/login', { email: 'aman@frequentresearch.com', password: 'Team-Player-77' }));
  assert.equal((await j(await call('/me', null, { token: a.b.token }))).b.memberships[0].level, 'executive');

  await call('/auth/signup', { name: 'Outsider', email: 'out@gmail.test', password: 'Outside-Voice-9', kind: 'team' });
  await call('/auth/verify', { token: lastLink('/verify') });
  assert.ok(outbox.some((m) => m.to === 'boss@fr.test' && /New SampBuzz sign-up/.test(m.subject)), 'admins are told once the email is confirmed');
  assert.equal((await j(await call('/auth/login', { email: 'out@gmail.test', password: 'Outside-Voice-9' }))).b.error, 'pending_approval');
  const list = (await j(await call('/auth/admin/accounts', null, { token: ssoToken }))).b;
  const o = list.find((x) => x.email === 'out@gmail.test'); assert.equal(o.status, 'pending');
  assert.equal((await call(`/auth/admin/accounts/${o.id}/approve`, { as: 'team', level: 'manager' }, { token: ssoToken })).status, 200);
  const t = await j(await call('/auth/login', { email: 'out@gmail.test', password: 'Outside-Voice-9' }));
  assert.equal((await j(await call('/me', null, { token: t.b.token }))).b.memberships[0].level, 'manager');
  // a normal member cannot manage sign-ups
  assert.equal((await call('/auth/admin/accounts', null, { token: t.b.token })).status, 403);
});

test('auth: forgot password → email link → new password; old sessions end; link is single-use', async () => {
  const old = (await j(await call('/auth/login', { email: 'neha@brand.test', password: 'Brand-Growth-42' }))).b.token;
  const f = await j(await call('/auth/forgot', { email: 'neha@brand.test' })); assert.match(f.b.message, /reset link/);
  const nobody = await j(await call('/auth/forgot', { email: 'nobody@x.test' })); assert.equal(nobody.b.message, f.b.message, 'same answer for unknown emails');
  const tok = lastLink('/reset');
  assert.equal((await call('/auth/reset', { token: tok, password: 'New-Brand-Plan-5' })).status, 200);
  assert.equal((await call('/auth/reset', { token: tok, password: 'Another-Plan-66' })).status, 400);
  assert.equal((await call('/me', null, { token: old })).status, 401, 'old session signed out');
  assert.equal((await j(await call('/auth/login', { email: 'neha@brand.test', password: 'Brand-Growth-42' }))).s, 401);
  assert.ok((await j(await call('/auth/login', { email: 'neha@brand.test', password: 'New-Brand-Plan-5' }))).b.token);
});

test('auth: 5 wrong passwords lock the account for 15 minutes; admin can unlock', async () => {
  for (let i = 0; i < 5; i++) await call('/auth/login', { email: 'aman@frequentresearch.com', password: 'wrong-wrong-1' });
  assert.equal((await call('/auth/login', { email: 'aman@frequentresearch.com', password: 'Team-Player-77' })).status, 429);
  const id = (await j(await call('/auth/admin/accounts', null, { token: ssoToken }))).b.find((x) => x.email === 'aman@frequentresearch.com').id;
  await call(`/auth/admin/accounts/${id}/unlock`, {}, { token: ssoToken });
  assert.equal((await call('/auth/login', { email: 'aman@frequentresearch.com', password: 'Team-Player-77' })).status, 200);
});

test('auth: invite link → set password → joined with the chosen level', async () => {
  const inv = await j(await call('/auth/admin/invite', { email: 'sara@agency.test', name: 'Sara', as: 'team', level: 'manager' }, { token: ssoToken }));
  assert.equal(inv.s, 201); assert.equal(inv.b.emailed, true);
  const tok = inv.b.url.split('token=')[1];
  assert.equal((await j(await call(`/auth/invite/${tok}`))).b.email, 'sara@agency.test');
  assert.equal((await call('/auth/invite/accept', { token: tok, name: 'Sara Khan', password: 'Agency-Works-31' })).status, 200);
  const t = await j(await call('/auth/login', { email: 'sara@agency.test', password: 'Agency-Works-31' }));
  assert.equal((await j(await call('/me', null, { token: t.b.token }))).b.memberships[0].level, 'manager');
});

test('auth: without email set up — sign-ups wait for approval and the admin shares a reset link', async () => {
  mailOn = false;
  assert.equal((await j(await call('/auth/config'))).b.signup, 'approval', 'open sign-up needs email to confirm addresses');
  const r = await j(await call('/auth/signup', { name: 'Vik', email: 'vik@brand2.test', password: 'Vik-Brand-2027', kind: 'advertiser' }));
  assert.match(r.b.message, /administrator will approve/);
  const f = await j(await call('/auth/forgot', { email: 'vik@brand2.test' })); assert.equal(f.b.emailReady, false);
  const id = (await j(await call('/auth/admin/accounts', null, { token: ssoToken }))).b.find((x) => x.email === 'vik@brand2.test').id;
  await call(`/auth/admin/accounts/${id}/approve`, { as: 'advertiser' }, { token: ssoToken });
  const link = await j(await call(`/auth/admin/accounts/${id}/reset-link`, {}, { token: ssoToken }));
  assert.equal(link.b.emailed, false); assert.match(link.b.url, /^https:\/\/buzz\.test\/reset\?token=/);
  assert.equal((await call('/auth/reset', { token: link.b.url.split('token=')[1], password: 'Vik-Fresh-Start-1' })).status, 200);
  assert.ok((await j(await call('/auth/login', { email: 'vik@brand2.test', password: 'Vik-Fresh-Start-1' }))).b.token);
  mailOn = true;
});

test('auth: disabling an account ends its sessions; signed-in users can change their password', async () => {
  const t = (await j(await call('/auth/login', { email: 'sara@agency.test', password: 'Agency-Works-31' }))).b.token;
  assert.equal((await j(await call('/auth/change-password', { current: 'nope', password: 'Agency-Works-32' }, { token: t }))).b.error, 'wrong_password');
  assert.equal((await call('/auth/change-password', { current: 'Agency-Works-31', password: 'Agency-Works-32' }, { token: t })).status, 200);
  assert.equal((await call('/me', null, { token: t })).status, 401);
  const t2 = (await j(await call('/auth/login', { email: 'sara@agency.test', password: 'Agency-Works-32' }))).b.token;
  const id = (await j(await call('/auth/admin/accounts', null, { token: ssoToken }))).b.find((x) => x.email === 'sara@agency.test').id;
  await call(`/auth/admin/accounts/${id}/disable`, {}, { token: ssoToken });
  assert.equal((await call('/me', null, { token: t2 })).status, 401);
  assert.equal((await j(await call('/auth/login', { email: 'sara@agency.test', password: 'Agency-Works-32' }))).b.error, 'account_disabled');
});
