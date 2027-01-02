// Ad decision engine (pure, no I/O). Given a page's placement, the live campaigns and the visitor's
// frequency counters, it picks at most `maxAds` ads for the zones on the page.
//
// Rules, in order:
//  1. Zone must be enabled, allowed on this device, and (for in-page zones) present on the page.
//  2. Campaign must be live, inside its flight dates and daypart, targeting this site/zone/device,
//     within budget, daily cap and wallet, under the visitor's frequency cap, and not ahead of pacing.
//  3. One ad per paying advertiser per page (advertiser separation); only one modal overlay per page.
//  4. Priority tiers: sponsorship → standard → house. Within a tier, campaigns that are behind
//     their delivery goal are weighted up. If no campaign fits, the zone's fallback (house) creatives run.
export const SITE_ZONES = ['topbar', 'hbanner', 'hero', 'inline1', 'inline2', 'sideL', 'sideR', 'footer', 'sticky', 'corner', 'popup', 'inter'];
// In-app positions for SampConnect (and other apps): feed card, chat-list banner, story and app-open screens.
export const APP_ZONES = ['app_feed', 'app_chat', 'app_story', 'app_open'];
export const ZONES = [...SITE_ZONES, ...APP_ZONES];
export const OVERLAY = ['sticky', 'corner', 'popup', 'inter', 'app_story', 'app_open'];
export const MODAL = ['popup', 'inter', 'app_story', 'app_open'];
export const DESKTOP_ONLY = ['sideL', 'sideR'];
export const ZONE_FORMATS = {
  topbar: ['banner', 'image'], hbanner: ['banner', 'image', 'video', 'html5'], hero: ['banner', 'image', 'video', 'native', 'html5'],
  inline1: ['native', 'image', 'video', 'banner', 'html5'], inline2: ['native', 'image', 'video', 'banner', 'html5'],
  sideL: ['image', 'banner', 'html5'], sideR: ['image', 'banner', 'video', 'html5'], footer: ['banner', 'image'],
  sticky: ['banner', 'image'], corner: ['video', 'image'], popup: ['video', 'image'], inter: ['video', 'image'],
  app_feed: ['native', 'image', 'video'], app_chat: ['banner', 'image'], app_story: ['video', 'image'], app_open: ['image', 'video'],
};
export const SKIP_MODES = ['none', 'after', 'full', 'any'];
const TIER = { sponsorship: 3, standard: 2, house: 1 };

const norm = (p) => { const s = String(p || '/').split(/[?#]/)[0]; return (s.length > 1 ? s.replace(/\/+$/, '') : s) || '/'; };
export function matchPlacement(placements, path) {
  const p = norm(path);
  const act = placements.filter((x) => x.active !== false);
  const exact = act.find((x) => norm(x.page) === p);
  if (exact) return exact;
  const pref = act.filter((x) => x.page.endsWith('*') && x.page !== '*' && p.startsWith(x.page.slice(0, -1).replace(/\/$/, '') || '/'))
    .sort((a, b) => b.page.length - a.page.length)[0];
  return pref || act.find((x) => x.page === '*') || null;
}

// Day/hour in India time (campaign dayparts are set in IST).
export function istSlot(now) {
  const d = new Date(now.getTime() + 5.5 * 3600e3);
  return `${d.getUTCDay()}-${String(d.getUTCHours()).padStart(2, '0')}`;
}
export const dayKey = (now) => new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

// Pacing: expected delivery so far vs actual. Returns { ok, weight }.
export function pacing(c, now) {
  if (c.priority === 'house' || !c.goalImpressions || c.pacing === 'asap' || !c.startAt || !c.endAt) return { ok: true, weight: 1 };
  const span = new Date(c.endAt) - new Date(c.startAt);
  if (span <= 0) return { ok: true, weight: 1 };
  let f = Math.min(1, Math.max(0, (now - new Date(c.startAt)) / span));
  if (c.pacing === 'front') f = Math.sqrt(f);
  const expected = c.goalImpressions * f, got = c.delivered?.impressions || 0;
  if (got >= c.goalImpressions) return { ok: false, weight: 0 };
  if (got > expected * 1.1 + 50) return { ok: false, weight: 0 }; // ahead of schedule: hold back
  return { ok: true, weight: Math.min(5, Math.max(0.5, (expected + 1) / (got + 1))) };
}

function weightedPick(items, w, rnd) {
  const tot = items.reduce((a, x) => a + w(x), 0);
  if (tot <= 0) return items[0];
  let r = rnd() * tot;
  for (const x of items) { r -= w(x); if (r <= 0) return x; }
  return items[items.length - 1];
}

export function campaignEligible(c, ctx) {
  const { now, siteId, zone, device, advertisers, freq, audiencesOk, blocked } = ctx;
  if (c.status !== 'live') return false;
  if (c.startAt && now < new Date(c.startAt)) return false;
  if (c.endAt && now > new Date(c.endAt)) return false;
  const t = c.targeting || {};
  if (t.websiteIds?.length && !t.websiteIds.map(String).includes(String(siteId))) return false;
  if (t.zones?.length && !t.zones.includes(zone)) return false;
  if (t.devices?.length && !t.devices.includes('all') && !t.devices.includes(device)) return false;
  if (t.daypart?.length && !t.daypart.includes(istSlot(now))) return false;
  if (t.audienceId && !audiencesOk?.has(String(t.audienceId))) return false;
  if ((freq[String(c._id)] || 0) >= (t.freqCapPerDay || 3)) return false;
  const adv = advertisers.get(String(c.advertiserId));
  if (!adv || adv.status === 'suspended') return false;
  if (blocked?.length && adv.category && blocked.includes(adv.category)) return false;
  if (c.priority !== 'house' && c.model !== 'House') {
    if (!adv.house && (adv.walletMicros || 0) <= 0) return false;
    if (c.budgetMicros && c.spentMicros >= c.budgetMicros) return false;
    if (c.dailyCapMicros && c.today?.day === dayKey(now) && c.today.spentMicros >= c.dailyCapMicros) return false;
  }
  return pacing(c, now).ok;
}

export function decide({ placement, zonesOnPage = [], campaigns = [], creatives = [], advertisers = [], device = 'desktop', now = new Date(), freq = {}, audiencesOk = new Set(), siteId, rnd = Math.random }) {
  if (!placement) return [];
  const crById = new Map(creatives.filter((c) => c.status === 'approved').map((c) => [String(c._id), c]));
  const advById = new Map(advertisers.map((a) => [String(a._id), a]));
  const zones = placement.zones instanceof Map ? Object.fromEntries(placement.zones) : (placement.zones || {});
  const order = ZONES.filter((z) => zones[z]);
  const out = [], usedAdv = new Set(), usedCamp = new Set();
  let modal = false;
  for (const zk of order) {
    if (out.length >= (placement.maxAds || 3)) break;
    const z = zones[zk];
    if (z.enabled === false) continue;
    if (!OVERLAY.includes(zk) && !zonesOnPage.includes(zk)) continue;
    if (device === 'mobile' && DESKTOP_ONLY.includes(zk)) continue;
    const devs = z.devices?.length ? z.devices : ['all'];
    if (!devs.includes('all') && !devs.includes(device)) continue;
    if (MODAL.includes(zk) && modal) continue;
    if (z.freqPerDay && (freq[`zone:${siteId}:${zk}`] || 0) >= z.freqPerDay) continue;
    const formats = (z.formats?.length ? z.formats : ZONE_FORMATS[zk]).filter((f) => ZONE_FORMATS[zk].includes(f));
    const ctx = { now, siteId, zone: zk, device, advertisers: advById, freq, audiencesOk, blocked: placement.blockedCategories };
    const cands = campaigns.filter((c) => !usedCamp.has(String(c._id)) && !usedAdv.has(String(c.advertiserId)) && campaignEligible(c, ctx))
      .map((c) => ({ c, crs: (c.creativeIds || []).map((i) => crById.get(String(i))).filter((cr) => cr && formats.includes(cr.type)) }))
      .filter((x) => x.crs.length);
    let pick = null;
    if (cands.length) {
      const top = Math.max(...cands.map((x) => TIER[x.c.priority] || 2));
      const tier = cands.filter((x) => (TIER[x.c.priority] || 2) === top);
      const w = weightedPick(tier, (x) => pacing(x.c, now).weight, rnd);
      pick = { campaign: w.c, creative: w.crs[Math.floor(rnd() * w.crs.length)] };
    } else {
      const fb = (z.fallbackCreativeIds || []).map((i) => crById.get(String(i))).filter((cr) => cr && formats.includes(cr.type) && !usedAdv.has(String(cr.advertiserId)));
      if (fb.length) pick = { campaign: null, creative: fb[Math.floor(rnd() * fb.length)] };
    }
    if (!pick) continue;
    if (pick.campaign) usedCamp.add(String(pick.campaign._id));
    if (!advById.get(String(pick.creative.advertiserId))?.house) usedAdv.add(String(pick.creative.advertiserId)); // house brands may fill several slots
    if (MODAL.includes(zk)) modal = true;
    const skip = { mode: SKIP_MODES.includes(z.skip?.mode) ? z.skip.mode : 'any', sec: Math.min(30, Math.max(2, Number(z.skip?.sec) || 5)) };
    out.push({ zone: zk, campaign: pick.campaign, creative: pick.creative, advertiser: advById.get(String(pick.creative.advertiserId)), skip, delaySec: Math.max(0, Number(z.delaySec) || 0), durationSec: Math.max(3, Number(z.durationSec) || 8), label: z.label !== false });
  }
  return out;
}
