// SampConnect: in-app ads (server-to-server), client workspaces that only see their own members,
// member sync with network opt-in, and sponsored in-app messages.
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
import { setOverlay, currentEnv } from '../src/lib/appkeys.js';
import { createVault } from '../src/lib/vault.js';
import { runMemberSends } from '../src/ads/messaging.js';

const ISS = 'https://sampguard.test', AUD = 'sampbuzz';
const USERS = {
  root: { id: 'u-root', isConsoleAdmin: true, memberships: [{ workspaceId: 'w1', level: 'super_workspace', organizationIds: [] }, { workspaceId: 'w2', level: 'super_workspace', organizationIds: [] }] },
  acme: { id: 'u-acme', isConsoleAdmin: false, memberships: [{ workspaceId: 'w2', level: 'super_workspace', organizationIds: [] }] },
};
const tokens = {}; let server, base, store;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbsc-'));
const config = { trackingSecret: 's'.repeat(32), publicBaseUrl: 'https://buzz.test', appBaseUrl: 'https://buzz.test' };
const vault = createVault({ keyId: 'k1', key: crypto.randomBytes(32).toString('base64') });
const sent = [];
const fakeFetch = async (url, opts = {}) => {
  sent.push({ url: String(url), body: opts.body ? JSON.parse(opts.body) : null, auth: opts.headers?.Authorization });
  return new Response(JSON.stringify({ id: `scm-${sent.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
};

before(async () => {
  setOverlay({ SAMPCONNECT_API_URL: 'https://api.sc.test/', SAMPCONNECT_API_KEY: 'to-sc', SAMPCONNECT_INBOUND_KEY: 'from-sc-key-123', MADP_INBOUND_KEY: 'madp-key-456789' });
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 't', alg: 'RS256' };
  for (const sub of Object.keys(USERS)) tokens[sub] = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 't' }).setSubject(sub).setIssuer(ISS).setAudience(AUD).setExpirationTime('5m').sign(privateKey);
  store = createMemoryAdsStore({
    advertisers: [{ _id: 'adv1', workspaceId: 'w1', name: 'Nova', walletMicros: 100e6, status: 'active' }, { _id: 'house', workspaceId: 'w1', name: 'T2O house', house: true, status: 'active' }, { _id: 'acmeadv', workspaceId: 'w2', name: 'Acme (own)', house: true, status: 'active' }],
    creatives: [{ _id: 'cr1', workspaceId: 'w1', advertiserId: 'adv1', name: 'Card', type: 'native', assetUrl: '/m/a.png', clickUrl: 'https://nova.test', headline: 'Save 20%', status: 'approved' }, { _id: 'crh', workspaceId: 'w1', advertiserId: 'house', name: 'House', type: 'image', assetUrl: '/m/h.png', status: 'approved' }, { _id: 'cra', workspaceId: 'w2', advertiserId: 'acmeadv', name: 'Town hall', type: 'image', assetUrl: '/m/t.png', clickUrl: 'https://acme.test/townhall', headline: 'Town hall Friday', status: 'approved' }],
    campaigns: [{ _id: 'k1', workspaceId: 'w1', advertiserId: 'adv1', name: 'Nova in-app', model: 'CPM', rate: 200, budgetMicros: 50e6, priority: 'standard', status: 'live', channels: ['site'], creativeIds: ['cr1'], targeting: { zones: ['app_feed'] }, delivered: { impressions: 0, clicks: 0, completes: 0 }, spentMicros: 0 }],
  });
  const ads = adsRouters({ config, store, storageDir: tmp, vault, fetchImpl: fakeFetch });
  const app = createApp({ config, repo: createMemoryRepo(), verifyToken: createTokenVerifier({ issuer: ISS, audience: AUD, keySet: createLocalJWKSet({ keys: [jwk] }) }), resolveUser: async (c) => USERS[c.sub], extra: { public: [ads.pub], authed: [ads.portal], workspace: [ads.admin] } });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); setOverlay({}); fs.rmSync(tmp, { recursive: true, force: true }); });
const call = (p, { as, body, method, ws = 'w1', headers = {} } = {}) => fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', 'x-workspace-id': ws, ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
const J = async (r) => ({ status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) });
let appKey, trk;

test('in-app ads: SampConnect server gets ads with its app key; events count once', async () => {
  const a = await J(await call('/api/v1/ads/apps', { as: 'root', body: { name: 'SampConnect', url: 'https://sampconnect.com', organizationId: 'org1' } }));
  assert.equal(a.status, 201); appKey = a.body.appKey; trk = a.body.trackingKey;
  const app = await store.col('websites').findOne({ trackingKey: trk });
  await store.col('placements').create({ workspaceId: 'w1', websiteId: app._id, page: '/feed', maxAds: 2, active: true, zones: { app_feed: { enabled: true, formats: [], devices: ['all'], skip: { mode: 'any', sec: 0 }, freqPerDay: 0, label: true, fallbackCreativeIds: [] }, app_story: { enabled: true, formats: [], devices: ['all'], skip: { mode: 'after', sec: 5 }, freqPerDay: 1, label: true, fallbackCreativeIds: ['crh'] } } });
  const serve = (body, key = appKey) => call('/api/v1/ads/app/serve', { body: { k: trk, ...body }, headers: { authorization: `Bearer ${key}` } });
  assert.equal((await serve({ screen: 'feed', zones: ['app_feed'], memberRef: 'mem-1' }, 'wrong'.repeat(9))).status, 401);
  assert.equal((await serve({ screen: 'feed', zones: ['app_feed'] })).status, 400); // who is looking?
  assert.equal((await serve({ screen: 'feed', zones: ['hbanner'], memberRef: 'mem-1' })).status, 400); // website zones are not app zones
  const r = await J(await serve({ screen: 'feed', zones: ['app_feed', 'app_story'], memberRef: 'mem-1' }));
  assert.deepEqual(r.body.ads.map((x) => x.zone).sort(), ['app_feed', 'app_story']);
  const feed = r.body.ads.find((x) => x.zone === 'app_feed');
  assert.equal(feed.headline, 'Save 20%'); assert.equal(r.body.ads.find((x) => x.zone === 'app_story').skip.mode, 'after');
  // The website script endpoint refuses app properties
  assert.equal((await fetch(`${base}/api/v1/ads/serve?k=${trk}&p=/feed&z=app_feed`)).status, 404);
  const ev = (e) => call('/api/v1/ads/app/e', { body: { k: trk, t: feed.token, e }, headers: { authorization: `Bearer ${appKey}` } });
  assert.equal((await ev('imp')).status, 204); await ev('imp'); await ev('click');
  const k1 = await store.col('campaigns').findOne({ _id: 'k1' });
  assert.deepEqual([k1.delivered.impressions, k1.delivered.clicks], [1, 1]);
  assert.equal(k1.spentMicros, 200e6 / 1000); // one CPM impression at ₹200
});

test('client workspace: a SampConnect client sees only its own members; the panel network is not reachable', async () => {
  assert.equal((await call('/api/v1/ads/workspace-profile', { as: 'acme', ws: 'w2', method: 'PUT', body: { kind: 'sc_client', scWorkspaceId: 'scw-acme' } })).status, 403);
  assert.equal((await call('/api/v1/ads/workspace-profile', { as: 'root', ws: 'w2', method: 'PUT', body: { kind: 'sc_client' } })).status, 400);
  assert.equal((await call('/api/v1/ads/workspace-profile', { as: 'root', ws: 'w2', method: 'PUT', body: { kind: 'sc_client', scWorkspaceId: 'scw-acme', company: 'Acme Ltd' } })).status, 200);
  assert.equal((await call('/api/v1/ads/workspace-profile', { as: 'root', ws: 'w1', method: 'PUT', body: { kind: 'network' } })).status, 200);
  const cat = (await J(await call('/api/v1/ads/audiences/catalog', { as: 'acme', ws: 'w2' }))).body;
  assert.deepEqual(Object.keys(cat.sources), ['own']);
  assert.ok(cat.catalog.every((g) => g.category.startsWith('Common')));
  assert.equal((await call('/api/v1/ads/audiences/count', { as: 'acme', ws: 'w2', body: { query: { sources: ['t2o'], groups: [] } } })).status, 400);
  assert.equal((await call('/api/v1/ads/audiences/members/import', { as: 'acme', ws: 'w2', body: { members: [{ source: 't2o', memberRef: 'x-1234', consent: { offers: true } }] } })).status, 400);
  const net = (await J(await call('/api/v1/ads/audiences/catalog', { as: 'root', ws: 'w1' }))).body;
  assert.ok(net.sources.scnet && net.sources.t2o && !net.sources.own);
});

test('member sync: company members stay in its workspace and join the network unless they opt out', async () => {
  const sync = (body, key = 'from-sc-key-123') => call('/api/v1/sc/members', { body, headers: { authorization: `Bearer ${key}` } });
  const members = Array.from({ length: 120 }, (_, i) => ({ memberRef: `acme-${i}`, attrs: { 'c.gender': i % 2 ? 'Male' : 'Female', 'c.age': 25 + (i % 30) }, consent: i < 5 ? { offers: true, sc: true, network: false } : i < 10 ? { offers: false } : { offers: true, sc: true } }));
  assert.equal((await sync({ scWorkspaceId: 'scw-acme', members }, 'bad-key-xxxxxxx')).status, 401);
  const r = await J(await sync({ scWorkspaceId: 'scw-acme', members }));
  assert.deepEqual([r.body.own, r.body.network, r.body.linked], [120, 110, true]);
  assert.equal(store.db.members.filter((m) => m.workspaceId === 'w2' && m.source === 'own').length, 120);
  const netCopy = store.db.members.filter((m) => m.workspaceId === 'w1' && m.source === 'scnet');
  assert.equal(netCopy.length, 110); // 5 said no to the network, 5 turned offers off
  assert.deepEqual(Object.keys(netCopy[0].attrs).sort(), ['c_age', 'c_gender']);
  const cnt = await J(await call('/api/v1/ads/audiences/count', { as: 'acme', ws: 'w2', body: { query: { sources: ['own'], groups: [] } } }));
  assert.equal(cnt.body.total, 115); // members who turned offers off are never counted
  // Opting out of the network removes the network copy; deleting removes the member everywhere
  await sync({ scWorkspaceId: 'scw-acme', members: [{ memberRef: 'acme-20', consent: { offers: true, sc: true, network: false } }, { memberRef: 'acme-21', deleted: true, consent: { offers: false } }] });
  assert.equal(store.db.members.filter((m) => m.workspaceId === 'w1' && m.source === 'scnet').length, 108);
  assert.equal(store.db.members.filter((m) => m.workspaceId === 'w2').length, 119);
});

test('sponsored in-app message: sent through SampConnect by member id, charged, opt-out honoured', async () => {
  const aud = await J(await call('/api/v1/ads/audiences', { as: 'acme', ws: 'w2', body: { name: 'All staff', query: { sources: ['own'], groups: [] } } }));
  await store.col('campaigns').create({ _id: 'k2', workspaceId: 'w2', advertiserId: 'acmeadv', name: 'Town hall', status: 'live', channels: ['sc'], creativeIds: ['cra'], targeting: { audienceId: aud.body._id }, message: { scText: 'Join us at 4 PM' }, delivered: { impressions: 0, clicks: 0, completes: 0 }, spentMicros: 0 });
  const r = await runMemberSends({ store, env: currentEnv(), vault, secret: config.trackingSecret, baseUrl: config.publicBaseUrl, mediaBase: 'https://buzz.test', fetchImpl: fakeFetch, batch: 500 });
  assert.equal(r.sent, 114); // 119 members left, 5 turned offers off
  const msg = sent.filter((x) => x.url === 'https://api.sc.test/sampbuzz/messages');
  assert.equal(msg.length, 114);
  assert.equal(msg[0].auth, 'Bearer to-sc');
  assert.deepEqual([msg[0].body.sponsor, msg[0].body.title, msg[0].body.text, msg[0].body.image], [true, 'Town hall Friday', 'Join us at 4 PM', 'https://buzz.test/m/t.png']);
  assert.match(msg[0].body.link, /utm_medium=sampconnect/);
  assert.ok(!('email' in msg[0].body) && !('phone' in msg[0].body));
  // Receipts and opt-outs from SampConnect
  const hook = (body, key = 'from-sc-key-123') => call('/api/v1/webhooks/sampconnect', { body, headers: { authorization: `Bearer ${key}` } });
  assert.equal((await hook({ statuses: [] }, 'nope-nope-nope-1')).status, 401);
  await hook({ statuses: [{ id: 'scm-1', status: 'read' }], optOuts: ['acme-5'] });
  assert.equal((await store.col('sends').findOne({ providerId: 'scm-1' })).status, 'read');
  assert.equal(store.db.members.find((m) => m.memberRef === 'acme-5').consent.sc, false);
  // Nobody gets the same campaign twice
  const again = await runMemberSends({ store, env: currentEnv(), vault, secret: config.trackingSecret, baseUrl: config.publicBaseUrl, mediaBase: 'https://buzz.test', fetchImpl: fakeFetch, batch: 500 });
  assert.equal(again.sent, 0);
});

test('MADP sync: panel members arrive in the network workspace; consent withdrawal erases contact details', async () => {
  const push = (members, key = 'madp-key-456789') => call('/api/v1/madp/members', { body: { members }, headers: { authorization: `Bearer ${key}` } });
  assert.equal((await push([], 'wrong-key-000000')).status, 401);
  assert.equal((await push([{ source: 'own', memberRef: 'x-0001', consent: { offers: true } }])).status, 400);
  const r = await J(await push([{ source: 'mfr', memberRef: 'mfr-0001', email: 'a@b.test', attrs: { 't2o.industry': 'Service' }, consent: { offers: true, email: true } }, { source: 't2o', memberRef: 't2o-0001', attrs: {}, consent: { offers: true } }]));
  assert.deepEqual(r.body, { imported: 2, removed: 0 });
  const m = store.db.members.find((x) => x.memberRef === 'mfr-0001');
  assert.equal(m.workspaceId, 'w1'); assert.equal(vault.decrypt(m.contact.email), 'a@b.test'); assert.equal(m.reach.email, true);
  await push([{ source: 'mfr', memberRef: 'mfr-0001', attrs: {}, consent: { offers: true, email: false } }, { source: 't2o', memberRef: 't2o-0001', deleted: true, consent: { offers: false } }]);
  const m2 = store.db.members.find((x) => x.memberRef === 'mfr-0001');
  assert.deepEqual([m2.contact.email, m2.reach.email], ['', false]);
  assert.equal(store.db.members.some((x) => x.memberRef === 't2o-0001'), false);
  const st = await J(await call('/api/v1/ads/audiences/sync-status', { as: 'root', ws: 'w1' }));
  assert.equal(st.body.madp.removed, 1);
});
