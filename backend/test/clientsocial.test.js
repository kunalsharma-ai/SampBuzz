// Clients connect their own Facebook/Instagram/LinkedIn pages from the portal; approved own_social campaigns post there.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose';
import { createApp } from '../src/app.js';
import { createTokenVerifier } from '../src/auth/oidc.js';
import { createMemoryRepo } from '../src/repo/memory.js';
import { createMemoryAdsStore } from '../src/ads/store.js';
import { adsRouters } from '../src/routes/ads.js';
import { setOverlay } from '../src/lib/appkeys.js';
import { createVault } from '../src/lib/vault.js';
import { runClientSocial } from '../src/ads/clientsocial.js';

const ISS = 'https://sampguard.test', AUD = 'sampbuzz';
const USERS = { client: { id: 'u-cl', email: 'c@nova.test', isConsoleAdmin: false, memberships: [], advertisers: [{ workspaceId: 'w1', advertiserId: 'adv1', role: 'owner' }] }, mgr: { id: 'u-m', isConsoleAdmin: false, memberships: [{ workspaceId: 'w1', level: 'manager', organizationIds: [] }] } };
const vault = createVault({ keyId: 'k1', key: crypto.randomBytes(32).toString('base64') });
const calls = []; let pageTokenGood = true;
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
async function fakeFetch(url, opts = {}) {
  const u = String(url); calls.push({ u, opts });
  if (u.includes('/oauth/access_token')) return json(200, { access_token: 'user-token', expires_in: 5184000 });
  if (u.includes('/me/accounts')) return json(200, { data: [{ id: 'PAGE1', name: 'Nova Pharma', link: 'https://facebook.com/nova', access_token: 'page-token-secret', instagram_business_account: { id: 'IG1', username: 'novapharma' } }, { id: 'PAGE2', name: 'Nova Careers', access_token: 'page2' }] });
  if (u.includes('/PAGE1/photos')) return pageTokenGood ? json(200, { id: 'ph1', post_id: 'PAGE1_999' }) : json(400, { error: { message: 'Error validating access token', code: 190 } });
  if (u.includes('/IG1/content_publishing_limit')) return json(200, { data: [] });
  if (u.includes('/IG1/media_publish')) return json(200, { id: 'igpost1' });
  if (u.includes('/IG1/media')) return json(200, { id: 'cont1' });
  if (u.includes('cont1?fields=status_code')) return json(200, { status_code: 'FINISHED' });
  if (u.includes('igpost1?fields=permalink')) return json(200, { permalink: 'https://instagram.com/p/x' });
  return json(404, { error: 'unexpected ' + u });
}
let server, base, store; const tokens = {};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbcs-'));
const config = { trackingSecret: 's'.repeat(32), publicBaseUrl: 'https://buzz.test', appBaseUrl: 'https://app.buzz.test' };
before(async () => {
  setOverlay({ META_APP_ID: '1234567', META_APP_SECRET: 'sec' });
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 't', alg: 'RS256' };
  for (const sub of Object.keys(USERS)) tokens[sub] = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 't' }).setSubject(sub).setIssuer(ISS).setAudience(AUD).setExpirationTime('5m').sign(privateKey);
  store = createMemoryAdsStore({
    advertisers: [{ _id: 'adv1', workspaceId: 'w1', name: 'Nova', walletMicros: 0, status: 'active', freeTrialLeft: 0 }],
    creatives: [{ _id: 'cr1', workspaceId: 'w1', advertiserId: 'adv1', name: 'Post', type: 'image', assetUrl: '/m/aaa.png', clickUrl: 'https://nova.test/job', headline: 'We are hiring', status: 'approved', source: 'self_serve' }],
  });
  const ads = adsRouters({ config, store, storageDir: tmp, vault, fetchImpl: fakeFetch });
  const app = createApp({ config, repo: createMemoryRepo(), verifyToken: createTokenVerifier({ issuer: ISS, audience: AUD, keySet: createLocalJWKSet({ keys: [jwk] }) }), resolveUser: async (c) => USERS[c.sub], extra: { public: [ads.pub], authed: [ads.portal], workspace: [ads.admin] } });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); setOverlay({}); fs.rmSync(tmp, { recursive: true, force: true }); });
const call = (p, { as, body, method } = {}) => fetch(base + p, { method: method || (body ? 'POST' : 'GET'), redirect: 'manual', headers: { 'content-type': 'application/json', 'x-workspace-id': 'w1', ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
const J = async (r) => ({ status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) });

test('client connects own Facebook + Instagram pages; tokens stay on the server', async () => {
  const c = await J(await call('/api/v1/portal/adv1/social/connect', { as: 'client', body: { platform: 'meta' } }));
  const auth = new URL(c.body.url);
  assert.equal(auth.searchParams.get('redirect_uri'), 'https://buzz.test/api/v1/portal-oauth/callback/meta');
  const state = auth.searchParams.get('state');
  const cb = await call(`/api/v1/portal-oauth/callback/meta?state=${state}&code=abc`);
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.get('location'), `https://app.buzz.test/?social_pick=${state}`);
  const pick = await J(await call(`/api/v1/portal/adv1/social/pick/${state}`, { as: 'client' }));
  assert.deepEqual(pick.body.accounts.map((a) => a.externalId), ['PAGE1', 'IG1', 'PAGE2']);
  assert.ok(!JSON.stringify(pick.body).includes('page-token-secret'));
  const made = await J(await call(`/api/v1/portal/adv1/social/pick/${state}`, { as: 'client', body: { externalIds: ['PAGE1', 'IG1'] } }));
  assert.equal(made.status, 201);
  const list = await J(await call('/api/v1/portal/adv1/social', { as: 'client' }));
  assert.deepEqual(list.body.map((a) => a.platform).sort(), ['facebook', 'instagram']);
  assert.ok(!JSON.stringify(list.body).includes('page-token-secret') && !JSON.stringify(list.body).includes('cipher'));
  assert.equal((await call(`/api/v1/portal/adv1/social/pick/${state}`, { as: 'client' })).status, 404); // used once
});

test('approved own_social campaign posts once to each page; a dead token asks the client to reconnect', async () => {
  const accs = (await J(await call('/api/v1/portal/adv1/social', { as: 'client' }))).body;
  const k = await J(await call('/api/v1/portal/adv1/campaigns', { as: 'client', body: { name: 'Hiring post', type: 'free', channels: ['own_social'], creativeIds: ['cr1'], socialAccountIds: accs.map((a) => a._id), caption: 'Join our team!' } }));
  assert.equal(k.status, 201);
  const c = await store.col('campaigns').findOne({ name: 'Hiring post' });
  assert.equal(c.status, 'pending_review');
  assert.equal((await runClientSocial({ store, vault, mediaBase: 'https://buzz.test', storageDir: tmp, fetchImpl: fakeFetch })).posted, 0); // not approved yet
  await store.col('campaigns').update({ _id: c._id }, { status: 'live' });
  const r = await runClientSocial({ store, vault, mediaBase: 'https://buzz.test', storageDir: tmp, fetchImpl: fakeFetch });
  assert.equal(r.posted, 2);
  const fb = calls.find((x) => x.u.includes('/PAGE1/photos'));
  assert.match(fb.u, /access_token=page-token-secret/);
  const body = JSON.parse(fb.opts.body);
  assert.equal(body.url, 'https://buzz.test/m/aaa.png');
  assert.match(body.caption, /Join our team!\n\nhttps:\/\/nova\.test\/job\?utm_source=sampbuzz&utm_medium=social/);
  assert.equal((await runClientSocial({ store, vault, mediaBase: 'https://buzz.test', storageDir: tmp, fetchImpl: fakeFetch })).posted, 0); // never twice
  const posts = (await J(await call('/api/v1/portal/adv1/posts', { as: 'client' }))).body;
  assert.ok(posts.some((p) => p.url === 'https://www.facebook.com/PAGE1_999'));
  // Expired page token → post fails and the page is marked "reconnect"
  pageTokenGood = false;
  await store.col('campaigns').create({ _id: 'k9', workspaceId: 'w1', advertiserId: 'adv1', name: 'Second', status: 'live', channels: ['own_social'], creativeIds: ['cr1'], social: { accountIds: [accs.find((a) => a.platform === 'facebook')._id] } });
  const r2 = await runClientSocial({ store, vault, mediaBase: 'https://buzz.test', storageDir: tmp, fetchImpl: fakeFetch });
  assert.equal(r2.failed, 1);
  assert.equal((await store.col('clientSocial').findOne({ platform: 'facebook' })).status, 'needs_reauth');
});
