// Meta Ads through the official Marketing API (fake Graph responses).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createMemoryAdsStore } from '../src/ads/store.js';
import { runPaidSocial, metaTargeting } from '../src/ads/paidsocial.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbps-'));
fs.mkdirSync(path.join(tmp, 'media'));
const sha = 'a'.repeat(64);
fs.writeFileSync(path.join(tmp, 'media', `${sha}.png`), Buffer.from('89504e47', 'hex'));
const env = { META_ADS_TOKEN: 'tok', META_ADS_ACCOUNT_ID: '111', META_ADS_PAGE_ID: '222' };
let spend = '0'; const calls = [];
const fakeFetch = async (url, opts = {}) => {
  const u = new URL(String(url)); const form = opts.body ? Object.fromEntries(new URLSearchParams(String(opts.body))) : {};
  calls.push({ path: u.pathname, form });
  const j = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  if (u.pathname.endsWith('/act_111/campaigns')) return j({ id: 'C1' });
  if (u.pathname.endsWith('/act_111/adsets')) return j({ id: 'AS1' });
  if (u.pathname.endsWith('/act_111/adimages')) return j({ images: { x: { hash: 'H1' } } });
  if (u.pathname.endsWith('/act_111/adcreatives')) return j({ id: 'CR1' });
  if (u.pathname.endsWith('/act_111/ads')) return j({ id: 'AD1' });
  if (u.pathname.endsWith('/C1/insights')) return j({ data: [{ date_start: '2027-01-05', impressions: '10000', clicks: '150', spend }] });
  if (/\/(AD1|AS1|C1)$/.test(u.pathname)) return j({ success: true });
  return new Response(JSON.stringify({ error: { message: 'unexpected ' + u.pathname } }), { status: 400 });
};
const mk = () => createMemoryAdsStore({
  advertisers: [{ _id: 'a1', workspaceId: 'w1', name: 'Nova', walletMicros: 5000e6, status: 'active' }],
  creatives: [{ _id: 'cr1', workspaceId: 'w1', advertiserId: 'a1', name: 'Ad', type: 'image', assetUrl: `/m/${sha}.png`, clickUrl: 'https://nova.test', headline: 'Save 20%', status: 'approved' }],
  campaigns: [{ _id: 'k1', workspaceId: 'w1', advertiserId: 'a1', name: 'Meta push', status: 'live', channels: ['paid_social'], creativeIds: ['cr1'], budgetMicros: 3000e6, spentMicros: 0, delivered: { impressions: 0, clicks: 0, completes: 0 }, paidSocial: { platform: 'meta', dailyBudget: 1000, countries: ['IN'], ageMin: 25, ageMax: 45, genders: 'female', marginPct: 20 } }],
});

test('meta ads: nothing happens until spend is approved', async () => {
  const store = mk();
  const r = await runPaidSocial({ store, env, paidGet: async () => ({}), fetchImpl: fakeFetch, storageDir: tmp });
  assert.equal(r.created, 0); assert.match(r.errors[0], /not set up or spend is not approved/);
});

test('meta ads: created paused, then launched; insights charge spend + margin once; pausing mirrors to Meta', async () => {
  const store = mk(); calls.length = 0;
  const deps = { store, env, paidGet: async () => ({ meta_ads: true }), fetchImpl: fakeFetch, storageDir: tmp, now: new Date('2027-01-05T10:00:00Z') };
  const r = await runPaidSocial(deps);
  assert.deepEqual([r.created, r.launched], [1, 1]);
  const camp = calls.find((c) => c.path.endsWith('/campaigns'));
  assert.equal(camp.form.status, 'PAUSED');
  const adset = calls.find((c) => c.path.endsWith('/adsets'));
  assert.equal(adset.form.daily_budget, '100000'); // ₹1,000 in paise
  assert.deepEqual(JSON.parse(adset.form.targeting), { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45, publisher_platforms: ['facebook', 'instagram'], genders: [2] });
  assert.ok(calls.some((c) => c.path.endsWith('/AD1') && c.form.status === 'ACTIVE'));
  // Insights: ₹500 spend → ₹600 charged (20% margin); a second sync with the same spend charges nothing
  spend = '500.00';
  await runPaidSocial(deps);
  assert.equal((await store.col('advertisers').findOne({ _id: 'a1' })).walletMicros, 4400e6);
  await runPaidSocial(deps);
  assert.equal((await store.col('advertisers').findOne({ _id: 'a1' })).walletMicros, 4400e6);
  spend = '750.00';
  await runPaidSocial(deps);
  assert.equal((await store.col('advertisers').findOne({ _id: 'a1' })).walletMicros, 4100e6);
  const d = await store.col('daily').findOne({ campaignId: 'k1', zone: 'paid_meta' });
  assert.deepEqual([d.impressions, d.clicks, d.spendMicros], [10000, 150, 900e6]);
  // Paused in SampBuzz → paused on Meta
  await store.col('campaigns').update({ _id: 'k1' }, { status: 'paused' });
  calls.length = 0;
  assert.equal((await runPaidSocial(deps)).paused, 1);
  assert.ok(calls.some((c) => c.path.endsWith('/C1') && c.form.status === 'PAUSED'));
});

test('meta targeting: cities override countries; ages are clamped to Meta limits', () => {
  assert.deepEqual(metaTargeting({ cities: ['123'], ageMin: 10, ageMax: 90 }).geo_locations, { cities: [{ key: '123' }] });
  assert.deepEqual([metaTargeting({ ageMin: 10, ageMax: 90 }).age_min, metaTargeting({ ageMin: 10, ageMax: 90 }).age_max], [18, 65]);
});

test('linkedin ads: group, paused campaign, image, dark post with landing page, creative; daily analytics', async () => {
  const seen = [];
  const f = async (url, opts = {}) => {
    const u = String(url); const body = opts.body && typeof opts.body === 'string' ? JSON.parse(opts.body) : null; seen.push({ u, body, h: opts.headers });
    const r = (b, id) => new Response(JSON.stringify(b), { status: 201, headers: { 'content-type': 'application/json', ...(id ? { 'x-restli-id': id } : {}) } });
    if (u.endsWith('/adCampaignGroups')) return r({}, '900');
    if (u.endsWith('/adCampaigns')) return r({}, '901');
    if (u.includes('images?action=initializeUpload')) return r({ value: { uploadUrl: 'https://upload.li.test/x', image: 'urn:li:image:I1' } });
    if (u === 'https://upload.li.test/x') return new Response('', { status: 201 });
    if (u.endsWith('/rest/posts')) return r({}, 'urn:li:share:77');
    if (u.endsWith('/creatives')) return r({}, 'urn:li:sponsoredCreative:5');
    if (u.includes('/adCampaigns/901')) return new Response(null, { status: 204 });
    if (u.includes('adAnalytics')) return new Response(JSON.stringify({ elements: [{ dateRange: { start: { year: 2027, month: 1, day: 5 } }, impressions: 2000, clicks: 30, costInLocalCurrency: '400.5' }] }), { status: 200 });
    return new Response('{}', { status: 404 });
  };
  const store = mk();
  await store.col('campaigns').update({ _id: 'k1' }, { paidSocial: { platform: 'linkedin', dailyBudget: 2000, countries: ['IN', 'AE'], marginPct: 0 } });
  const lenv = { LINKEDIN_ADS_TOKEN: 'lt', LINKEDIN_ADS_ACCOUNT_ID: '5555', LINKEDIN_ADS_ORG_ID: '777' };
  const r = await runPaidSocial({ store, env: lenv, paidGet: async () => ({ linkedin_ads: true }), fetchImpl: f, storageDir: tmp });
  assert.deepEqual([r.created, r.launched], [1, 1], r.errors.join());
  const camp = seen.find((x) => x.u.endsWith('/adCampaigns')).body;
  assert.equal(camp.status, 'PAUSED');
  assert.deepEqual(camp.targetingCriteria.include.and[0].or['urn:li:adTargetingFacet:locations'], ['urn:li:geo:102713980', 'urn:li:geo:104305776']);
  const post = seen.find((x) => x.u.endsWith('/rest/posts')).body;
  assert.deepEqual([post.contentLandingPage, post.adContext.dscAdAccount, post.distribution.feedDistribution], ['https://nova.test', 'urn:li:sponsoredAccount:5555', 'NONE']);
  assert.ok(seen.some((x) => x.u.includes('/adCampaigns/901') && x.body.patch.$set.status === 'ACTIVE'));
  await runPaidSocial({ store, env: lenv, paidGet: async () => ({ linkedin_ads: true }), fetchImpl: f, storageDir: tmp });
  assert.equal((await store.col('advertisers').findOne({ _id: 'a1' })).walletMicros, 5000e6 - 400.5e6);
});

test('google ads: search campaign paused with budget, locations, RSA and keywords; cost in micros', async () => {
  const seen = [];
  const f = async (url, opts = {}) => {
    const u = String(url); seen.push({ u, body: opts.body && String(opts.body).startsWith('{') ? JSON.parse(opts.body) : String(opts.body || ''), h: opts.headers });
    const j = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.includes('oauth2.googleapis.com/token')) return j({ access_token: 'gat' });
    const res = (name) => j({ results: [{ resourceName: `customers/1234567890/${name}` }] });
    if (u.endsWith('campaignBudgets:mutate')) return res('campaignBudgets/1');
    if (u.endsWith('campaigns:mutate')) return res('campaigns/2');
    if (u.endsWith('campaignCriteria:mutate')) return res('campaignCriteria/3');
    if (u.endsWith('adGroups:mutate')) return res('adGroups/4');
    if (u.endsWith('adGroupAds:mutate')) return res('adGroupAds/5');
    if (u.endsWith('adGroupCriteria:mutate')) return res('adGroupCriteria/6');
    if (u.endsWith('googleAds:search')) return j({ results: [{ segments: { date: '2027-01-05' }, metrics: { impressions: '800', clicks: '40', costMicros: '250000000' } }] });
    return new Response('{}', { status: 404 });
  };
  const store = mk();
  await store.col('campaigns').update({ _id: 'k1' }, { paidSocial: { platform: 'google', dailyBudget: 1500, countries: ['IN'], keywords: ['paid surveys', 'earn online'], marginPct: 10 } });
  const genv = { GOOGLE_ADS_DEVELOPER_TOKEN: 'dev', GOOGLE_ADS_LOGIN_CUSTOMER_ID: '1111111111', GOOGLE_ADS_CUSTOMER_ID: '1234567890', GOOGLE_ADS_REFRESH_TOKEN: 'rt', GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y' };
  const r = await runPaidSocial({ store, env: genv, paidGet: async () => ({ google_ads: true }), fetchImpl: f, storageDir: tmp });
  assert.deepEqual([r.created, r.launched], [1, 1], r.errors.join());
  const bud = seen.find((x) => x.u.endsWith('campaignBudgets:mutate'));
  assert.equal(bud.body.operations[0].create.amountMicros, '1500000000');
  assert.equal(bud.h['developer-token'], 'dev'); assert.equal(bud.h['login-customer-id'], '1111111111');
  const camp = seen.find((x) => x.u.endsWith('campaigns:mutate')).body.operations[0].create;
  assert.deepEqual([camp.status, camp.advertisingChannelType], ['PAUSED', 'SEARCH']);
  assert.equal(seen.find((x) => x.u.endsWith('campaignCriteria:mutate')).body.operations[0].create.location.geoTargetConstant, 'geoTargetConstants/2356');
  const rsa = seen.find((x) => x.u.endsWith('adGroupAds:mutate')).body.operations[0].create.ad.responsiveSearchAd;
  assert.ok(rsa.headlines.length >= 3 && rsa.headlines.every((h) => h.text.length <= 30));
  assert.ok(rsa.descriptions.length >= 2 && rsa.descriptions.every((d) => d.text.length <= 90));
  assert.equal(seen.filter((x) => x.u.endsWith('adGroupCriteria:mutate'))[0].body.operations.length, 2);
  assert.ok(seen.some((x) => x.u.endsWith('campaigns:mutate') && x.body.operations[0].update?.status === 'ENABLED'));
  await runPaidSocial({ store, env: genv, paidGet: async () => ({ google_ads: true }), fetchImpl: f, storageDir: tmp });
  assert.equal((await store.col('advertisers').findOne({ _id: 'a1' })).walletMicros, 5000e6 - 275e6); // ₹250 + 10%
});

test('google ads: a campaign without keywords is not created', async () => {
  const store = mk();
  await store.col('campaigns').update({ _id: 'k1' }, { paidSocial: { platform: 'google', dailyBudget: 1500, keywords: [] } });
  const r = await runPaidSocial({ store, env: { GOOGLE_ADS_DEVELOPER_TOKEN: 'd', GOOGLE_ADS_LOGIN_CUSTOMER_ID: '1', GOOGLE_ADS_CUSTOMER_ID: '2', GOOGLE_ADS_REFRESH_TOKEN: 'r' }, paidGet: async () => ({ google_ads: true }), fetchImpl: async () => new Response(JSON.stringify({ access_token: 'a' }), { status: 200 }), storageDir: tmp });
  assert.match(r.errors[0], /keyword/);
});

test('paid social: if switching on fails after creation, the next run resumes instead of duplicating', async () => {
  const store = mk(); let failOnce = true; let creates = 0;
  const f = async (url, opts) => {
    const u = new URL(String(url));
    if (u.pathname.endsWith('/act_111/campaigns')) creates++;
    if (/\/AD1$/.test(u.pathname) && failOnce) { failOnce = false; return new Response(JSON.stringify({ error: { message: 'temporary' } }), { status: 500 }); }
    return fakeFetch(url, opts);
  };
  const deps = { store, env, paidGet: async () => ({ meta_ads: true }), fetchImpl: f, storageDir: tmp };
  const r1 = await runPaidSocial(deps);
  assert.match(r1.errors[0], /temporary/);
  assert.equal((await store.col('campaigns').findOne({ _id: 'k1' })).paidSocial.ext.adId, 'AD1');
  await runPaidSocial(deps);
  assert.equal(creates, 1);
  assert.equal((await store.col('campaigns').findOne({ _id: 'k1' })).paidSocial.state, 'active');
});
