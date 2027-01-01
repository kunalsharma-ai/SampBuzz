// Paid social campaigns through official ads APIs (Meta Marketing API first).
// Flow: an approved ad campaign with the "paid_social" channel and a paidSocial config is created in the
// agency ad account as PAUSED (campaign → ad set → image → creative → ad), then switched ACTIVE. Every run
// syncs daily insights into the SampBuzz daily report and charges the client's wallet for new spend plus
// the agency margin. Pausing/ending in SampBuzz pauses it on the platform. Nothing runs unless the keys are
// set in Connect apps AND a Console Administrator approved spend for that platform.
import fs from 'node:fs';
import path from 'node:path';
import { dayKey } from './engine.js';

const G = (env) => `https://graph.facebook.com/${env.META_GRAPH_VERSION || 'v21.0'}`;
const S = (v) => String(v);

async function graph(fetchImpl, env, pathname, { method = 'GET', form, query } = {}) {
  const u = new URL(`${G(env)}/${pathname}`);
  for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
  const body = form ? new URLSearchParams(Object.entries({ ...form, access_token: env.META_ADS_TOKEN }).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)])) : undefined;
  if (!form) u.searchParams.set('access_token', env.META_ADS_TOKEN);
  const r = await fetchImpl(u.toString(), { method, headers: form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = new Error(j.error?.error_user_msg || j.error?.message || `Meta ${r.status}`); e.code = j.error?.code === 190 ? 'auth' : 'meta'; throw e; }
  return j;
}

// Meta targeting from the campaign's paid-social settings (Meta's own demographics — no member data is shared).
export function metaTargeting(ps) {
  const t = { geo_locations: { countries: ps.countries?.length ? ps.countries : ['IN'] }, age_min: Math.max(18, ps.ageMin || 18), age_max: Math.min(65, ps.ageMax || 65), publisher_platforms: ps.placements?.length ? ps.placements : ['facebook', 'instagram'] };
  if (ps.cities?.length) t.geo_locations = { cities: ps.cities.map((key) => ({ key })) };
  if (ps.genders === 'male') t.genders = [1]; else if (ps.genders === 'female') t.genders = [2];
  if (ps.interests?.length) t.flexible_spec = [{ interests: ps.interests.map((id) => ({ id })) }];
  return t;
}

export const MetaAds = {
  ready: (env, approvals) => !!(env.META_ADS_TOKEN && env.META_ADS_ACCOUNT_ID && env.META_ADS_PAGE_ID && approvals?.meta_ads),
  async create({ c, cr, env, fetchImpl, imageBytes }) {
    const act = `act_${env.META_ADS_ACCOUNT_ID}`, ps = c.paidSocial;
    const camp = await graph(fetchImpl, env, `${act}/campaigns`, { method: 'POST', form: { name: `SampBuzz · ${c.name}`, objective: ps.objective || 'OUTCOME_TRAFFIC', status: 'PAUSED', special_ad_categories: ps.specialCategory ? [ps.specialCategory] : [] } });
    const adset = await graph(fetchImpl, env, `${act}/adsets`, { method: 'POST', form: { name: `${c.name} · audience`, campaign_id: camp.id, daily_budget: Math.round(ps.dailyBudget * 100), billing_event: 'IMPRESSIONS', optimization_goal: ps.objective === 'OUTCOME_AWARENESS' ? 'REACH' : 'LINK_CLICKS', bid_strategy: 'LOWEST_COST_WITHOUT_CAP', targeting: metaTargeting(ps), status: 'PAUSED', ...(c.startAt ? { start_time: new Date(c.startAt).toISOString() } : {}), ...(c.endAt ? { end_time: new Date(c.endAt).toISOString() } : {}) } });
    const img = await graph(fetchImpl, env, `${act}/adimages`, { method: 'POST', form: { bytes: imageBytes.toString('base64') } });
    const hash = Object.values(img.images || {})[0]?.hash;
    if (!hash) throw new Error('Meta did not accept the image');
    const link = cr.clickUrl;
    const creative = await graph(fetchImpl, env, `${act}/adcreatives`, { method: 'POST', form: { name: `${c.name} · creative`, object_story_spec: { page_id: env.META_ADS_PAGE_ID, ...(env.META_ADS_IG_ID ? { instagram_actor_id: env.META_ADS_IG_ID } : {}), link_data: { image_hash: hash, link, message: ps.primaryText || cr.body || cr.headline || c.name, name: cr.headline || c.name, call_to_action: { type: ps.cta || 'LEARN_MORE', value: { link } } } } } });
    const ad = await graph(fetchImpl, env, `${act}/ads`, { method: 'POST', form: { name: `${c.name} · ad`, adset_id: adset.id, creative: { creative_id: creative.id }, status: 'PAUSED' } });
    return { campaignId: camp.id, adsetId: adset.id, creativeId: creative.id, adId: ad.id };
  },
  async setStatus({ ext, status, env, fetchImpl }) {
    for (const id of [ext.adId, ext.adsetId, ext.campaignId].filter(Boolean)) await graph(fetchImpl, env, id, { method: 'POST', form: { status } });
  },
  // Daily rows for the last few days: [{ day, impressions, clicks, spendMicros }]
  async insights({ ext, env, fetchImpl, days = 3 }) {
    const j = await graph(fetchImpl, env, `${ext.campaignId}/insights`, { query: { fields: 'impressions,clicks,spend,date_start', time_increment: '1', date_preset: days <= 3 ? 'last_3d' : 'last_7d' } });
    return (j.data || []).map((r) => ({ day: r.date_start, impressions: Number(r.impressions || 0), clicks: Number(r.clicks || 0), spendMicros: Math.round(Number(r.spend || 0) * 1e6) }));
  },
};

// ── LinkedIn Marketing API ──
const LI_GEO = { IN: '102713980', US: '103644278', GB: '101165590', AE: '104305776', SG: '102454443', CA: '101174742', AU: '101452733', DE: '101282230', SA: '100459316' };
const liHeaders = (env, extra = {}) => ({ Authorization: `Bearer ${env.LINKEDIN_ADS_TOKEN}`, 'LinkedIn-Version': env.LINKEDIN_API_VERSION || '202411', 'X-Restli-Protocol-Version': '2.0.0', 'Content-Type': 'application/json', ...extra });
async function li(fetchImpl, env, pathname, { method = 'GET', json, headers } = {}) {
  const r = await fetchImpl(`https://api.linkedin.com/rest/${pathname}`, { method, headers: liHeaders(env, headers), body: json ? JSON.stringify(json) : undefined });
  const text = await r.text(); let j = {}; try { j = text ? JSON.parse(text) : {}; } catch { /* empty */ }
  if (!r.ok) { const e = new Error(j.message || `LinkedIn ${r.status}`); e.code = r.status === 401 ? 'auth' : 'linkedin'; throw e; }
  return { j, id: r.headers.get('x-restli-id') || r.headers.get('x-linkedin-id') };
}
export const LinkedInAds = {
  ready: (env, approvals) => !!(env.LINKEDIN_ADS_TOKEN && env.LINKEDIN_ADS_ACCOUNT_ID && env.LINKEDIN_ADS_ORG_ID && approvals?.linkedin_ads),
  needsImage: true,
  async create({ c, cr, env, fetchImpl, imageBytes }) {
    const acc = env.LINKEDIN_ADS_ACCOUNT_ID, accUrn = `urn:li:sponsoredAccount:${acc}`, org = `urn:li:organization:${env.LINKEDIN_ADS_ORG_ID}`, ps = c.paidSocial;
    const geos = (ps.countries?.length ? ps.countries : ['IN']).map((cc) => { if (!LI_GEO[cc]) throw new Error(`LinkedIn location for ${cc} is not mapped yet`); return `urn:li:geo:${LI_GEO[cc]}`; });
    const start = Math.max(Date.now(), c.startAt ? new Date(c.startAt).getTime() : 0);
    const g = await li(fetchImpl, env, `adAccounts/${acc}/adCampaignGroups`, { method: 'POST', json: { account: accUrn, name: `SampBuzz · ${c.name}`, status: 'ACTIVE', runSchedule: { start } } });
    const k = await li(fetchImpl, env, `adAccounts/${acc}/adCampaigns`, { method: 'POST', json: { account: accUrn, campaignGroup: `urn:li:sponsoredCampaignGroup:${g.id}`, name: c.name, type: 'SPONSORED_UPDATES', costType: 'CPC', optimizationTargetType: 'MAX_CLICK', dailyBudget: { amount: String(ps.dailyBudget), currencyCode: ps.currency || 'INR' }, objectiveType: 'WEBSITE_VISIT', locale: { country: 'US', language: 'en' }, offsiteDeliveryEnabled: false, politicalIntent: 'NOT_POLITICAL', targetingCriteria: { include: { and: [{ or: { 'urn:li:adTargetingFacet:locations': geos } }] } }, status: 'PAUSED', runSchedule: { start, ...(c.endAt ? { end: new Date(c.endAt).getTime() } : {}) } } });
    const up = await li(fetchImpl, env, 'images?action=initializeUpload', { method: 'POST', json: { initializeUploadRequest: { owner: org } } });
    const put = await fetchImpl(up.j.value.uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${env.LINKEDIN_ADS_TOKEN}` }, body: imageBytes });
    if (!put.ok) throw new Error(`LinkedIn image upload failed (${put.status})`);
    const post = await li(fetchImpl, env, 'posts', { method: 'POST', json: { author: org, commentary: ps.primaryText || cr.body || cr.headline || c.name, visibility: 'PUBLIC', distribution: { feedDistribution: 'NONE', targetEntities: [], thirdPartyDistributionChannels: [] }, content: { media: { title: cr.headline || c.name, id: up.j.value.image } }, contentLandingPage: cr.clickUrl, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false, adContext: { dscAdAccount: accUrn, dscStatus: 'ACTIVE' } } });
    const creative = await li(fetchImpl, env, `adAccounts/${acc}/creatives`, { method: 'POST', json: { campaign: `urn:li:sponsoredCampaign:${k.id}`, content: { reference: post.id }, intendedStatus: 'ACTIVE' } });
    return { groupId: g.id, campaignId: k.id, postUrn: post.id, creativeId: creative.id };
  },
  async setStatus({ ext, status, env, fetchImpl }) {
    await li(fetchImpl, env, `adAccounts/${env.LINKEDIN_ADS_ACCOUNT_ID}/adCampaigns/${ext.campaignId}`, { method: 'POST', headers: { 'X-RestLi-Method': 'PARTIAL_UPDATE' }, json: { patch: { $set: { status: status === 'ACTIVE' ? 'ACTIVE' : 'PAUSED' } } } });
  },
  async insights({ ext, env, fetchImpl, now = new Date() }) {
    const d = new Date(now.getTime() - 7 * 864e5);
    const q = `adAnalytics?q=analytics&pivot=CAMPAIGN&timeGranularity=DAILY&dateRange=(start:(year:${d.getUTCFullYear()},month:${d.getUTCMonth() + 1},day:${d.getUTCDate()}))&campaigns=List(${encodeURIComponent(`urn:li:sponsoredCampaign:${ext.campaignId}`)})&fields=impressions,clicks,costInLocalCurrency,dateRange`;
    const { j } = await li(fetchImpl, env, q);
    const p2 = (n) => String(n).padStart(2, '0');
    return (j.elements || []).map((e) => ({ day: `${e.dateRange.start.year}-${p2(e.dateRange.start.month)}-${p2(e.dateRange.start.day)}`, impressions: Number(e.impressions || 0), clicks: Number(e.clicks || 0), spendMicros: Math.round(Number(e.costInLocalCurrency || 0) * 1e6) }));
  },
};

// ── Google Ads API (Search campaigns with a responsive search ad) ──
const GA_GEO = { IN: 2356, US: 2840, GB: 2826, AE: 2784, SG: 2702, CA: 2124, AU: 2036, DE: 2276, SA: 2682 };
async function gaToken(fetchImpl, env) {
  const r = await fetchImpl('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: env.GOOGLE_ADS_REFRESH_TOKEN, client_id: env.GOOGLE_CLIENT_ID || '', client_secret: env.GOOGLE_CLIENT_SECRET || '' }).toString() });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) { const e = new Error('Google sign-in expired — press “Sign in with Google” in Connect apps'); e.code = 'auth'; throw e; }
  return j.access_token;
}
async function ga(fetchImpl, env, token, pathname, body) {
  const r = await fetchImpl(`https://googleads.googleapis.com/${env.GOOGLE_ADS_API_VERSION || 'v18'}/customers/${env.GOOGLE_ADS_CUSTOMER_ID}/${pathname}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'developer-token': env.GOOGLE_ADS_DEVELOPER_TOKEN, 'login-customer-id': env.GOOGLE_ADS_LOGIN_CUSTOMER_ID, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const err = (Array.isArray(j) ? j[0] : j)?.error; const e = new Error(err?.details?.[0]?.errors?.[0]?.message || err?.message || `Google Ads ${r.status}`); e.code = r.status === 401 ? 'auth' : 'google'; throw e; }
  return j;
}
const rn = (j) => j.results?.[0]?.resourceName;
const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
export function googleAdText(c, cr) {
  const ps = c.paidSocial;
  const heads = [...new Set([...(ps.headlines || []), cr.headline, c.name, cr.cta, 'Learn more today', 'Official website'].map((h) => cut(h, 30)).filter(Boolean))].slice(0, 15);
  const descs = [...new Set([...(ps.descriptions || []), ps.primaryText, cr.body, `${cut(cr.headline || c.name, 60)}. Find out more.`, 'Visit our website to learn more.'].map((d) => cut(d, 90)).filter(Boolean))].slice(0, 4);
  return { headlines: heads.slice(0, Math.max(3, heads.length)), descriptions: descs.slice(0, Math.max(2, descs.length)) };
}
export const GoogleAds = {
  ready: (env, approvals) => !!(env.GOOGLE_ADS_DEVELOPER_TOKEN && env.GOOGLE_ADS_LOGIN_CUSTOMER_ID && env.GOOGLE_ADS_CUSTOMER_ID && env.GOOGLE_ADS_REFRESH_TOKEN && approvals?.google_ads),
  needsImage: false,
  async create({ c, cr, env, fetchImpl }) {
    const ps = c.paidSocial, t = await gaToken(fetchImpl, env);
    if (!ps.keywords?.length) throw new Error('add at least one keyword for a Google Search campaign');
    const budget = rn(await ga(fetchImpl, env, t, 'campaignBudgets:mutate', { operations: [{ create: { name: `SampBuzz ${c.name} ${Date.now()}`, amountMicros: String(Math.round(ps.dailyBudget * 1e6)), deliveryMethod: 'STANDARD', explicitlyShared: false } }] }));
    const campaign = rn(await ga(fetchImpl, env, t, 'campaigns:mutate', { operations: [{ create: { name: `SampBuzz · ${c.name}`, status: 'PAUSED', advertisingChannelType: 'SEARCH', campaignBudget: budget, targetSpend: {}, networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: false }, ...(c.startAt ? { startDate: new Date(c.startAt).toISOString().slice(0, 10) } : {}), ...(c.endAt ? { endDate: new Date(c.endAt).toISOString().slice(0, 10) } : {}) } }] }));
    const geos = (ps.countries?.length ? ps.countries : ['IN']).map((cc) => { if (!GA_GEO[cc]) throw new Error(`Google location for ${cc} is not mapped yet`); return { create: { campaign, location: { geoTargetConstant: `geoTargetConstants/${GA_GEO[cc]}` } } }; });
    await ga(fetchImpl, env, t, 'campaignCriteria:mutate', { operations: geos });
    const adGroup = rn(await ga(fetchImpl, env, t, 'adGroups:mutate', { operations: [{ create: { name: `${c.name} · ad group`, campaign, status: 'ENABLED', type: 'SEARCH_STANDARD' } }] }));
    const { headlines, descriptions } = googleAdText(c, cr);
    const ad = rn(await ga(fetchImpl, env, t, 'adGroupAds:mutate', { operations: [{ create: { adGroup, status: 'ENABLED', ad: { finalUrls: [cr.clickUrl], responsiveSearchAd: { headlines: headlines.map((text) => ({ text })), descriptions: descriptions.map((text) => ({ text })) } } } }] }));
    await ga(fetchImpl, env, t, 'adGroupCriteria:mutate', { operations: ps.keywords.slice(0, 50).map((text) => ({ create: { adGroup, status: 'ENABLED', keyword: { text: cut(text, 80), matchType: 'BROAD' } } })) });
    return { budget, campaign, adGroup, ad };
  },
  async setStatus({ ext, status, env, fetchImpl }) {
    const t = await gaToken(fetchImpl, env);
    await ga(fetchImpl, env, t, 'campaigns:mutate', { operations: [{ update: { resourceName: ext.campaign, status: status === 'ACTIVE' ? 'ENABLED' : 'PAUSED' }, updateMask: 'status' }] });
  },
  async insights({ ext, env, fetchImpl }) {
    const t = await gaToken(fetchImpl, env);
    const j = await ga(fetchImpl, env, t, 'googleAds:search', { query: `SELECT segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros FROM campaign WHERE campaign.resource_name = '${ext.campaign}' AND segments.date DURING LAST_7_DAYS` });
    return (j.results || []).map((r) => ({ day: r.segments.date, impressions: Number(r.metrics.impressions || 0), clicks: Number(r.metrics.clicks || 0), spendMicros: Number(r.metrics.costMicros || 0) }));
  },
};
MetaAds.needsImage = true;
export const PLATFORMS = { meta: MetaAds, linkedin: LinkedInAds, google: GoogleAds };

// One pass. deps: { store, env, paidGet, fetchImpl, storageDir, now }
export async function runPaidSocial({ store, env, paidGet = async () => ({}), fetchImpl = fetch, storageDir, now = new Date() }) {
  const C = (n) => store.col(n);
  const out = { created: 0, launched: 0, paused: 0, synced: 0, charged: 0, errors: [] };
  const all = (await C('campaigns').find({ paidSocial: { $exists: true } })).filter((c) => (c.channels || []).includes('paid_social') && c.paidSocial?.platform);
  for (const c of all) {
    const P = PLATFORMS[c.paidSocial.platform];
    if (!P) continue;
    const approvals = (await paidGet(c.workspaceId)) || {};
    if (!P.ready(env, approvals)) { if (c.status === 'live' && !c.paidSocial.ext) out.errors.push(`${c.name}: ${c.paidSocial.platform} ads are not set up or spend is not approved`); continue; }
    const ext = c.paidSocial.ext;
    try {
      if (c.status === 'live' && !ext) {
        const cr = c.creativeIds?.length ? await C('creatives').findOne({ _id: c.creativeIds[0], status: 'approved' }) : null;
        const m = /^\/m\/([a-f0-9]{64}\.(png|jpe?g))$/.exec(cr?.assetUrl || '');
        if (!cr || !cr.clickUrl) throw new Error('needs an approved creative with a click URL');
        if (P.needsImage && !m) throw new Error('needs an approved image creative (PNG/JPG)');
        const imageBytes = m ? await fs.promises.readFile(path.join(storageDir, 'media', m[1])) : null;
        const made = await P.create({ c, cr, env, fetchImpl, imageBytes });
        out.created++;
        // Save the platform ids first: if switching on fails, the next run resumes it instead of creating a duplicate.
        await C('campaigns').update({ _id: c._id }, { paidSocial: { ...c.paidSocial, ext: made, state: 'paused', error: null, createdAt: now } });
        await P.setStatus({ ext: made, status: 'ACTIVE', env, fetchImpl });
        await C('campaigns').update({ _id: c._id }, { paidSocial: { ...c.paidSocial, ext: made, state: 'active', error: null, createdAt: now } });
        out.launched++;
        continue;
      }
      if (!ext) continue;
      if (c.status !== 'live' && c.paidSocial.state === 'active') {
        await P.setStatus({ ext, status: 'PAUSED', env, fetchImpl });
        c.paidSocial = { ...c.paidSocial, state: 'paused' };
        await C('campaigns').update({ _id: c._id }, { paidSocial: c.paidSocial });
        out.paused++;
      } else if (c.status === 'live' && c.paidSocial.state === 'paused') {
        await P.setStatus({ ext, status: 'ACTIVE', env, fetchImpl });
        c.paidSocial = { ...c.paidSocial, state: 'active', error: null };
        await C('campaigns').update({ _id: c._id }, { paidSocial: c.paidSocial });
      }
      // Insights → daily report; charge only the spend not charged yet (per day), plus margin.
      const rows = await P.insights({ ext, env, fetchImpl });
      const margin = 1 + (c.paidSocial.marginPct ?? 20) / 100;
      const charged = { ...(c.paidSocial.charged || {}) };
      let paidNow = 0;
      const adv = await C('advertisers').findOne({ _id: c.advertiserId });
      for (const r of rows) {
        const key = { workspaceId: c.workspaceId, day: r.day, campaignId: c._id, creativeId: c.creativeIds?.[0] || null, websiteId: null, zone: `paid_${c.paidSocial.platform}` };
        const prev = await C('daily').findOne(key);
        const bill = Math.round(r.spendMicros * margin);
        const delta = bill - (charged[r.day] || 0);
        const dImp = Math.max(0, r.impressions - (prev?.impressions || 0)), dClk = Math.max(0, r.clicks - (prev?.clicks || 0));
        let spend = 0;
        if (delta > 0 && adv && !adv.house) {
          if (!(await store.charge(adv._id, delta))) { await C('campaigns').update({ _id: c._id }, { status: 'paused', pauseReason: 'wallet_empty' }); out.errors.push(`${c.name}: paused, wallet empty`); break; }
          charged[r.day] = bill; paidNow += delta; spend = delta;
        }
        await store.incDaily(key, { impressions: dImp, clicks: dClk, spendMicros: spend }, { advertiserId: c.advertiserId, lastAt: now });
        await store.incCampaign(c._id, { impressions: dImp, clicks: dClk, spentMicros: spend }, dayKey(now));
      }
      await C('campaigns').update({ _id: c._id }, { paidSocial: { ...c.paidSocial, charged, syncedAt: now } });
      out.synced++; if (paidNow) out.charged += paidNow;
      const fresh = await C('campaigns').findOne({ _id: c._id });
      if (fresh.status === 'live' && fresh.budgetMicros && fresh.spentMicros >= fresh.budgetMicros) { await C('campaigns').update({ _id: c._id }, { status: 'ended' }); await P.setStatus({ ext, status: 'PAUSED', env, fetchImpl }); }
    } catch (e) {
      out.errors.push(`${c.name}: ${e.message}`);
      const fresh = await C('campaigns').findOne({ _id: c._id }); // keep platform ids saved earlier in this run
      await C('campaigns').update({ _id: c._id }, { paidSocial: { ...(fresh?.paidSocial || c.paidSocial), error: String(e.message).slice(0, 300) } });
    }
  }
  return out;
}
