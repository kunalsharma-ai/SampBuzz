// Phase 4: self-serve app keys (Setup → Connect apps), Razorpay wallet top-ups, email/WhatsApp to members.
// Provider APIs are replaced by a fake fetch that answers like the official endpoints.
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
import { setupRouter } from '../src/routes/setup.js';
import { createAppKeys, currentEnv, setOverlay } from '../src/lib/appkeys.js';
import { createVault } from '../src/lib/vault.js';
import { runMemberSends, unsubToken, readUnsubToken, buildEmail } from '../src/ads/messaging.js';
import { normaliseAttrs, validateQuery } from '../src/ads/audience.js';

const ISS = 'https://sampguard.test', AUD = 'sampbuzz';
const USERS = {
  root: { id: 'u-root', email: 'root@fr.test', isConsoleAdmin: true, memberships: [{ workspaceId: 'w1', level: 'super_workspace', organizationIds: [] }] },
  sup: { id: 'u-sup', email: 'sup@fr.test', isConsoleAdmin: false, memberships: [{ workspaceId: 'w1', level: 'super_workspace', organizationIds: [] }] },
  mgr: { id: 'u-mgr', isConsoleAdmin: false, memberships: [{ workspaceId: 'w1', level: 'manager', organizationIds: [] }] },
  client: { id: 'u-cl', email: 'c@nova.test', isConsoleAdmin: false, memberships: [], advertisers: [{ workspaceId: 'w1', advertiserId: 'adv1', role: 'owner' }] },
};
const vault = createVault({ keyId: 'k1', key: crypto.randomBytes(32).toString('base64') });
const approvals = {};
const paid = { get: async () => approvals, set: async (_w, id, v) => { approvals[id] = v; } };
const calls = [];
// Fake provider APIs
async function fakeFetch(url, opts = {}) {
  const u = String(url); calls.push({ url: u, opts });
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (u.includes('graph.facebook.com') && u.includes('/oauth/access_token')) return new URL(u).searchParams.get('client_secret') === 'good-secret' ? json(200, { access_token: 'app|tok' }) : json(400, { error: { message: 'Error validating client secret.' } });
  if (u.includes('oauth2.googleapis.com/token')) return json(400, { error: opts.body.includes('client_secret=good') ? 'invalid_grant' : 'invalid_client' });
  if (u === 'https://api.razorpay.com/v1/orders?count=1') return opts.headers.Authorization.includes(Buffer.from('rzp_test_abc:rzsecret').toString('base64')) ? json(200, { items: [] }) : json(401, { error: { description: 'Authentication failed' } });
  if (u === 'https://api.razorpay.com/v1/orders') { const b = JSON.parse(opts.body); return json(200, { id: `order_${calls.length}`, amount: b.amount, currency: 'INR' }); }
  if (u.endsWith('/123456789?fields=display_phone_number,verified_name,quality_rating')) return json(200, { display_phone_number: '+91 98xxxx', verified_name: 'Turn2Opinion', quality_rating: 'GREEN' });
  if (u.includes('/message_templates')) return json(200, { data: [{ name: 'weekly_offer', language: 'en', status: 'APPROVED', category: 'MARKETING', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Hi {{1}}, {{2}}' }] }] });
  if (u.endsWith('/123456789/messages')) return json(200, { messages: [{ id: `wamid.${calls.length}` }] });
  if (u === 'https://mail.fr.test/api/v1/send') { const b = JSON.parse(opts.body); return b.to.includes('bounce') ? json(500, { error: 'mailbox full' }) : json(200, { id: `m-${calls.length}` }); }
  return json(404, { error: 'unexpected ' + u });
}

let server, base, store, appKeys; const tokens = {};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbp4-'));
const config = { trackingSecret: 's'.repeat(32), publicBaseUrl: 'https://buzz.test', appBaseUrl: 'https://buzz.test' };
const member = (i, o = {}) => ({ _id: `m${i}`, workspaceId: 'w1', source: 't2o', memberRef: `mem-${i}`, attrs: normaliseAttrs({ 'c.city': 'Delhi' }), consent: { offers: true, email: true, whatsapp: i % 2 === 0 }, reach: { web: true, email: true, wa: i % 2 === 0 }, contact: { email: vault.encrypt(i === 3 ? 'bounce@x.test' : `p${i}@x.test`), ...(i % 2 === 0 ? { phone: vault.encrypt('+919800000000') } : {}) }, ...o });

before(async () => {
  setOverlay({});
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 't', alg: 'RS256' };
  for (const sub of Object.keys(USERS)) tokens[sub] = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 't' }).setSubject(sub).setIssuer(ISS).setAudience(AUD).setExpirationTime('5m').sign(privateKey);
  store = createMemoryAdsStore({
    advertisers: [{ _id: 'adv1', workspaceId: 'w1', name: 'Nova', walletMicros: 10e6, status: 'active', billingEmail: 'b@nova.test' }],
    creatives: [{ _id: 'cr1', workspaceId: 'w1', advertiserId: 'adv1', name: 'Offer', type: 'image', assetUrl: '/m/abc.png', clickUrl: 'https://nova.test/offer', headline: 'Save 20%', status: 'approved' }],
    audiences: [{ _id: 'aud1', workspaceId: 'w1', name: 'Delhi', query: validateQuery({ sources: ['t2o'], groups: [[{ a: 'c.city', v: ['Delhi'] }]] }) }],
    campaigns: [{ _id: 'k1', workspaceId: 'w1', advertiserId: 'adv1', name: 'Offer blast', status: 'live', channels: ['email', 'wa'], creativeIds: ['cr1'], targeting: { audienceId: 'aud1' }, message: { subject: 'A deal for you' }, delivered: { impressions: 0, clicks: 0, completes: 0 }, spentMicros: 0 }],
    members: [1, 2, 3, 4, 5].map((i) => member(i)).concat([member(6, { consent: { offers: true, email: false, whatsapp: false } })]),
  });
  appKeys = createAppKeys({ store, vault });
  await appKeys.load();
  const ads = adsRouters({ config, store, storageDir: tmp, paid, vault, fetchImpl: fakeFetch });
  const app = createApp({ config, repo: createMemoryRepo(), verifyToken: createTokenVerifier({ issuer: ISS, audience: AUD, keySet: createLocalJWKSet({ keys: [jwk] }) }), resolveUser: async (c) => USERS[c.sub], extra: { public: [ads.pub], authed: [ads.portal], workspace: [ads.admin, setupRouter({ appKeys, config, paid, fetchImpl: fakeFetch })] } });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); setOverlay({}); fs.rmSync(tmp, { recursive: true, force: true }); });
const call = (p, { as, body, method, headers = {}, raw } = {}) => fetch(base + p, { method: method || (body || raw ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', 'x-workspace-id': 'w1', ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
const J = async (r) => ({ status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) });

test('setup: only a Console Administrator changes keys; secrets are encrypted and never sent back', async () => {
  assert.equal((await call('/api/v1/setup/apps', { as: 'mgr' })).status, 403);
  const list = await J(await call('/api/v1/setup/apps', { as: 'sup' }));
  assert.equal(list.body.canEdit, false);
  assert.ok(list.body.apps.find((a) => a.id === 'meta').urls[0].value.endsWith('/api/v1/oauth/callback/meta'));
  assert.equal((await call('/api/v1/setup/apps/meta', { as: 'sup', method: 'PUT', body: { values: { META_APP_ID: '1234567' } } })).status, 403);
  assert.equal((await J(await call('/api/v1/setup/apps/meta', { as: 'root', method: 'PUT', body: { values: { META_APP_ID: 'abc' } } }))).status, 400); // wrong format
  assert.equal((await call('/api/v1/setup/apps/meta', { as: 'root', method: 'PUT', body: { values: { META_APP_ID: '1234567', META_APP_SECRET: 'bad-secret' } } })).status, 200);
  const doc = await store.col('appKeys').findOne({ provider: 'meta' });
  assert.ok(!doc.cipher.includes('bad-secret') && !doc.cipher.includes('1234567'));
  assert.equal(currentEnv().META_APP_ID, '1234567'); // applied without a restart
  const meta = (await J(await call('/api/v1/setup/apps', { as: 'root' }))).body.apps.find((a) => a.id === 'meta');
  assert.equal(meta.fields.find((f) => f.k === 'META_APP_SECRET').value, '••••cret');
  assert.ok(!JSON.stringify(meta).includes('bad-secret'));
  const t1 = await J(await call('/api/v1/setup/apps/meta/test', { as: 'root', body: {} }));
  assert.equal(t1.body.ok, false);
  // An empty secret keeps the old one; a new one replaces it
  await call('/api/v1/setup/apps/meta', { as: 'root', method: 'PUT', body: { values: { META_APP_ID: '1234567', META_APP_SECRET: '' } } });
  assert.equal(currentEnv().META_APP_SECRET, 'bad-secret');
  await call('/api/v1/setup/apps/meta', { as: 'root', method: 'PUT', body: { values: { META_APP_SECRET: 'good-secret' } } });
  assert.equal((await J(await call('/api/v1/setup/apps/meta/test', { as: 'root', body: {} }))).body.ok, true);
  await call('/api/v1/setup/apps/google', { as: 'root', method: 'PUT', body: { values: { GOOGLE_CLIENT_ID: 'x.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'good' } } });
  assert.equal((await J(await call('/api/v1/setup/apps/google/test', { as: 'root', body: {} }))).body.ok, true);
  const clear = await call('/api/v1/setup/apps/google', { as: 'root', method: 'DELETE' });
  assert.equal(clear.status, 204);
  assert.equal(currentEnv().GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_ID);
  assert.equal((await J(await call('/api/v1/setup/apps/meta/approval', { as: 'root', method: 'PUT', body: { approved: true } }))).status, 400); // Meta pages are free
});

test('razorpay: restricted until approved, signed checkout credits the wallet once, webhook is verified', async () => {
  await call('/api/v1/setup/apps/razorpay', { as: 'root', method: 'PUT', body: { values: { RAZORPAY_KEY_ID: 'rzp_test_abc', RAZORPAY_KEY_SECRET: 'rzsecret', RAZORPAY_WEBHOOK_SECRET: 'hooksecret' } } });
  assert.equal((await J(await call('/api/v1/setup/apps/razorpay/test', { as: 'root', body: {} }))).body.ok, true);
  assert.equal((await J(await call('/api/v1/portal/adv1/pay/config', { as: 'client' }))).body.enabled, false);
  assert.equal((await call('/api/v1/portal/adv1/pay/order', { as: 'client', body: { amount: 1000 } })).status, 409);
  await call('/api/v1/setup/apps/razorpay/approval', { as: 'root', method: 'PUT', body: { approved: true } });
  const cfg = await J(await call('/api/v1/portal/adv1/pay/config', { as: 'client' }));
  assert.deepEqual([cfg.body.enabled, cfg.body.test, cfg.body.keyId], [true, true, 'rzp_test_abc']);
  assert.equal((await call('/api/v1/portal/adv1/pay/order', { as: 'client', body: { amount: 100 } })).status, 400); // minimum ₹500
  const o = await J(await call('/api/v1/portal/adv1/pay/order', { as: 'client', body: { amount: 1000 } }));
  assert.equal(o.status, 201); assert.equal(o.body.amountPaise, 100000);
  const sig = (s) => crypto.createHmac('sha256', 'rzsecret').update(s).digest('hex');
  assert.equal((await call('/api/v1/portal/adv1/pay/verify', { as: 'client', body: { razorpay_order_id: o.body.orderId, razorpay_payment_id: 'pay_1', razorpay_signature: sig('forged') } })).status, 400);
  const v = await J(await call('/api/v1/portal/adv1/pay/verify', { as: 'client', body: { razorpay_order_id: o.body.orderId, razorpay_payment_id: 'pay_1', razorpay_signature: sig(`${o.body.orderId}|pay_1`) } }));
  assert.equal(v.body.walletRupees, 1010);
  // The webhook for the same payment must not credit again; a bad signature is refused
  const hook = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: o.body.orderId, amount: 100000, currency: 'INR' } } } });
  const hsig = crypto.createHmac('sha256', 'hooksecret').update(hook).digest('hex');
  assert.equal((await call('/api/v1/pay/razorpay/webhook', { raw: hook, headers: { 'x-razorpay-signature': 'ab'.repeat(32) } })).status, 400);
  assert.equal((await call('/api/v1/pay/razorpay/webhook', { raw: hook, headers: { 'x-razorpay-signature': hsig } })).status, 200);
  assert.equal((await store.col('advertisers').findOne({ _id: 'adv1' })).walletMicros, 1010e6);
  // A second order paid only through the webhook (browser closed) still credits
  const o2 = await J(await call('/api/v1/portal/adv1/pay/order', { as: 'client', body: { amount: 500 } }));
  const hook2 = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_2', order_id: o2.body.orderId, amount: 50000, currency: 'INR' } } } });
  await call('/api/v1/pay/razorpay/webhook', { raw: hook2, headers: { 'x-razorpay-signature': crypto.createHmac('sha256', 'hooksecret').update(hook2).digest('hex') } });
  assert.equal((await store.col('advertisers').findOne({ _id: 'adv1' })).walletMicros, 1510e6);
  assert.equal((await store.col('walletTx').find({ advertiserId: 'adv1' })).length, 2);
});

test('members: import keeps contact details encrypted and only for opted-in channels', async () => {
  const r = await J(await call('/api/v1/ads/audiences/members/import', { as: 'mgr', body: { members: [{ source: 't2o', memberRef: 'imp-1', email: 'Asha@Example.com', phone: '+919811111111', attrs: { 'c.city': 'Delhi' }, consent: { offers: true, email: true, whatsapp: false } }] } }));
  assert.equal(r.body.imported, 1);
  const m = store.db.members.find((x) => x.memberRef === 'imp-1');
  assert.equal(vault.decrypt(m.contact.email), 'asha@example.com');
  assert.equal(m.contact.phone, undefined); // no WhatsApp consent → number not kept
  assert.ok(!JSON.stringify(m).includes('Asha'));
  store.db.members.splice(store.db.members.indexOf(m), 1);
});

test('members: email + WhatsApp sends — opted-in only, once per campaign, charged, refunded on failure, unsubscribe', async () => {
  await call('/api/v1/setup/apps/email', { as: 'root', method: 'PUT', body: { values: { EMAIL_MODE: 'mailhub', EMAIL_API_URL: 'https://mail.fr.test/api/v1/send', EMAIL_API_KEY: 'mk', EMAIL_FROM: 'Turn2Opinion <offers@t2o.test>' } } });
  await call('/api/v1/setup/apps/whatsapp', { as: 'root', method: 'PUT', body: { values: { WHATSAPP_PHONE_NUMBER_ID: '123456789', WHATSAPP_WABA_ID: '987654321', WHATSAPP_TOKEN: 'watoken', WHATSAPP_APP_SECRET: 'appsecret', WHATSAPP_VERIFY_TOKEN: 'verify-me' } } });
  const wt = await J(await call('/api/v1/setup/apps/whatsapp/test', { as: 'root', body: {} }));
  assert.equal(wt.body.ok, true); assert.match(wt.body.message, /Approved templates: 1/);
  const deps = { store, vault, secret: config.trackingSecret, baseUrl: config.publicBaseUrl, mediaBase: 'https://buzz.test', paidGet: paid.get, fetchImpl: fakeFetch, now: new Date() };
  approvals.whatsapp = false;
  const wallet0 = (await store.col('advertisers').findOne({ _id: 'adv1' })).walletMicros;
  const r1 = await runMemberSends({ ...deps, env: currentEnv() });
  assert.equal(r1.sent, 4); assert.equal(r1.failed, 1); // members 1,2,4,5 by email; member 3 bounces; member 6 did not opt in
  assert.ok(r1.notes.some((n) => /WhatsApp spend is not approved/.test(n)));
  assert.equal((await store.col('advertisers').findOne({ _id: 'adv1' })).walletMicros, wallet0 - 4 * 0.3e6); // failed send refunded
  const mail = calls.filter((c) => c.url.endsWith('/send')).map((c) => JSON.parse(c.opts.body)).find((b) => b.to === 'p1@x.test');
  assert.equal(mail.subject, 'A deal for you');
  assert.match(mail.headers['List-Unsubscribe'], /\/api\/v1\/u\//);
  assert.ok(!calls.some((c) => c.opts.body?.includes?.('p6@x.test')));
  // Same day, same campaign → nobody gets it twice (member 3 failed, so may be retried)
  const r2 = await runMemberSends({ ...deps, env: currentEnv() });
  assert.equal(r2.sent, 0);
  // WhatsApp: approved spend + approved template → members who opted in to WhatsApp (2, 4)
  approvals.whatsapp = true;
  await call('/api/v1/ads/campaigns/k1/message', { as: 'mgr', method: 'PUT', body: { subject: 'A deal for you', waTemplate: 'weekly_offer', waLang: 'en', waParams: ['there', 'save 20% today'] } });
  const st = await J(await call('/api/v1/ads/messaging/status', { as: 'mgr' }));
  assert.equal(st.body.whatsapp.templates[0].params, 2);
  const r3 = await runMemberSends({ ...deps, env: currentEnv() });
  assert.equal(r3.sent, 2);
  const wa = calls.filter((c) => c.url.endsWith('/123456789/messages')).map((c) => JSON.parse(c.opts.body));
  assert.equal(wa[0].template.name, 'weekly_offer');
  assert.equal(wa[0].template.components[0].parameters[0].image.link, 'https://buzz.test/m/abc.png');
  // Delivery receipts: signed webhook moves sent → read; a failed message is refunded
  const rows = await store.col('sends').find({ channel: 'wa' });
  const body = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: rows[0].providerId, status: 'read' }, { id: rows[1].providerId, status: 'failed', errors: [{ title: 'Not a WhatsApp user' }] }] } }] }] });
  const before = (await store.col('advertisers').findOne({ _id: 'adv1' })).walletMicros;
  assert.equal((await call('/api/v1/webhooks/whatsapp', { raw: body, headers: { 'x-hub-signature-256': 'sha256=' + 'a'.repeat(64) } })).status, 401);
  assert.equal((await call('/api/v1/webhooks/whatsapp', { raw: body, headers: { 'x-hub-signature-256': 'sha256=' + crypto.createHmac('sha256', 'appsecret').update(body).digest('hex') } })).status, 200);
  const sum = (await J(await call('/api/v1/ads/campaigns/k1/sends', { as: 'mgr' }))).body;
  assert.deepEqual([sum.wa.read, sum.wa.failed, sum.email.sent, sum.email.failed], [1, 1, 4, 1]);
  assert.equal((await store.col('advertisers').findOne({ _id: 'adv1' })).walletMicros, before + 1.2e6);
  assert.equal(await (await fetch(`${base}/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42`)).text(), '42');
  // Unsubscribe link turns email off for that member
  const m1 = store.db.members.find((x) => x.memberRef === 'mem-1');
  const tok = unsubToken(config.trackingSecret, m1, 'email');
  assert.equal(readUnsubToken(config.trackingSecret, tok.slice(0, -1) + (tok.endsWith('A') ? 'B' : 'A')), null);
  const page = await fetch(`${base}/api/v1/u/${tok}`);
  assert.match(await page.text(), /unsubscribed/);
  assert.equal(store.db.members.find((x) => x.memberRef === 'mem-1').consent.email, false);
  // Empty wallet pauses the campaign instead of sending for free
  await store.col('advertisers').update({ _id: 'adv1' }, { walletMicros: 0 });
  store.db.members.push(member(8));
  const r4 = await runMemberSends({ ...deps, env: currentEnv(), now: new Date(Date.now() + 864e5) });
  assert.equal(r4.sent, 0);
  assert.equal((await store.col('campaigns').findOne({ _id: 'k1' })).pauseReason, 'wallet_empty');
});

test('email: HTML escapes campaign text and adds UTM tags', () => {
  const e = buildEmail({ _id: 'k9', name: 'x', message: { text: '<script>alert(1)</script>' } }, { clickUrl: 'https://nova.test/a', assetUrl: '/m/a.png', headline: 'Hi & bye' }, { unsubUrl: 'https://buzz.test/api/v1/u/t', mediaBase: 'https://buzz.test' });
  assert.ok(!e.html.includes('<script>'));
  assert.match(e.html, /utm_source=sampbuzz&amp;utm_medium=email&amp;utm_campaign=k9/);
  assert.match(e.html, /Hi &amp; bye/);
});
