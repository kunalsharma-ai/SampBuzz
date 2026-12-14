// LIVE end-to-end suite against a real MongoDB (all Mongo-backed modules).
// Skipped unless MONGO_URI_TEST is set — run it on your VPS/staging before go-live:
//   MONGO_URI_TEST=mongodb://localhost:27017/sampbuzz_e2e npm run test:live
// It creates and then drops its own database. Platform calls are not made (queue is faked).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose';

const URI = process.env.MONGO_URI_TEST;
const skip = !URI && 'set MONGO_URI_TEST to run the live MongoDB suite';
let server, base, token, mongoose, M, wsId, orgFr, orgT2o, queued = [];
const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-e2e-'));

before(async () => {
  if (!URI) return;
  mongoose = (await import('mongoose')).default;
  M = await import('../src/models/index.js');
  await M.connectDb(URI);
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(M).filter((x) => x?.modelName).map((m) => m.syncIndexes()));
  const { createApp } = await import('../src/app.js');
  const { createMongoRepo } = await import('../src/repo/mongo.js');
  const { createTokenVerifier } = await import('../src/auth/oidc.js');
  const { createVault } = await import('../src/lib/vault.js');
  const { adminRouter, consoleRouter } = await import('../src/routes/admin.js');
  const { oauthRouters } = await import('../src/routes/oauth.js');
  const { mediaRouter } = await import('../src/routes/media.js');
  const { operationsRouter } = await import('../src/routes/operations.js');
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k', alg: 'RS256' };
  const config = { trackingSecret: 's'.repeat(32), shortLinkBase: 'https://go.test', publicBaseUrl: 'https://buzz.test', appBaseUrl: 'https://buzz.test', vault: { keyId: 'k1', key: crypto.randomBytes(32).toString('base64') } };
  const vault = createVault(config.vault);
  const queueApi = { enqueue: async (j) => queued.push(j), reschedule: async () => {}, remove: async () => {}, automationEvent: async () => {}, scheduleReport: async () => {} };
  const ws = await M.Workspace.create({ name: 'Frequent Research', slug: 'fr' }); wsId = String(ws._id);
  const user = await M.User.create({ sub: 'kunal', email: 'kunal@test', name: 'Kunal', isConsoleAdmin: true });
  await M.OrganizationMember.create({ workspaceId: ws._id, userId: user._id, level: 'super_workspace', organizationIds: [] });
  token = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'k' }).setSubject('kunal').setIssuer('https://sg').setAudience('sampbuzz').setExpirationTime('10m').sign(privateKey);
  const resolveUser = async (c) => { const u = await M.User.findOne({ sub: c.sub }).lean(); const ms = await M.OrganizationMember.find({ userId: u._id }).lean(); return { id: String(u._id), isConsoleAdmin: u.isConsoleAdmin, memberships: ms.map((m) => ({ workspaceId: String(m.workspaceId), level: m.level, organizationIds: (m.organizationIds || []).map(String), permissions: m.permissions || {} })) }; };
  const oauth = oauthRouters({ config, vault });
  const app = createApp({ config, repo: createMongoRepo(), resolveUser, verifyToken: createTokenVerifier({ issuer: 'https://sg', audience: 'sampbuzz', keySet: createLocalJWKSet({ keys: [jwk] }) }), enqueue: queueApi.enqueue,
    staticMediaDir: path.join(storageDir, 'media'), extra: { public: [oauth.pub], authed: [consoleRouter()], workspace: [adminRouter({ vault, keyId: config.vault.keyId }), oauth.authed, mediaRouter({ storageDir, queueApi }), operationsRouter({ config, vault, queueApi, storageDir })] } });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(async () => { if (!URI) return; server.close(); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); fs.rmSync(storageDir, { recursive: true, force: true }); });

const call = async (p, { body, method, raw, headers = {} } = {}) => {
  const r = await fetch(base + p, { method: method || (body !== undefined ? 'POST' : 'GET'), headers: { authorization: `Bearer ${token}`, 'x-workspace-id': wsId, ...(raw ? {} : { 'content-type': 'application/json' }), ...headers }, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
};

test('organizations, members, approval policy, search', { skip }, async () => {
  orgFr = (await call('/organizations', { body: { name: 'Frequent Research', slug: 'frequent-research', websiteUrl: 'https://frequentresearch.com', verifiedDomains: ['frequentresearch.com'] } })).body._id;
  orgT2o = (await call('/organizations', { body: { name: 'Turn2Opinion', slug: 'turn2opinion', verifiedDomains: ['turn2opinion.com'] } })).body._id;
  assert.equal((await call('/organizations')).body.length, 2);
  const m = await call('/members', { body: { email: 'riya@test', name: 'Riya', jobTitle: 'Content Lead', level: 'executive', organizationIds: [orgT2o], permissions: { publish: true } } });
  assert.equal(m.status, 201);
  assert.equal((await call('/members')).body.length, 2);
  assert.equal((await call(`/organizations/${orgFr}/approval-policy`, { method: 'PUT', body: { required: false, approverLevels: ['manager'] } })).status, 200);
  assert.equal((await call(`/organizations/${orgT2o}`, { method: 'PATCH', body: { timezone: 'America/New_York' } })).body.timezone, 'America/New_York');
  assert.equal((await call('/workspaces')).body.length, 1);
});

test('media upload dedupe + brand kit + templates', { skip }, async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000002000000030806000000', 'hex');
  const up = (b) => fetch(`${base}/media?organizationId=${orgFr}&folder=Q1`, { method: 'POST', body: b, headers: { authorization: `Bearer ${token}`, 'x-workspace-id': wsId, 'content-type': 'image/png', 'x-filename': 'banner.png' } }).then((r) => r.json());
  const a = await up(png), b = await up(png);
  assert.equal(a._id, b._id); assert.equal(b.deduplicated, true);
  assert.equal(a.width, 2); assert.equal(a.height, 3);
  assert.equal((await call('/media')).body.total, 1);
  assert.equal((await call(`/organizations/${orgFr}/brand`, { method: 'PUT', body: { colors: ['#1d4ed8'], hashtags: ['#MarketResearch'] } })).status, 200);
  assert.equal((await call(`/organizations/${orgFr}/templates`, { body: { platform: 'linkedin', name: 'Std', body: '{{caption}} {{hashtags}}' } })).status, 201);
  assert.equal((await call(`/organizations/${orgFr}/brand`)).body.templates.length, 1);
});

test('content: create → publish now (approval off) → calendar → audit → performance', { skip }, async () => {
  const acc = await M.SocialAccount.create({ workspaceId: wsId, organizationId: orgFr, platform: 'linkedin', externalId: '111', name: 'FR LinkedIn', status: 'connected', tokenExpiresAt: new Date(Date.now() + 30 * 864e5) });
  const c = await call('/content', { body: { organizationIds: [orgFr], caption: 'ISO 20252 explained', targets: [{ platform: 'linkedin', socialAccountId: String(acc._id) }, { platform: 'x', socialAccountId: String(acc._id) }] } });
  assert.equal(c.status, 201);
  const now = await call(`/content/${c.body.item._id}/publish-now`, { body: {} });
  assert.equal(now.status, 200);
  assert.equal(queued.length, 1); // X skipped (paid, not approved)
  assert.equal((await call(`/content/${c.body.item._id}/publish-now`, { body: {} })).body.results.find((r) => !r.skipped).duplicate, true);
  const cal = await call('/calendar');
  assert.ok(cal.body.some((i) => i._id === c.body.item._id && i.jobs.length === 1));
  assert.equal((await call(`/content/${c.body.item._id}/cancel`, { body: {} })).status, 200);
  const perf = await call('/members/performance');
  assert.ok(perf.body[0].created >= 1);
  assert.ok((await call('/audit-logs')).body.length >= 3);
  assert.ok((await call('/search?q=ISO')).body.content.length === 1);
  assert.equal((await call('/integrations/accounts')).body[0].health, 'healthy');
});

test('websites, campaigns + links + performance, analytics, creatives', { skip }, async () => {
  const w = await call('/websites', { body: { organizationId: orgFr, name: 'FR site', url: 'https://www.frequentresearch.com', technology: 'static' } });
  assert.equal(w.status, 201); assert.match(w.body.snippet, /data-key="trk_/);
  assert.equal((await call(`/websites/${w.body._id}/test`, { body: {} })).body.ok, true);
  const k = await call('/campaigns', { body: { organizationId: orgFr, name: 'B2B Push', objective: 'lead_generation', landingPage: 'https://frequentresearch.com/services', platforms: ['linkedin', 'facebook'], budget: 1000 } });
  assert.equal(k.status, 201);
  const links = await call(`/campaigns/${k.body._id}/links`, { body: {} });
  assert.equal(links.body.length, 2); assert.match(links.body[0].finalUrl, /utm_campaign=b2b-push/);
  await M.TrackingEvent.create([{ workspaceId: wsId, organizationId: orgFr, campaignId: k.body._id, type: 'click', traffic: 'human', visitor: 'v1' }, { workspaceId: wsId, organizationId: orgFr, campaignId: k.body._id, type: 'form_submit', traffic: 'human', visitor: 'v1' }]);
  const p = (await call(`/campaigns/${k.body._id}/performance`)).body;
  assert.deepEqual([p.clicks, p.leads, p.conversionRate, p.costPerLead], [1, 1, 1, 1000]);
  const today = new Date().toISOString().slice(0, 10);
  const acc = await M.SocialAccount.findOne({ organizationId: orgFr });
  await M.AnalyticsSnapshot.create({ workspaceId: wsId, organizationId: orgFr, socialAccountId: acc._id, platform: 'linkedin', date: today, metrics: { followers: 500, impressions: 40 } });
  assert.equal((await call('/analytics/growth')).body.totalFollowers, 500);
  assert.equal((await call(`/analytics/compare?aFrom=${today}&aTo=${today}&bFrom=2026-01-01&bTo=2026-01-31`)).body[0].metrics[0].current, 40);
  assert.equal((await call('/analytics/website')).status, 200);
  assert.ok(Array.isArray((await call('/analytics/creatives')).body));
});

test('automations, reports (PDF/XLSX/CSV), notifications, whatsapp contacts, paid approval', { skip }, async () => {
  const wf = await call('/automations', { body: { name: 'Retry', trigger: { event: 'publish_failed' }, steps: [{ kind: 'action', params: { type: 'notify' } }] } });
  assert.equal(wf.status, 201);
  assert.equal((await call(`/automations/${wf.body._id}/toggle`, { body: {} })).body.enabled, true);
  assert.equal((await call('/automations', { body: { name: 'Bad', trigger: { event: 'nope' }, steps: [] } })).status, 422);
  for (const format of ['pdf', 'xlsx', 'csv']) {
    const r = await call('/reports', { body: { type: 'weekly', organizationId: orgFr, format } });
    assert.equal(r.status, 201);
    const dl = await fetch(`${base}/reports/${r.body._id}/download`, { headers: { authorization: `Bearer ${token}`, 'x-workspace-id': wsId } });
    assert.equal(dl.status, 200);
  }
  await M.Notification.create({ workspaceId: wsId, userId: (await M.User.findOne({ sub: 'kunal' }))._id, kind: 'publish_failed', title: 'x' });
  assert.equal((await call('/notifications')).body.length, 1);
  assert.equal((await call('/notifications/read-all', { body: {} })).status, 204);
  const wa = await call('/whatsapp/contacts', { body: { organizationId: orgT2o, contacts: [{ phone: '+919810000000', optInAt: '2026-11-01', optInSource: 'T2O signup checkbox' }] } });
  assert.equal(wa.body.upserted, 1);
  assert.equal((await call('/whatsapp/contacts', { body: { organizationId: orgT2o, contacts: [{ phone: '98100', optInAt: '2026-11-01', optInSource: 'x' }] } })).status, 400);
  assert.equal((await call('/whatsapp/number', { body: { organizationId: orgT2o, name: 'T2O WhatsApp', phoneNumberId: '1234567890', wabaId: '9876543210', accessToken: 'x'.repeat(30) } })).status, 201);
  assert.equal((await call('/integrations/paid/x', { method: 'PUT', body: { approved: true } })).body.approved, true);
  assert.equal((await call('/integrations/paid')).body.find((p) => p.platform === 'x').approved, true);
});
