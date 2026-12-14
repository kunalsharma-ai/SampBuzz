// End-to-end HTTP tests against the real Express app with real JWT verification (local key set)
// and the in-memory repository. Covers auth, isolation, tracked links, redirect, collect and scheduling.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose';
import { createApp } from '../src/app.js';
import { createTokenVerifier } from '../src/auth/oidc.js';
import { createMemoryRepo } from '../src/repo/memory.js';

let server, base, tokens = {}, repo, enqueued = [];
const ISS = 'https://sampguard.test', AUD = 'sampbuzz';
const USERS = {
  mgr: { id: 'u1', memberships: [{ workspaceId: 'w1', level: 'super_workspace', organizationIds: [], permissions: {} }] },
  exec: { id: 'u2', memberships: [{ workspaceId: 'w1', level: 'executive', organizationIds: ['ORG_T2O'], permissions: { publish: true, manageCampaigns: true } }] },
};

before(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 't', alg: 'RS256' };
  const verifyToken = createTokenVerifier({ issuer: ISS, audience: AUD, keySet: createLocalJWKSet({ keys: [jwk] }) });
  for (const sub of Object.keys(USERS)) tokens[sub] = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 't' }).setSubject(sub).setIssuer(ISS).setAudience(AUD).setExpirationTime('5m').sign(privateKey);
  repo = createMemoryRepo();
  repo.db.orgs.push({ _id: 'ORG_FR', workspaceId: 'w1', name: 'Frequent Research', verifiedDomains: ['frequentresearch.com'] }, { _id: 'ORG_T2O', workspaceId: 'w1', name: 'Turn2Opinion', verifiedDomains: ['turn2opinion.com'] }, { _id: 'ORG_X', workspaceId: 'w2', name: 'Other workspace' });
  repo.db.websites.push({ _id: 'S1', workspaceId: 'w1', organizationId: 'ORG_FR', url: 'https://frequentresearch.com', trackingKey: 'trk_frequent_01' });
  const app = createApp({ config: { trackingSecret: 's'.repeat(32), shortLinkBase: 'https://go.frequentresearch.com' }, repo, verifyToken, resolveUser: async (c) => USERS[c.sub], enqueue: async (j) => enqueued.push(j) });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const call = (path, { as, body, method, headers = {} } = {}) => fetch(base + path, { method: method || (body ? 'POST' : 'GET'), redirect: 'manual', headers: { 'content-type': 'application/json', 'x-workspace-id': 'w1', ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });

test('rejects missing and forged tokens', async () => {
  assert.equal((await call('/api/v1/me')).status, 401);
  assert.equal((await fetch(base + '/api/v1/me', { headers: { authorization: 'Bearer abc.def.ghi' } })).status, 401);
  assert.equal((await call('/api/v1/me', { as: 'mgr' })).status, 200);
});

test('organization isolation across workspace and org scope', async () => {
  const mine = await (await call('/api/v1/organizations', { as: 'exec' })).json();
  assert.deepEqual(mine.map((o) => o._id), ['ORG_T2O']);
  const all = await (await call('/api/v1/organizations', { as: 'mgr' })).json();
  assert.equal(all.length, 2); // never sees workspace w2
  assert.equal((await call('/api/v1/organizations', { as: 'mgr', headers: { 'x-workspace-id': 'w2' } })).status, 403);
  assert.equal((await call('/api/v1/organizations', { as: 'exec', body: { name: 'New', slug: 'new' } })).status, 403);
  assert.equal((await call('/api/v1/organizations', { as: 'mgr', body: { name: 'Samplej', slug: 'samplej' } })).status, 201);
});

test('tracked link: create, redirect, bot filtering, stats', async () => {
  const bad = await call('/api/v1/links', { as: 'mgr', body: { organizationId: 'ORG_FR', destination: 'https://evil.example.com/' } });
  assert.equal(bad.status, 422);
  assert.equal((await call('/api/v1/links', { as: 'exec', body: { organizationId: 'ORG_FR', destination: 'https://frequentresearch.com/' } })).status, 403);
  const res = await call('/api/v1/links', { as: 'mgr', body: { organizationId: 'ORG_FR', destination: 'https://frequentresearch.com/services/', utm: { utm_source: 'linkedin', utm_medium: 'social', utm_campaign: 'b2b' } } });
  assert.equal(res.status, 201);
  const link = await res.json();
  assert.match(link.shortUrl, /^https:\/\/go\.frequentresearch\.com\/r\/[a-z0-9]{7}$/);
  const human = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130' };
  const r1 = await fetch(`${base}/r/${link.slug}`, { redirect: 'manual', headers: human });
  assert.equal(r1.status, 302);
  assert.equal(r1.headers.get('location'), 'https://frequentresearch.com/services/?utm_source=linkedin&utm_medium=social&utm_campaign=b2b');
  await fetch(`${base}/r/${link.slug}`, { redirect: 'manual', headers: human });
  await fetch(`${base}/r/${link.slug}`, { redirect: 'manual', headers: { 'user-agent': 'LinkedInBot/1.0' } });
  await fetch(`${base}/r/${link.slug}`, { method: 'HEAD', redirect: 'manual', headers: human });
  await new Promise((r) => setTimeout(r, 30));
  const stats = await (await call(`/api/v1/links/${link._id}/stats`, { as: 'mgr' })).json();
  assert.equal(stats.clicks, 2);
  assert.equal(stats.unique, 1);
  assert.equal(stats.filtered, 2);
  assert.equal((await fetch(`${base}/r/doesnotexist`, { redirect: 'manual' })).status, 404);
});

test('website collect endpoint validates key and origin, honours DNT', async () => {
  const send = (body, headers = {}) => fetch(base + '/api/v1/collect', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'text/plain', 'user-agent': 'Mozilla/5.0', ...headers } });
  assert.equal((await send({ k: 'trk_frequent_01', t: 'page_view', p: '/' }, { origin: 'https://frequentresearch.com' })).status, 204);
  assert.equal((await send({ k: 'trk_frequent_01', t: 'page_view' }, { origin: 'https://attacker.io' })).status, 403);
  assert.equal((await send({ k: 'unknown_key_99', t: 'page_view' })).status, 404);
  const before = repo.db.events.length;
  assert.equal((await send({ k: 'trk_frequent_01', t: 'form_submit', n: 'Contact' }, { dnt: '1' })).status, 204);
  assert.equal(repo.db.events.length, before);
  assert.equal((await fetch(base + '/sb.js')).status, 200);
});

test('content → approval → idempotent scheduling with blocked platforms skipped', async () => {
  const create = await call('/api/v1/content', { as: 'exec', body: { organizationIds: ['ORG_T2O'], caption: 'Holiday survey week — earn double points!', link: 'https://turn2opinion.com/register', targets: [{ platform: 'facebook', socialAccountId: 'A1' }, { platform: 'linkedin', socialAccountId: 'A2' }, { platform: 'x', socialAccountId: 'A3' }, { platform: 'instagram', socialAccountId: 'A4' }] } });
  assert.equal(create.status, 201);
  const { item, variants } = await create.json();
  assert.equal(variants.find((v) => v.platform === 'x').compatibility.status, 'blocked');
  const sched = { date: '2026-12-20', time: '18:00', timezone: 'Asia/Kolkata' };
  assert.equal((await call(`/api/v1/content/${item._id}/schedule`, { as: 'exec', body: sched })).status, 409); // needs approval
  assert.equal((await call(`/api/v1/content/${item._id}/submit`, { as: 'exec', body: {} })).status, 200);
  assert.equal((await call(`/api/v1/content/${item._id}/approve`, { as: 'exec', body: {} })).status, 403); // executives cannot approve
  assert.equal((await call(`/api/v1/content/${item._id}/approve`, { as: 'mgr', body: {} })).status, 200);
  const s1 = await (await call(`/api/v1/content/${item._id}/schedule`, { as: 'exec', body: sched })).json();
  assert.equal(s1.runAt, '2026-12-20T12:30:00.000Z');
  assert.equal(s1.item.status, 'scheduled');
  assert.deepEqual(s1.results.filter((r) => r.skipped).map((r) => r.platform).sort(), ['instagram', 'x']);
  assert.equal(enqueued.length, 2);
  // Re-approve & schedule again: no duplicate jobs
  repo.db.content.find((c) => c._id === item._id).status = 'approved';
  const s2 = await (await call(`/api/v1/content/${item._id}/schedule`, { as: 'exec', body: sched })).json();
  assert.ok(s2.results.filter((r) => !r.skipped).every((r) => r.duplicate));
  assert.equal(enqueued.length, 2);
});

test('publish now queues immediately for orgs without required approval', async () => {
  repo.db.orgs.find((o) => o._id === 'ORG_FR').approvalPolicy = { required: false, approverLevels: ['manager'] };
  const { item } = await (await call('/api/v1/content', { as: 'mgr', body: { organizationIds: ['ORG_FR'], caption: 'Now!', targets: [{ platform: 'linkedin', socialAccountId: 'L9' }] } })).json();
  const before = enqueued.length;
  const r = await call(`/api/v1/content/${item._id}/publish-now`, { as: 'mgr', body: {} });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.ok(Math.abs(new Date(body.runAt) - Date.now()) < 5000);
  assert.equal(enqueued.length, before + 1);
  assert.ok(repo.db.audit.some((a) => a.action === 'content.publish_now'));
  assert.equal((await call(`/api/v1/content/${item._id}/publish-now`, { as: 'exec', body: {} })).status, 404); // exec has no FR access
});

test('capabilities and compatibility endpoints', async () => {
  const caps = await (await call('/api/v1/integrations/capabilities', { as: 'exec' })).json();
  assert.ok(caps.find((c) => c.key === 'x').paid);
  const chk = await (await call('/api/v1/compatibility/check', { as: 'exec', body: { platforms: ['linkedin', 'pinterest'], variant: { caption: 'hello' } } })).json();
  assert.equal(chk[0].status, 'ready');
  assert.equal(chk[1].status, 'blocked');
});
