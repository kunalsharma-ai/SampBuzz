// Local UI testing stack: the real API with in-memory stores and a local sign-in key, seeded with
// sample ads data. For development and automated UI checks only — it refuses to run in production.
//   node scripts/dev-stack.js            → API on :4000, tokens written to .dev-tokens.json
// Then start the frontend with VITE_OIDC_AUTHORITY=http://localhost:4000/dev VITE_OIDC_CLIENT_ID=dev
// and put a token into the browser's session storage (see docs/ADS.md, "Testing the screens").
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose';
import { createApp } from '../src/app.js';
import { createTokenVerifier } from '../src/auth/oidc.js';
import { createMemoryRepo } from '../src/repo/memory.js';
import { createMemoryAdsStore } from '../src/ads/store.js';
import { adsRouters } from '../src/routes/ads.js';
import { designsRouter } from '../src/routes/designs.js';
import { setupRouter, setupPublicRouter } from '../src/routes/setup.js';
import { aiRouter } from '../src/routes/ai.js';
import { localAuth, combinedVerifier } from '../src/auth/local.js';
import { currentEnv } from '../src/lib/appkeys.js';
import { createAppKeys } from '../src/lib/appkeys.js';
import { createVault } from '../src/lib/vault.js';
import crypto from 'node:crypto';
import { normaliseAttrs } from '../src/ads/audience.js';

if (process.env.NODE_ENV === 'production') { console.error('dev-stack is for local testing only'); process.exit(1); }
const PORT = Number(process.env.PORT || 4000), ISS = 'http://localhost:4000/dev', AUD = 'sampbuzz';
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'dev', alg: 'RS256' };
const USERS = {
  manager: { id: 'u-manager', name: 'Kunal Sharma', email: 'kunal@example.com', isConsoleAdmin: true, memberships: [{ workspaceId: 'w1', level: 'super_workspace', organizationIds: [], permissions: {} }] },
  client: { id: 'u-client', name: 'Nova Pharma marketing', email: 'ads@nova.example', isConsoleAdmin: false, memberships: [], advertisers: [{ workspaceId: 'w1', advertiserId: 'adv-nova', role: 'owner' }] },
};
const tokens = {};
for (const sub of Object.keys(USERS)) tokens[sub] = await new SignJWT({ name: USERS[sub].name, email: USERS[sub].email }).setProtectedHeader({ alg: 'RS256', kid: 'dev' }).setSubject(sub).setIssuer(ISS).setAudience(AUD).setExpirationTime('12h').sign(privateKey);
fs.writeFileSync(path.join(process.cwd(), '.dev-tokens.json'), JSON.stringify(tokens, null, 2));

const svg = (a, b, t) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="728" height="90"><rect width="728" height="90" fill="${a}"/><text x="20" y="55" font-family="Arial" font-size="30" font-weight="700" fill="${b}">${t}</text></svg>`).toString('base64')}`;
const rnd = (i, n) => (i * 2654435761) % n;
const states = ['IN-DL', 'IN-MH', 'IN-KA', 'IN-UP', 'IN-TN', 'IN-GJ'];
const members = Array.from({ length: 1500 }, (_, i) => ({ workspaceId: 'w1', source: ['t2o', 't2o', 't2o', 'mhoh', 'mhop', 'mfr'][i % 6], memberRef: `mem-${i}`, attrs: normaliseAttrs({ 'c.age': 18 + rnd(i, 50), 'c.gender': ['Male', 'Female'][i % 2], 'c.state': states[rnd(i, 6)], 'c.city': ['Delhi', 'Mumbai', 'Pune', 'Bengaluru'][rnd(i * 13 + 1, 7) % 4], 't2o.industry': ['Service', 'Manufacturing', 'Agriculture'][rnd(i * 7 + 3, 5) % 3] }), consent: { offers: i % 7 !== 0, email: true, whatsapp: i % 2 === 0, health: i % 3 === 0 }, reach: { web: true, email: true, wa: i % 2 === 0 } }));
const store = createMemoryAdsStore({
  websites: [{ _id: 'site-t2o', workspaceId: 'w1', organizationId: 'org-t2o', name: 'turn2opinion.com', url: 'https://turn2opinion.com', trackingKey: 'trk_t2o_dev', adsEnabled: true, adsSecret: 'dev' }, { _id: 'site-fr', workspaceId: 'w1', organizationId: 'org-fr', name: 'frequentresearch.com', url: 'https://frequentresearch.com', adsEnabled: false }, { _id: 'app-sc', workspaceId: 'w1', organizationId: 'org-fr', name: 'SampConnect', url: 'https://sampconnect.com', kind: 'app', technology: 'app', trackingKey: 'app_dev_sampconnect', adsEnabled: true, adsSecret: 'dev-app-key' }],
  wsProfiles: [{ _id: 'wp1', workspaceId: 'w1', kind: 'network' }],
  advertisers: [{ _id: 'adv-nova', workspaceId: 'w1', name: 'Nova Pharma', industry: 'Healthcare', category: 'healthcare', house: false, billingEmail: 'ads@nova.example', walletMicros: 240000e6, lifetimeSpendMicros: 518000e6, status: 'active', plan: 'pro', trusted: true, freeTrialLeft: 10000 }, { _id: 'adv-urban', workspaceId: 'w1', name: 'UrbanKart', industry: 'E-commerce', house: false, walletMicros: 800e6, lifetimeSpendMicros: 310000e6, status: 'active', plan: 'basic', trusted: false, freeTrialLeft: 0 }, { _id: 'adv-house', workspaceId: 'w1', name: 'Turn2Opinion (house)', house: true, walletMicros: 0, status: 'active', plan: 'free', trusted: true }],
  creatives: [{ _id: 'cr-1', workspaceId: 'w1', advertiserId: 'adv-nova', name: 'Caregiver study banner', type: 'banner', assetUrl: svg('#0ea5e9', '#fff', 'Caring for someone? Join a paid study'), width: 728, height: 90, clickUrl: 'https://example.com', status: 'approved', source: 'agency' }, { _id: 'cr-2', workspaceId: 'w1', advertiserId: 'adv-urban', name: 'Year-end sale', type: 'banner', assetUrl: svg('#f97316', '#fff', 'Year-End Sale · up to 60% off'), status: 'pending', source: 'self_serve' }, { _id: 'cr-3', workspaceId: 'w1', advertiserId: 'adv-house', name: 'Survey week', type: 'banner', assetUrl: svg('#06b6d4', '#fff', 'Earn double points this week'), status: 'approved', source: 'agency' }],
  campaigns: [{ _id: 'k-1', workspaceId: 'w1', advertiserId: 'adv-nova', name: 'Caregiver recruitment Q1', model: 'CPM', rate: 220, budgetMicros: 300000e6, dailyCapMicros: 0, goalImpressions: 1500000, pacing: 'even', priority: 'standard', targeting: { websiteIds: [], zones: [], devices: [], daypart: [], freqCapPerDay: 3 }, channels: ['site'], creativeIds: ['cr-1'], status: 'live', source: 'agency', delivered: { impressions: 1184000, clicks: 4700, completes: 0 }, spentMicros: 260480e6 }, { _id: 'k-2', workspaceId: 'w1', advertiserId: 'adv-urban', name: 'Year-end sale (self-serve)', model: 'CPM', rate: 225, budgetMicros: 20000e6, goalImpressions: 88000, pacing: 'even', priority: 'standard', targeting: { websiteIds: [], zones: [], devices: [], daypart: [], freqCapPerDay: 3 }, channels: ['site', 'wa', 'sc'], creativeIds: ['cr-2'], status: 'pending_review', source: 'self_serve', delivered: { impressions: 0, clicks: 0, completes: 0 }, spentMicros: 0 }],
  placements: [{ _id: 'p-app', workspaceId: 'w1', websiteId: 'app-sc', page: '/feed', name: 'Feed', maxAds: 2, active: true, blockedCategories: [], zones: { app_feed: { enabled: true, formats: [], devices: ['all'], skip: { mode: 'any', sec: 5 }, delaySec: 0, durationSec: 8, freqPerDay: 0, label: true, fallbackCreativeIds: ['cr-3'] }, app_story: { enabled: true, formats: ['video', 'image'], devices: ['all'], skip: { mode: 'after', sec: 5 }, delaySec: 0, durationSec: 8, freqPerDay: 2, label: true, fallbackCreativeIds: [] } } }, { _id: 'p-1', workspaceId: 'w1', websiteId: 'site-t2o', page: '/', name: 'Home', maxAds: 4, active: true, blockedCategories: [], zones: { hbanner: { enabled: true, formats: [], devices: ['all'], skip: { mode: 'any', sec: 5 }, delaySec: 0, durationSec: 8, freqPerDay: 0, label: true, fallbackCreativeIds: ['cr-3'] }, popup: { enabled: true, formats: ['video', 'image'], devices: ['all'], skip: { mode: 'after', sec: 5 }, delaySec: 3, durationSec: 8, freqPerDay: 1, label: true, fallbackCreativeIds: [] } } }],
  daily: Array.from({ length: 14 }, (_, d) => ({ _id: `d${d}`, workspaceId: 'w1', day: new Date(Date.now() - d * 864e5).toISOString().slice(0, 10), campaignId: 'k-1', advertiserId: 'adv-nova', creativeId: 'cr-1', websiteId: 'site-t2o', zone: d % 2 ? 'hbanner' : 'inline1', impressions: 80000 + d * 1000, views: 70000, clicks: 320 + d, completes: 0, spendMicros: (80000 + d * 1000) * 220000 / 1000, lastPath: '/', lastAt: new Date(Date.now() - d * 864e5) })),
  members,
});
const config = { trackingSecret: 'dev-only-secret-dev-only-secret-000000', publicBaseUrl: `http://localhost:${PORT}`, appBaseUrl: 'http://localhost:5173' };
const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-dev-'));
const vault = createVault({ keyId: 'dev', key: crypto.randomBytes(32).toString('base64') });
await store.col('clientSocial').create({ workspaceId: 'w1', advertiserId: 'adv-nova', platform: 'facebook', externalId: 'p1', name: 'Nova Pharma', url: 'https://facebook.com/', status: 'connected', cipher: vault.encrypt('{}') });
await store.col('clientSocial').create({ workspaceId: 'w1', advertiserId: 'adv-nova', platform: 'linkedin', externalId: 'l1', name: 'Nova Pharma Careers', status: 'needs_reauth', cipher: vault.encrypt('{}') });
await store.col('socialPosts').create({ workspaceId: 'w1', advertiserId: 'adv-nova', campaignId: 'k-1', platform: 'facebook', status: 'posted', url: 'https://facebook.com/', postedAt: new Date() });
const approvals = {};
const paid = { get: async () => approvals, set: async (_w, id, v) => { approvals[id] = v; } };
const appKeys = createAppKeys({ store, vault });
await appKeys.load();
const ads = adsRouters({ config, store, storageDir: mediaRoot, paid, vault });
const DEV_VAULT = crypto.randomBytes(32).toString('base64');
const auth = localAuth({ store, appBaseUrl: config.appBaseUrl, publicBaseUrl: config.publicBaseUrl, vault, env: () => ({ ...currentEnv(), VAULT_KEY: DEV_VAULT }) });
await store.col('authSettings').create({ key: 'global', signup: 'approval', verifyEmail: true, autoDomains: [], autoLevel: 'executive', workspaceId: 'w1', brand: 'SampBuzz', sso: true });
// Built-in accounts resolve from the store (same shape as production resolveUser).
const storeUser = async (c) => { const u = await store.col('users').findOne({ sub: c.sub }); if (!u) return null; const m = await store.col('orgMembers').find({ userId: u._id }); const a = await store.col('advUsers').find({ userId: u._id }); if (!m.length && !a.length) return null; return { id: String(u._id), name: c.name, email: c.email, isConsoleAdmin: false, memberships: m.map((x) => ({ workspaceId: String(x.workspaceId), level: x.level, organizationIds: x.organizationIds || [], permissions: {} })), advertisers: a.map((x) => ({ workspaceId: String(x.workspaceId), advertiserId: String(x.advertiserId), role: x.role })) }; };
const verifyToken = combinedVerifier({ local: auth.verify, oidc: createTokenVerifier({ issuer: ISS, audience: AUD, keySet: createLocalJWKSet({ keys: [jwk] }) }) });
const app = createApp({ config, repo: createMemoryRepo(), verifyToken, resolveUser: async (c) => USERS[c.sub] || storeUser(c), extra: { public: [auth.pub, ads.pub, setupPublicRouter({ appKeys, config, store })], authed: [ads.portal, auth.authed], workspace: [auth.admin, ads.admin, designsRouter({ store }), setupRouter({ appKeys, config, paid, store }), aiRouter({ store })] }, staticMediaDir: path.join(mediaRoot, 'media') });
app.listen(PORT, () => console.log(`dev-stack API on :${PORT} — tokens in .dev-tokens.json`));
