// Ads module: decision engine, billing, audience engine, signed tokens, and the full HTTP flow
// (agency admin → site serving → events & wallet → client portal → partners → invoices) against
// the real Express app, real JWT verification and the in-memory ads store.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose';
import { createApp } from '../src/app.js';
import { createTokenVerifier } from '../src/auth/oidc.js';
import { createMemoryRepo } from '../src/repo/memory.js';
import { createMemoryAdsStore } from '../src/ads/store.js';
import { adsRouters } from '../src/routes/ads.js';
import { designsRouter } from '../src/routes/designs.js';
import { decide, matchPlacement, pacing, istSlot } from '../src/ads/engine.js';
import { chargeFor, buildInvoiceLines, clientCpm, toMicros } from '../src/ads/billing.js';
import { validateQuery, compileQuery, memberMatches, publicCount, ATTR, searchOptions, catalogFor, normaliseAttrs } from '../src/ads/audience.js';
import { signToken, verifyToken, signMemberRef, verifyMemberRef, shouldAutoPause, clickVerdict } from '../src/ads/security.js';

// ── Engine ──────────────────────────────────────────────────────────────────
const now = new Date('2027-01-10T06:30:00Z');
const A = (id, o = {}) => ({ _id: id, name: id, walletMicros: 1e9, status: 'active', ...o });
const CR = (id, adv, type = 'image') => ({ _id: id, advertiserId: adv, type, status: 'approved' });
const CP = (id, adv, cr, o = {}) => ({ _id: id, advertiserId: adv, creativeIds: [cr], status: 'live', model: 'CPM', rate: 200, priority: 'standard', targeting: {}, delivered: { impressions: 0 }, spentMicros: 0, ...o });
const place = (zones, maxAds = 4) => ({ page: '/', maxAds, zones });

test('engine: page matching — exact, prefix, catch-all', () => {
  const ps = [{ page: '*' }, { page: '/blog/*' }, { page: '/' }, { page: '/blog/india/*' }];
  assert.equal(matchPlacement(ps, '/').page, '/');
  assert.equal(matchPlacement(ps, '/blog/post-1?x=1').page, '/blog/*');
  assert.equal(matchPlacement(ps, '/blog/india/delhi').page, '/blog/india/*');
  assert.equal(matchPlacement(ps, '/about').page, '*');
});

test('engine: priority tiers, advertiser separation, max ads and one modal per page', () => {
  const advertisers = [A('a1'), A('a2'), A('h', { house: true })];
  const creatives = [CR('c1', 'a1'), CR('c1b', 'a1'), CR('c2', 'a2'), CR('ch', 'h'), CR('v1', 'a1', 'video'), CR('v2', 'a2', 'video')];
  const campaigns = [CP('k1', 'a1', 'c1', { priority: 'standard' }), CP('k1b', 'a1', 'c1b', { priority: 'sponsorship' }), CP('k2', 'a2', 'c2'), CP('kh', 'h', 'ch', { priority: 'house', model: 'House' })];
  const picks = decide({ placement: place({ hbanner: {}, inline1: {}, sideR: {}, footer: {} }, 3), zonesOnPage: ['hbanner', 'inline1', 'sideR', 'footer'], campaigns, creatives, advertisers, now, siteId: 's', rnd: () => 0 });
  assert.equal(picks.length, 3); // max ads per page
  assert.equal(picks[0].campaign._id, 'k1b'); // sponsorship wins the first slot
  assert.equal(new Set(picks.map((p) => p.advertiser._id)).size, 3); // one ad per advertiser
  const modal = decide({ placement: place({ popup: {}, inter: {} }), campaigns: [CP('m1', 'a1', 'v1'), CP('m2', 'a2', 'v2')], creatives, advertisers, now, siteId: 's', rnd: () => 0 });
  assert.equal(modal.length, 1); // only one modal overlay
  const houseTwice = decide({ placement: place({ sticky: { fallbackCreativeIds: ['ch'] }, corner: { fallbackCreativeIds: ['ch'] } }), campaigns: [], creatives, advertisers, now, siteId: 's', rnd: () => 0 });
  assert.equal(houseTwice.length, 2); // house brands can fill more than one empty slot
});

test('engine: device, zone presence, frequency cap, wallet, budget, daypart, pacing and fallback', () => {
  const advertisers = [A('a1'), A('broke', { walletMicros: 0 }), A('h', { house: true })];
  const creatives = [CR('c1', 'a1'), CR('cb', 'broke'), CR('ch', 'h')];
  const base = { creatives, advertisers, now, siteId: 's', rnd: () => 0 };
  assert.equal(decide({ ...base, placement: place({ sideR: {} }), zonesOnPage: ['sideR'], device: 'mobile', campaigns: [CP('k', 'a1', 'c1')] }).length, 0); // sidebars are desktop-only
  assert.equal(decide({ ...base, placement: place({ inline1: {} }), zonesOnPage: [], campaigns: [CP('k', 'a1', 'c1')] }).length, 0); // slot not on page
  assert.equal(decide({ ...base, placement: place({ inline1: {} }), zonesOnPage: ['inline1'], campaigns: [CP('k', 'a1', 'c1', { targeting: { freqCapPerDay: 2 } })], freq: { k: 2 } }).length, 0);
  assert.equal(decide({ ...base, placement: place({ inline1: {} }), zonesOnPage: ['inline1'], campaigns: [CP('k', 'broke', 'cb')] }).length, 0); // empty wallet
  assert.equal(decide({ ...base, placement: place({ inline1: {} }), zonesOnPage: ['inline1'], campaigns: [CP('k', 'a1', 'c1', { budgetMicros: 100, spentMicros: 100 })] }).length, 0);
  assert.equal(decide({ ...base, placement: place({ inline1: {} }), zonesOnPage: ['inline1'], campaigns: [CP('k', 'a1', 'c1', { targeting: { daypart: ['0-03'] } })] }).length, 0);
  assert.equal(istSlot(now), '0-12'); // Sunday 12:00 IST
  assert.equal(decide({ ...base, placement: place({ inline1: {} }), zonesOnPage: ['inline1'], campaigns: [CP('k', 'a1', 'c1', { targeting: { daypart: ['0-12'] } })] }).length, 1);
  const ahead = CP('k', 'a1', 'c1', { goalImpressions: 1000, startAt: '2027-01-01', endAt: '2027-01-31', delivered: { impressions: 900 } });
  assert.equal(pacing(ahead, now).ok, false);
  const fb = decide({ ...base, placement: place({ inline1: { fallbackCreativeIds: ['ch'] } }), zonesOnPage: ['inline1'], campaigns: [ahead] });
  assert.equal(fb[0].creative._id, 'ch'); // house fills the slot
  assert.equal(fb[0].campaign, null);
  const vid = decide({ ...base, placement: place({ inline1: { formats: ['video'] } }), zonesOnPage: ['inline1'], campaigns: [CP('k', 'a1', 'c1')] });
  assert.equal(vid.length, 0); // image creative in a video-only zone
});

test('billing: per-model charges, client price and GST invoice', () => {
  assert.equal(chargeFor({ model: 'CPM', rate: 200 }, 'imp'), 200_000); // ₹0.20 per impression
  assert.equal(chargeFor({ model: 'CPM', rate: 200 }, 'click'), 0);
  assert.equal(chargeFor({ model: 'CPC', rate: 9 }, 'click'), 9_000_000);
  assert.equal(chargeFor({ model: 'CPV', rate: 1.2 }, 'complete'), 1_200_000);
  assert.equal(chargeFor({ model: 'House', priority: 'house' }, 'imp'), 0);
  assert.equal(clientCpm(180, 25), 225);
  const inv = buildInvoiceLines([{ campaignId: 'k', name: 'A', impressions: 10, spendMicros: toMicros(100) }, { campaignId: 'k', impressions: 5, spendMicros: toMicros(50) }]);
  assert.equal(inv.subtotalMicros, toMicros(150)); assert.equal(inv.gstMicros, toMicros(27)); assert.equal(inv.totalMicros, toMicros(177));
});

test('audience: catalog from the panel exports, validation, compiled filter, matching, consent and minimum size', () => {
  assert.equal(ATTR['c.gender'].type, 'multi');
  assert.equal(ATTR['c.state'].type, 'lookup');
  assert.deepEqual(searchOptions('c.state', 'delhi', 'IN'), [['Delhi', 'IN-DL']]);
  assert.ok(catalogFor(false).some((g) => g.category.startsWith('Turn2Opinion')));
  assert.ok(!JSON.stringify(catalogFor(true)).includes('"sensitive":true')); // clients never get sensitive attributes
  assert.ok(!Object.keys(ATTR).some((k) => /ethnicity|religion/.test(k))); // protected characteristics are never filters
  assert.throws(() => validateQuery({ sources: ['t2o'], groups: [[{ a: 'nope', v: [] }]] }), /unknown attribute/);
  assert.throws(() => validateQuery({ sources: ['t2o'], groups: [[{ a: 'c.gender', v: ['Alien'] }]] }), /invalid value/);
  assert.throws(() => validateQuery({ sources: ['t2o'], groups: [[{ a: 'c.state', v: ['XX-NOPE'] }]] }), /invalid value/);
  assert.throws(() => validateQuery({ sources: ['t2o'], groups: [[{ a: 'mhop.alcohol', v: ['Occasionally'] }]] }, { client: true }), /agency-only/);
  assert.throws(() => validateQuery({ sources: ['mhop'], groups: [] }, { client: true }), /agency-only/);
  const q = validateQuery({ sources: ['t2o', 'mfr'], groups: [[{ a: 'c.age', lo: 25, hi: 40 }, { a: 'c.state', v: ['IN-DL'] }], [{ a: 't2o.industry', v: ['Service'] }]], exclude: [{ a: 't2o.jobseeker', v: ['Yes'] }] });
  const f = compileQuery('w1', q);
  assert.deepEqual(f.source, { $in: ['t2o', 'mfr'] });
  assert.equal(f['consent.offers'], true);
  assert.equal(f.$and[0].$or.length, 2);
  assert.deepEqual(f.$and[0].$or[1].$and[0], { source: { $in: ['t2o', 'mfr'] } }); // a panel question only applies to panels that ask it (T2O bank is shared with MFR)
  assert.ok(f.$and[1].$nor);
  const m = (attrs, o = {}) => ({ source: 't2o', consent: { offers: true }, attrs: normaliseAttrs(attrs), ...o });
  assert.equal(memberMatches(m({ 'c.age': 30, 'c.state': 'IN-DL' }), q), true);
  assert.equal(memberMatches(m({ 'c.age': 30, 'c.state': 'IN-DL', 't2o.jobseeker': 'Yes' }), q), false); // excluded
  assert.equal(memberMatches(m({ 'c.age': 50, 't2o.industry': 'Service' }), q), true); // OR group
  assert.equal(memberMatches(m({ 'c.age': 50, 't2o.industry': 'Service' }, { source: 'mhoh' }), q), false); // T2O question, HCP member
  assert.equal(memberMatches(m({ 'c.age': 30, 'c.state': 'IN-DL' }, { consent: { offers: false } }), q), false); // no consent
  const hq = validateQuery({ sources: ['mhop'], groups: [[{ a: 'mhop.alcohol', v: ['Occasionally'] }]] });
  assert.equal(hq.sensitive, true);
  assert.equal(memberMatches({ source: 'mhop', consent: { offers: true }, attrs: normaliseAttrs({ 'mhop.alcohol': 'Occasionally' }) }, hq), false); // needs explicit health consent
  assert.equal(publicCount({ total: 80, web: 50, email: 60, wa: 30 }, q).total, null);
  assert.equal(publicCount({ total: 480, web: 1, email: 1, wa: 1 }, hq).below, 500);
  assert.equal(publicCount({ total: 12345, web: 9000, email: 11000, wa: 7000 }, q).total, 12300);
});

test('security: ad tokens, member references and partner traffic rules', () => {
  const t = signToken('k', { c: 'x' });
  assert.equal(verifyToken('k', t).c, 'x');
  assert.equal(verifyToken('k', t.slice(0, -2) + 'AA'), null);
  assert.equal(verifyToken('other', t), null);
  const mr = signMemberRef('site-secret', 'member-123');
  assert.equal(verifyMemberRef('site-secret', mr), 'member-123');
  assert.equal(verifyMemberRef('wrong', mr), null);
  assert.equal(clickVerdict({ traffic: 'bot' }).valid, false);
  assert.equal(clickVerdict({ traffic: 'human', clicksToday: 3 }).reason, 'repeat_clicks');
  assert.equal(shouldAutoPause({ clicks: 100, invalid: 45 }), true);
  assert.equal(shouldAutoPause({ clicks: 20, invalid: 19 }), false);
});

// ── HTTP flow ───────────────────────────────────────────────────────────────
let server, base, store, tokens = {};
const ISS = 'https://sampguard.test', AUD = 'sampbuzz';
const USERS = {
  mgr: { id: 'u1', memberships: [{ workspaceId: 'w1', level: 'super_workspace', organizationIds: [], permissions: {} }] },
  exec: { id: 'u2', memberships: [{ workspaceId: 'w1', level: 'executive', organizationIds: [], permissions: {} }] },
  client: { id: 'u3', memberships: [], advertisers: [] },
  viewer: { id: 'u4', memberships: [], advertisers: [] },
};
const HUMAN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbads-'));

before(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 't', alg: 'RS256' };
  const verifyToken2 = createTokenVerifier({ issuer: ISS, audience: AUD, keySet: createLocalJWKSet({ keys: [jwk] }) });
  for (const sub of Object.keys(USERS)) tokens[sub] = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 't' }).setSubject(sub).setIssuer(ISS).setAudience(AUD).setExpirationTime('5m').sign(privateKey);
  store = createMemoryAdsStore({ websites: [{ _id: 'S1', workspaceId: 'w1', organizationId: 'ORG', url: 'https://turn2opinion.com', trackingKey: 'trk_t2o_0001' }] });
  const config = { trackingSecret: 's'.repeat(32), publicBaseUrl: 'https://buzz.test', appBaseUrl: 'https://buzz.test' };
  const ads = adsRouters({ config, store, storageDir: tmp });
  const app = createApp({ config, repo: createMemoryRepo(), verifyToken: verifyToken2, resolveUser: async (c) => USERS[c.sub], extra: { public: [ads.pub], authed: [ads.portal], workspace: [ads.admin, designsRouter({ store })] } });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const call = (p, { as, body, method, headers = {} } = {}) => fetch(base + p, { method: method || (body ? 'POST' : 'GET'), redirect: 'manual', headers: { 'content-type': 'application/json', 'x-workspace-id': 'w1', 'user-agent': HUMAN, ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
const J = async (r) => ({ status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) });
const serve = (q = '', origin = 'https://turn2opinion.com', ua = HUMAN) => fetch(`${base}/api/v1/ads/serve?k=trk_t2o_0001&p=/&z=hbanner,inline1&d=desktop${q}`, { headers: { origin, 'user-agent': ua } });
const beacon = (t, e) => fetch(`${base}/api/v1/ads/e`, { method: 'POST', headers: { 'content-type': 'text/plain', origin: 'https://turn2opinion.com', 'user-agent': HUMAN }, body: JSON.stringify({ t, e }) });
const ids = {};

test('http: permissions — executives without manageAds cannot use the ads admin', async () => {
  assert.equal((await call('/api/v1/ads/advertisers', { as: 'exec' })).status, 403);
  assert.equal((await call('/api/v1/ads/advertisers', { as: 'mgr' })).status, 200);
});

test('http: agency setup → site serves ads with skip rules → events charge the wallet', async () => {
  const en = await J(await call('/api/v1/ads/websites/S1/enable', { as: 'mgr', body: {} }));
  assert.match(en.body.embed, /sb-ads\.js" data-key="trk_t2o_0001"/);
  assert.ok(en.body.memberSecret);
  const adv = await J(await call('/api/v1/ads/advertisers', { as: 'mgr', body: { name: 'Nova Pharma', category: 'healthcare', billingEmail: 'ads@nova.example' } }));
  ids.adv = adv.body._id;
  assert.equal((await call(`/api/v1/ads/advertisers/${ids.adv}/funds`, { as: 'mgr', body: { amount: 1000, reference: 'NEFT-1' } })).status, 200);
  const cr = await J(await call('/api/v1/ads/creatives', { as: 'mgr', body: { advertiserId: ids.adv, name: 'Banner', type: 'banner', assetUrl: 'https://cdn.test/b.png', width: 728, height: 90, clickUrl: 'https://nova.example/study', headline: 'Join a paid study' } }));
  assert.equal(cr.body.status, 'pending');
  assert.equal((await call(`/api/v1/ads/creatives/${cr.body._id}/review`, { as: 'mgr', body: { decision: 'rejected' } })).status, 400); // reason required
  assert.equal((await J(await call(`/api/v1/ads/creatives/${cr.body._id}/review`, { as: 'mgr', body: { decision: 'approved' } }))).body.status, 'approved');
  const house = await J(await call('/api/v1/ads/advertisers', { as: 'mgr', body: { name: 'Turn2Opinion (house)', house: true } }));
  const vid = await J(await call('/api/v1/ads/creatives', { as: 'mgr', body: { advertiserId: house.body._id, name: 'Survey week video', type: 'video', assetUrl: 'https://cdn.test/v.mp4', durationSec: 15 } }));
  await call(`/api/v1/ads/creatives/${vid.body._id}/review`, { as: 'mgr', body: { decision: 'approved' } });
  const camp = await J(await call('/api/v1/ads/campaigns', { as: 'mgr', body: { advertiserId: ids.adv, name: 'Caregiver study', model: 'CPM', rate: 200, budget: 500, creativeIds: [cr.body._id], targeting: { zones: ['hbanner'], freqCapPerDay: 2 } } }));
  ids.camp = camp.body._id;
  assert.equal((await call(`/api/v1/ads/campaigns/${ids.camp}/status`, { as: 'mgr', body: { to: 'live' } })).status, 409); // draft → live not allowed
  await call(`/api/v1/ads/campaigns/${ids.camp}/status`, { as: 'mgr', body: { to: 'pending_review' } });
  assert.equal((await J(await call(`/api/v1/ads/campaigns/${ids.camp}/status`, { as: 'mgr', body: { to: 'live' } }))).body.status, 'live');
  const bad1 = await call('/api/v1/ads/placements', { as: 'mgr', method: 'PUT', body: { websiteId: 'S1', page: '/', zones: { sideL: { formats: ['video'] } } } });
  assert.equal(bad1.status, 400); // video not allowed in the left sidebar
  const pl = await call('/api/v1/ads/placements', { as: 'mgr', method: 'PUT', body: { websiteId: 'S1', page: '/', maxAds: 2, zones: { hbanner: {}, popup: { skip: { mode: 'after', sec: 5 }, delaySec: 3, fallbackCreativeIds: [vid.body._id] } } } });
  assert.equal(pl.status, 201);

  assert.equal((await serve('', 'https://evil.example')).status, 403); // other sites cannot pull your ads
  assert.deepEqual((await (await serve('', 'https://turn2opinion.com', 'curl/8.0')).json()).ads, []); // bots get nothing
  const r = await serve();
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://turn2opinion.com');
  const { ads, max } = await r.json();
  assert.equal(max, 2);
  const banner = ads.find((a) => a.zone === 'hbanner'), pop = ads.find((a) => a.zone === 'popup');
  assert.equal(banner.type, 'banner');
  assert.match(banner.click, /\/api\/v1\/ads\/c\?t=/);
  assert.deepEqual(pop.skip, { mode: 'after', sec: 5 }); // house video with the zone's skip rule
  assert.equal(pop.delay, 3);

  assert.equal((await beacon('forged.token', 'imp')).status, 400);
  assert.equal((await beacon(banner.token, 'imp')).status, 204);
  assert.equal((await beacon(banner.token, 'imp')).status, 204); // duplicate — not counted again
  const a1 = store.db.advertisers.find((a) => a._id === ids.adv);
  assert.equal(a1.walletMicros, toMicros(1000) - 200_000); // exactly one CPM impression charged
  const c1 = store.db.campaigns.find((c) => c._id === ids.camp);
  assert.equal(c1.delivered.impressions, 1);
  // Click: redirect to the advertiser, CPM campaign is not charged for clicks
  const click = await fetch(banner.click.replace('https://buzz.test', base), { redirect: 'manual', headers: { 'user-agent': HUMAN } });
  assert.equal(click.status, 302);
  assert.equal(click.headers.get('location'), 'https://nova.example/study');
  assert.equal(store.db.campaigns.find((c) => c._id === ids.camp).delivered.clicks, 1);
  assert.equal(store.db.advertisers.find((a) => a._id === ids.adv).walletMicros, toMicros(1000) - 200_000);
  // Frequency cap 2/day: after a second counted impression the campaign stops serving to this visitor
  const second = (await (await serve()).json()).ads.find((a) => a.zone === 'hbanner');
  await beacon(second.token, 'imp');
  assert.equal((await (await serve()).json()).ads.find((a) => a.zone === 'hbanner'), undefined);
  const rep = await J(await call(`/api/v1/ads/reports?advertiserId=${ids.adv}`, { as: 'mgr' }));
  assert.equal(rep.body.totals.impressions, 2);
  assert.equal(rep.body.totals.clicks, 1);
  assert.equal(rep.body.totals.spendRupees, 0.4);
});

test('http: empty wallet pauses the campaign; a top-up resumes it', async () => {
  const a = store.db.advertisers.find((x) => x._id === ids.adv);
  a.walletMicros = 100_000; // less than one impression
  const camp = store.db.campaigns.find((c) => c._id === ids.camp);
  camp.targeting.freqCapPerDay = 50;
  const ad = (await (await serve()).json()).ads.find((x) => x.zone === 'hbanner');
  await beacon(ad.token, 'imp');
  assert.equal(store.db.campaigns.find((c) => c._id === ids.camp).status, 'paused');
  assert.equal(store.db.campaigns.find((c) => c._id === ids.camp).pauseReason, 'wallet_empty');
  await call(`/api/v1/ads/advertisers/${ids.adv}/funds`, { as: 'mgr', body: { amount: 500 } });
  assert.equal(store.db.campaigns.find((c) => c._id === ids.camp).status, 'live');
});

test('http: audiences — member import, agency counts, client counts only', async () => {
  const members = Array.from({ length: 300 }, (_, i) => ({ source: i % 2 ? 't2o' : 'mfr', memberRef: `mem-${i}`, attrs: { 'c.age': 20 + (i % 40), 'c.state': i % 3 ? 'IN-DL' : 'IN-KA', 't2o.industry': i % 4 ? 'Service' : 'Manufacturing', 'c.city': 'Delhi' }, consent: { offers: i % 10 !== 0, email: true, whatsapp: i % 2 === 0 }, reach: { web: true, email: true, wa: i % 2 === 0 } }));
  const imp = await J(await call('/api/v1/ads/audiences/members/import', { as: 'mgr', body: { members } }));
  assert.equal(imp.body.imported, 300, JSON.stringify(imp).slice(0, 300));
  assert.equal((await call('/api/v1/ads/audiences/members/import', { as: 'mgr', body: { members: [{ ...members[0], attrs: { 'c.shoe': '9' } }] } })).status, 400);
  const q = { sources: ['t2o', 'mfr'], groups: [[{ a: 'c.state', v: ['IN-DL'] }]], exclude: [] };
  const agency = await J(await call('/api/v1/ads/audiences/count', { as: 'mgr', body: { query: q } }));
  assert.ok(agency.body.total > 0);
  const saved = await J(await call('/api/v1/ads/audiences', { as: 'mgr', body: { name: 'Delhi members', query: q } }));
  ids.aud = saved.body._id;
  // client portal access
  USERS.client.advertisers = [{ workspaceId: 'w1', advertiserId: ids.adv, role: 'owner' }];
  USERS.viewer.advertisers = [{ workspaceId: 'w1', advertiserId: ids.adv, role: 'viewer' }];
  const small = await J(await call(`/api/v1/portal/${ids.adv}/audiences/count`, { as: 'client', body: { query: { sources: ['t2o'], groups: [[{ a: 'c.state', v: ['IN-KA'] }, { a: 't2o.industry', v: ['Manufacturing'] }]] } } }));
  assert.equal(small.body.total, null); // below the minimum → hidden
  const ok = await J(await call(`/api/v1/portal/${ids.adv}/audiences/count`, { as: 'client', body: { query: { sources: ['t2o', 'mfr'], groups: [] } } }));
  assert.ok(ok.body.total >= 100);
  assert.deepEqual(Object.keys(ok.body).sort(), ['below', 'email', 'total', 'wa', 'web']); // counts only
  assert.equal((await call(`/api/v1/portal/${ids.adv}/audiences/count`, { as: 'client', body: { query: { sources: ['mhop'], groups: [] } } })).status, 400);
  const cat = await J(await call('/api/v1/portal/catalog', { as: 'client' }));
  assert.ok(!JSON.stringify(cat.body).includes('mhop.alcohol')); // health attributes hidden from clients
  assert.deepEqual(await (await call('/api/v1/portal/options/c.state?q=delhi&parent=IN', { as: 'client' })).json(), [['Delhi', 'IN-DL']]);
});

test('http: client portal — isolation, self-serve paid and free ads, approvals', async () => {
  assert.equal((await call('/api/v1/portal/someone-else/summary', { as: 'client' })).status, 404);
  assert.equal((await call('/api/v1/portal/me', { as: 'mgr' })).status, 403); // agency users without an advertiser link
  const sum = await J(await call(`/api/v1/portal/${ids.adv}/summary`, { as: 'client' }));
  assert.equal(sum.body.advertiser.name, 'Nova Pharma');
  assert.ok(!('targeting' in sum.body.campaigns[0])); // clients see results, not our internal targeting
  const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
  assert.equal((await call(`/api/v1/portal/${ids.adv}/creatives`, { as: 'viewer', body: { name: 'x', type: 'image', dataUrl: png } })).status, 403);
  const up = await J(await call(`/api/v1/portal/${ids.adv}/creatives`, { as: 'client', body: { name: 'Republic Day', type: 'image', dataUrl: png, clickUrl: 'https://nova.example' } }));
  assert.equal(up.status, 201);
  assert.match(up.body.assetUrl, /^\/m\/[a-f0-9]{64}\.png$/);
  assert.equal(up.body.status, 'pending');
  assert.equal((await call(`/api/v1/portal/${ids.adv}/creatives`, { as: 'client', body: { name: 'x', type: 'image', dataUrl: 'data:text/html;base64,PGgxPg==' } })).status, 400);
  const tooMuch = await call(`/api/v1/portal/${ids.adv}/campaigns`, { as: 'client', body: { name: 'Big', type: 'paid', channels: ['site'], creativeIds: [up.body._id], budget: 999999 } });
  assert.equal(tooMuch.status, 402); // add money first
  assert.equal((await call(`/api/v1/portal/${ids.adv}/campaigns`, { as: 'client', body: { name: 'Pop', type: 'paid', channels: ['site'], zones: ['popup'], creativeIds: [up.body._id], budget: 100 } })).status, 403); // popup is agency-only
  const paid = await J(await call(`/api/v1/portal/${ids.adv}/campaigns`, { as: 'client', body: { name: 'Republic Day', type: 'paid', channels: ['site', 'wa'], creativeIds: [up.body._id], budget: 200, days: 10 } }));
  assert.equal(paid.status, 201);
  assert.equal(paid.body.status, 'pending_review');
  assert.equal(paid.body.rate, 225); // base ₹180 + 25% margin
  assert.ok(paid.body.note);
  const queue = await J(await call('/api/v1/ads/selfserve/queue', { as: 'mgr' }));
  assert.equal(queue.body.campaigns.length, 1);
  assert.equal(queue.body.creatives.length, 1);
  const free = await J(await call(`/api/v1/portal/${ids.adv}/campaigns`, { as: 'client', body: { name: 'Trial', type: 'free', channels: ['trial'], creativeIds: [up.body._id] } }));
  assert.equal(free.body.model, 'House');
  assert.equal(free.body.goalImpressions, 10000);
  assert.equal((await call(`/api/v1/portal/${ids.adv}/campaigns`, { as: 'client', body: { name: 'Trial 2', type: 'free', channels: ['trial'], creativeIds: [up.body._id] } })).status, 409); // one free trial
  await call('/api/v1/ads/selfserve/settings', { as: 'mgr', method: 'PUT', body: { approvalMode: 'auto' } });
  const auto = await J(await call(`/api/v1/portal/${ids.adv}/creatives`, { as: 'client', body: { name: 'Auto', type: 'image', assetUrl: 'https://cdn.test/a.png' } }));
  assert.equal(auto.body.status, 'approved');
  const sv = await J(await call(`/api/v1/portal/${ids.adv}/audiences`, { as: 'client', body: { name: 'My Delhi', query: { sources: ['t2o', 'mfr'], groups: [[{ a: 'c.state', v: ['IN-DL'] }]] } } }));
  assert.equal(sv.status, 201);
  const withAud = await J(await call(`/api/v1/portal/${ids.adv}/campaigns`, { as: 'client', body: { name: 'Members', type: 'paid', channels: ['member'], creativeIds: [auto.body._id], audienceId: sv.body._id, budget: 50 } }));
  assert.equal(withAud.body.status, 'live'); // auto mode + approved creative
  assert.equal((await call(`/api/v1/portal/${ids.adv}/campaigns`, { as: 'client', body: { name: 'X', type: 'paid', channels: ['member'], creativeIds: [auto.body._id], audienceId: ids.aud, budget: 50 } })).status, 404); // agency audience is not theirs
  const proof = await J(await call(`/api/v1/portal/${ids.adv}/proof`, { as: 'client' }));
  assert.equal(proof.body[0].website, 'https://turn2opinion.com');
  assert.equal(proof.body[0].path, '/');
});

test('http: member audience campaigns serve only to signed-in members who match', async () => {
  const site = store.db.websites.find((s) => s._id === 'S1');
  const c = store.db.campaigns.find((x) => x.name === 'Members');
  store.db.campaigns.filter((x) => x._id !== c._id).forEach((x) => { x.status = 'paused'; });
  c.targeting.zones = ['inline1'];
  await call('/api/v1/ads/placements', { as: 'mgr', method: 'PUT', body: { websiteId: 'S1', page: '/', maxAds: 3, zones: { inline1: {} } } });
  const has = async (m) => (await (await serve(m ? `&m=${encodeURIComponent(m)}` : '')).json()).ads.some((a) => a.zone === 'inline1');
  assert.equal(await has(null), false);
  assert.equal(await has(signMemberRef(site.adsSecret, 'mem-1')), true); // mem-1: t2o, Delhi, consented
  assert.equal(await has(signMemberRef(site.adsSecret, 'mem-3')), false); // mem-3: Karnataka
  assert.equal(await has(signMemberRef('forged', 'mem-1')), false);
});

test('http: partners — tracking links, repeat-click filter, conversions and postback rules', async () => {
  const p = await J(await call('/api/v1/ads/partners', { as: 'mgr', body: { name: 'CashbackHub', type: 'affiliate', payout: { model: 'CPA', rate: 45 }, postbackUrl: 'https://partner.example/pb?cid={click_id}&p={payout}' } }));
  assert.equal((await call('/api/v1/ads/partners', { as: 'mgr', body: { name: 'X', type: 'publisher', payout: { model: 'rev_share', rate: 60 } } })).status, 400);
  await call(`/api/v1/ads/partners/${p.body._id}/status`, { as: 'mgr', body: { to: 'active' } });
  const l = await J(await call(`/api/v1/ads/partners/${p.body._id}/links`, { as: 'mgr', body: { destination: 'https://turn2opinion.com/join', sub: 'newsletter' } }));
  const go = (ua = HUMAN) => fetch(`${l.body.url.replace('https://buzz.test', base)}?pcid=P1`, { redirect: 'manual', headers: { 'user-agent': ua } });
  const first = await go();
  const loc = new URL(first.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, 'https://turn2opinion.com/join');
  const cid = loc.searchParams.get('sb_click');
  assert.ok(cid);
  await go(); await go();
  const fourth = new URL((await go()).headers.get('location'));
  assert.equal(fourth.searchParams.get('sb_click'), null); // 4th click today from the same visitor is invalid
  const part = store.db.partners.find((x) => x._id === p.body._id);
  assert.equal(part.stats.clicks, 4); assert.equal(part.stats.invalid, 1);
  store.db.clicks.find((x) => x.clickId === cid).createdAt = new Date(Date.now() - 60_000);
  const conv = await fetch(`${base}/api/v1/ads/conv?cid=${cid}&k=trk_t2o_0001`);
  assert.equal(conv.headers.get('content-type'), 'image/gif');
  assert.equal(store.db.partners.find((x) => x._id === p.body._id).stats.conversions, 1);
  assert.equal(store.db.partners.find((x) => x._id === p.body._id).stats.earnedMicros, toMicros(45));
  await fetch(`${base}/api/v1/ads/conv?cid=${cid}&k=trk_t2o_0001`); // second conversion for the same click is ignored
  assert.equal(store.db.partners.find((x) => x._id === p.body._id).stats.conversions, 1);
});

test('http: monthly invoice with GST from delivered spend', async () => {
  const period = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
  const inv = await J(await call('/api/v1/ads/invoices/generate', { as: 'mgr', body: { advertiserId: ids.adv, period } }));
  assert.equal(inv.status, 201);
  assert.match(inv.body.number, /^INV-\d{4}-0001$/);
  assert.equal(inv.body.gstMicros, Math.round(inv.body.subtotalMicros * 0.18));
  assert.equal((await call('/api/v1/ads/invoices/generate', { as: 'mgr', body: { advertiserId: ids.adv, period } })).status, 409);
  assert.equal((await J(await call(`/api/v1/portal/${ids.adv}/invoices`, { as: 'client' }))).body.length, 1);
});

test('http: site script is served', async () => {
  const r = await fetch(`${base}/api/v1/ads/sb-ads.js`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cross-origin-resource-policy'), 'cross-origin'); // other sites can load it
  assert.match(await r.text(), /data-sampbuzz-zone/);
});

test('http: design editor — save, versions, comments, approval flow, AI switch and design-to-creative', async () => {
  const doc = { name: 'Survey week', sz: 'ig-sq', W: 1080, H: 1080, pal: 'b-t2o', font: 'jak', pg: 0, dur: 4, pages: [{ tpl: 'survey', C: { headline: 'Earn ₹50' }, ov: {}, custom: [], bw: 1080, bh: 1080 }] };
  assert.equal((await call('/api/v1/designs', { as: 'exec', body: { name: 'x', W: 100, H: 100, doc } })).status, 403); // executives need a design/publish permission
  const d = await J(await call('/api/v1/designs', { as: 'mgr', body: { name: doc.name, sz: doc.sz, W: 1080, H: 1080, doc } }));
  assert.equal(d.status, 201);
  assert.equal((await call('/api/v1/designs', { as: 'mgr', body: { name: 'x', W: 5, H: 100, doc } })).status, 400);
  for (const h of ['Earn ₹75', 'Earn ₹100']) await call(`/api/v1/designs/${d.body._id}`, { as: 'mgr', method: 'PUT', body: { doc: { ...doc, pages: [{ ...doc.pages[0], C: { headline: h } }] } } });
  const full = await J(await call(`/api/v1/designs/${d.body._id}`, { as: 'mgr' }));
  assert.equal(full.body.version, 3);
  assert.equal(full.body.versions.length, 2);
  assert.equal(full.body.doc.pages[0].C.headline, 'Earn ₹100');
  const restored = await J(await call(`/api/v1/designs/${d.body._id}/restore/1`, { as: 'mgr', body: {} }));
  assert.equal(restored.body.doc.pages[0].C.headline, 'Earn ₹50');
  assert.equal((await J(await call(`/api/v1/designs/${d.body._id}/comments`, { as: 'mgr', body: { text: 'Make the button yellow' } }))).body.length, 1);
  assert.equal((await call(`/api/v1/designs/${d.body._id}/status`, { as: 'mgr', body: { to: 'approved' } })).status, 409); // draft → approved skips review
  await call(`/api/v1/designs/${d.body._id}/status`, { as: 'mgr', body: { to: 'in_review' } });
  assert.equal((await J(await call(`/api/v1/designs/${d.body._id}/status`, { as: 'mgr', body: { to: 'approved' } }))).body.status, 'approved');
  assert.equal((await J(await call('/api/v1/designs', { as: 'mgr' }))).body.length, 1);
  // AI tools are off by default; only a super-workspace admin can switch them on
  assert.equal((await J(await call('/api/v1/designs/settings', { as: 'mgr' }))).body.aiEnabled, false);
  assert.equal((await call('/api/v1/designs/settings', { as: 'exec', method: 'PUT', body: { aiEnabled: true } })).status, 403);
  assert.equal((await J(await call('/api/v1/designs/settings', { as: 'mgr', method: 'PUT', body: { aiEnabled: true } }))).body.aiEnabled, true);
  // A design exported as PNG becomes an ad creative waiting for review
  const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
  const cr = await J(await call('/api/v1/ads/creatives', { as: 'mgr', body: { advertiserId: ids.adv, name: 'Survey week', type: 'image', dataUrl: png, source: 'design_editor' } }));
  assert.equal(cr.status, 201);
  assert.match(cr.body.assetUrl, /^\/m\/[a-f0-9]{64}\.png$/);
  assert.equal(cr.body.status, 'pending');
  assert.equal(cr.body.source, 'design_editor');
});

test('audience: MFR adults share the Turn2Opinion question bank, so T2O filters reach MFR members', () => {
  const q = validateQuery({ sources: ['mfr'], groups: [[{ a: 't2o.industry', v: ['Service'] }]] });
  const m = (source) => ({ source, consent: { offers: true }, attrs: normaliseAttrs({ 't2o.industry': 'Service' }) });
  assert.equal(memberMatches(m('mfr'), q), true);
  assert.deepEqual(ATTR['t2o.industry'].panels, ['t2o', 'mfr']);
  assert.ok(catalogFor(false).some((g) => g.category.startsWith('Turn2Opinion & MyFrequentRewards')));
});

test('http: clients never see panel brand names in the audience catalog', async () => {
  const r = await call('/api/v1/portal/catalog', { as: 'client' });
  const text = await r.text();
  assert.equal(r.status, 200);
  for (const brand of ['Turn2Opinion', 'MyFrequentRewards', 'MyHealthOpinions', 'MHO', 'SampConnect', 'MADP']) assert.ok(!text.includes(brand), `${brand} leaked`);
  const body = JSON.parse(text);
  assert.equal(body.sources.t2o, 'Consumer & Professional Audience');
  assert.ok(body.catalog.some((g) => g.category === 'Basics'));
});

test('http: vendor sites are masked in the client proof unless the vendor allows it', async () => {
  const p = await store.col('partners').create({ workspaceId: 'w1', name: 'NewsNet', type: 'publisher', payout: { model: 'rev_share', rate: 0.5 }, status: 'active' });
  const site = await store.col('websites').create({ workspaceId: 'w1', organizationId: 'ORG', name: 'newsnet.example', url: 'https://newsnet.example', partnerId: p._id, category: 'News' });
  await store.col('daily').create({ workspaceId: 'w1', day: '2027-01-09', advertiserId: ids.adv, campaignId: 'kx', websiteId: site._id, zone: 'hbanner', impressions: 500, clicks: 4, lastPath: '/politics/secret-page', lastAt: new Date() });
  const rows = (await J(await call(`/api/v1/portal/${ids.adv}/proof`, { as: 'client' }))).body;
  const r = rows.find((x) => x.day === '2027-01-09');
  assert.match(r.website, /^Partner site P-[A-Z0-9]{4} · News$/);
  assert.equal(r.path, null);
  assert.ok(!JSON.stringify(rows).includes('newsnet'));
  await call(`/api/v1/ads/partners/${p._id}`, { as: 'mgr', method: 'PATCH', body: { showToClients: true } });
  const r2 = (await J(await call(`/api/v1/portal/${ids.adv}/proof`, { as: 'client' }))).body.find((x) => x.day === '2027-01-09');
  assert.equal(r2.website, 'newsnet.example');
});

test('http: design editor renders a multi-page PDF and converts recorded WebM video to MP4', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  const pdf = await call('/api/v1/designs/pdf', { as: 'mgr', body: { name: 'A4 flyer', W: 794, H: 1123, pages: [png, png] } });
  assert.equal(pdf.status, 200);
  const buf = Buffer.from(await pdf.arrayBuffer());
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
  assert.equal((buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 2);
  assert.equal((await call('/api/v1/designs/mp4', { as: 'mgr', method: 'POST', headers: { 'content-type': 'video/webm' }, body: undefined })).status, 400);
  const { execFileSync } = await import('node:child_process');
  let webm; try { execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=30', '-t', '1', '-c:v', 'libvpx', '-b:v', '200k', path.join(tmp, 't.webm')]); webm = fs.readFileSync(path.join(tmp, 't.webm')); } catch { return; } // no ffmpeg here
  const r = await fetch(`${base}/api/v1/designs/mp4`, { method: 'POST', headers: { 'content-type': 'video/webm', 'x-workspace-id': 'w1', authorization: `Bearer ${tokens.mgr}` }, body: webm });
  assert.equal(r.status, 200);
  const mp4 = Buffer.from(await r.arrayBuffer());
  assert.equal(mp4.subarray(4, 8).toString(), 'ftyp');
});
