// Ads module HTTP layer.
//  pub    → /api/v1/ads/*  public: ad serving, event beacons, click redirects, partner links, conversions, site script
//  admin  → workspace routes for the agency team (advertisers, creatives, campaigns, placements, audiences, partners, billing)
//  portal → signed-in advertisers (client self-serve): only their own data, audience counts only
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { hasAtLeast, can } from '../auth/rbac.js';
import { classifyRequest, deviceCategory, visitorHash } from '../lib/tracking.js';
import { ZONES, SITE_ZONES, APP_ZONES, ZONE_FORMATS, SKIP_MODES, OVERLAY, matchPlacement, decide, dayKey } from '../ads/engine.js';
import { chargeFor, toMicros, toRupees, clientCpm, buildInvoiceLines } from '../ads/billing.js';
import { validateQuery, catalogFor, sourcesFor, allowedSources, publicCount, searchOptions, normaliseAttrs, catalogInfo, SOURCES } from '../ads/audience.js';
import { currentEnv } from '../lib/appkeys.js';
import { invoicePdf, proofPdf } from '../ads/documents.js';
import { authorizeUrl, exchangeCode, pkcePair } from '../connectors/http.js';
import { discoverMetaAccounts } from '../connectors/meta.js';
import { LinkedInConnector } from '../connectors/linkedin.js';
import { readUnsubToken, verifyMetaSignature } from '../ads/messaging.js';
import { signToken, verifyToken, verifyMemberRef, clickVerdict, conversionVerdict, shouldAutoPause, newCode, safeHttpUrl } from '../ads/security.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bad = (res, e) => res.status(400).json({ error: 'validation_failed', details: e.issues ?? String(e.message ?? e) });
const S = (v) => (v == null ? v : String(v));
const EVENTS = ['imp', 'view', 'q25', 'q50', 'q75', 'complete', 'skip', 'close'];
const DAILY_FIELD = { imp: 'impressions', view: 'views', click: 'clicks', q25: 'q25', q50: 'q50', q75: 'q75', complete: 'completes', skip: 'skips', close: 'closes' };
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return null; } };
const sameSite = (origin, siteUrl) => { const a = hostOf(origin), b = hostOf(siteUrl); return !!a && !!b && (a === b || a.endsWith('.' + b)); };
const money = (o) => o && ({ ...o, walletRupees: o.walletMicros != null ? toRupees(o.walletMicros) : undefined });

// ── Validation schemas ─────────────────────────────────────────────────────────
const zoneZ = z.object({
  enabled: z.boolean().default(true), formats: z.array(z.enum(['image', 'banner', 'video', 'native', 'html5'])).default([]),
  devices: z.array(z.enum(['all', 'desktop', 'mobile', 'tablet'])).default(['all']),
  skip: z.object({ mode: z.enum(SKIP_MODES).default('any'), sec: z.number().int().min(2).max(30).default(5) }).default({}),
  delaySec: z.number().min(0).max(120).default(0), durationSec: z.number().min(3).max(60).default(8), freqPerDay: z.number().int().min(0).max(20).default(0),
  label: z.boolean().default(true), fallbackCreativeIds: z.array(z.string()).max(10).default([]),
});
const placementZ = z.object({
  websiteId: z.string(), page: z.string().min(1).max(200).refine((p) => p === '*' || p.startsWith('/'), 'page must be "*" or start with /'),
  name: z.string().max(120).optional(), maxAds: z.number().int().min(1).max(8).default(3),
  zones: z.record(z.enum(ZONES), zoneZ).default({}), blockedCategories: z.array(z.string().max(40)).max(30).default([]), active: z.boolean().default(true),
});
const targetingZ = z.object({
  websiteIds: z.array(z.string()).max(50).default([]), zones: z.array(z.enum(ZONES)).default([]), devices: z.array(z.enum(['all', 'desktop', 'mobile', 'tablet'])).default([]),
  daypart: z.array(z.string().regex(/^[0-6]-([01]\d|2[0-3])$/)).max(168).default([]), audienceId: z.string().optional(), freqCapPerDay: z.number().int().min(1).max(50).default(3),
});
const campaignZ = z.object({
  advertiserId: z.string(), name: z.string().min(1).max(160), goal: z.string().max(60).optional(),
  model: z.enum(['CPM', 'CPC', 'CPV', 'Flat', 'House']), rate: z.number().min(0).max(100000).default(0),
  budget: z.number().min(0).max(1e9).default(0), dailyCap: z.number().min(0).max(1e8).default(0), goalImpressions: z.number().int().min(0).max(1e10).default(0),
  startAt: z.coerce.date().optional(), endAt: z.coerce.date().optional(), pacing: z.enum(['even', 'asap', 'front']).default('even'),
  priority: z.enum(['sponsorship', 'standard', 'house']).default('standard'), targeting: targetingZ.default({}),
  channels: z.array(z.enum(['site', 'email', 'wa', 'sc', 'own_social', 'paid_social'])).default(['site']), creativeIds: z.array(z.string()).max(20).default([]),
  message: z.lazy(() => messageZ).optional(),
  social: z.object({ accountIds: z.array(z.string()).max(20).default([]), caption: z.string().max(2000).optional() }).optional(),
  paidSocial: z.lazy(() => paidSocialZ).optional(),
});
const paidSocialZ = z.object({ platform: z.enum(['meta', 'linkedin', 'google']), dailyBudget: z.number().min(100).max(1e7), countries: z.array(z.string().regex(/^[A-Z]{2}$/)).max(25).default(['IN']), cities: z.array(z.string().max(40)).max(50).default([]), ageMin: z.number().int().min(18).max(65).default(18), ageMax: z.number().int().min(18).max(65).default(65), genders: z.enum(['all', 'male', 'female']).default('all'), placements: z.array(z.enum(['facebook', 'instagram', 'audience_network', 'messenger'])).default([]), interests: z.array(z.string().max(40)).max(20).default([]), objective: z.enum(['OUTCOME_TRAFFIC', 'OUTCOME_AWARENESS', 'OUTCOME_LEADS', 'OUTCOME_ENGAGEMENT']).default('OUTCOME_TRAFFIC'), cta: z.enum(['LEARN_MORE', 'SIGN_UP', 'SHOP_NOW', 'APPLY_NOW', 'CONTACT_US', 'DOWNLOAD', 'BOOK_TRAVEL', 'GET_QUOTE']).default('LEARN_MORE'), primaryText: z.string().max(500).optional(), keywords: z.array(z.string().min(2).max(80)).max(50).default([]), headlines: z.array(z.string().max(30)).max(15).default([]), descriptions: z.array(z.string().max(90)).max(4).default([]), currency: z.string().regex(/^[A-Z]{3}$/).optional(), marginPct: z.number().min(0).max(300).optional(), specialCategory: z.enum(['EMPLOYMENT', 'HOUSING', 'CREDIT', 'ISSUES_ELECTIONS_POLITICS']).optional() });
const messageZ = z.object({ subject: z.string().max(150).optional(), preheader: z.string().max(150).optional(), text: z.string().max(1500).optional(), link: z.string().url().optional(), waTemplate: z.string().regex(/^[a-z0-9_]{1,512}$/).optional(), waLang: z.string().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/).optional(), waParams: z.array(z.string().max(1000)).max(10).optional(), waButtonParam: z.string().max(200).optional(), waHeader: z.enum(['media', 'none']).optional(), scTitle: z.string().max(120).optional(), scText: z.string().max(1000).optional() });
const creativeZ = z.object({
  advertiserId: z.string(), name: z.string().min(1).max(160), type: z.enum(['image', 'banner', 'video', 'native', 'html5']),
  assetUrl: z.string().url().optional(), width: z.number().int().positive().max(8000).optional(), height: z.number().int().positive().max(8000).optional(),
  durationSec: z.number().min(1).max(120).optional(), headline: z.string().max(90).optional(), body: z.string().max(200).optional(), cta: z.string().max(30).optional(),
  clickUrl: z.string().url().optional(),
});

export function adsRouters({ config, store, storageDir, mediaPublicBase, vault, paid = { get: async () => ({}) }, fetchImpl = fetch }) {
  const secret = crypto.createHmac('sha256', config.trackingSecret).update('sampbuzz-ads').digest('hex');
  const base = config.publicBaseUrl;
  const C = (n) => store.col(n);
  const canAds = (req) => hasAtLeast(req.user, req.workspaceId, 'manager') || can(req.user, req.workspaceId, 'manageAds');
  const mgr = (req) => hasAtLeast(req.user, req.workspaceId, 'manager');
  const kindOf = async (ws) => (await C('wsProfiles').findOne({ workspaceId: ws }))?.kind || 'network';
  const auditLog = (req, action, targetId, meta) => (store.audit ? store.audit({ workspaceId: req.workspaceId, userId: req.user?.id, action, targetId: S(targetId), meta }) : null);

  // ═══ Public ═══════════════════════════════════════════════════════════════
  const pub = express.Router();
  const serveLimit = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false });
  const eventLimit = rateLimit({ windowMs: 60_000, limit: 1200, standardHeaders: 'draft-7', legacyHeaders: false });
  pub.get('/ads/sb-ads.js', (_req, res) => res.set({ 'Cache-Control': 'public, max-age=900', 'Content-Type': 'application/javascript; charset=utf-8', 'Cross-Origin-Resource-Policy': 'cross-origin' }).sendFile(path.join(here, '..', '..', 'public', 'sb-ads.js')));

  async function countEvent(t, ev, site) {
    const now = new Date(), day = dayKey(now);
    const campaign = t.c ? await C('campaigns').findOne({ _id: t.c }) : null;
    let charge = chargeFor(campaign, ev);
    if (charge > 0) {
      const ok = await store.charge(t.a, charge);
      if (!ok) { charge = 0; await C('campaigns').update({ _id: t.c }, { status: 'paused', pauseReason: 'wallet_empty' }); }
    }
    if (campaign) {
      const upd = await store.incCampaign(t.c, { impressions: ev === 'imp' ? 1 : 0, clicks: ev === 'click' ? 1 : 0, completes: ev === 'complete' ? 1 : 0, spentMicros: charge }, day);
      if (upd && upd.budgetMicros && upd.spentMicros >= upd.budgetMicros && upd.status === 'live') await C('campaigns').update({ _id: t.c }, { status: 'ended', pauseReason: 'budget_spent' });
      if (upd && upd.goalImpressions && upd.priority === 'house' && upd.delivered?.impressions >= upd.goalImpressions && upd.status === 'live') await C('campaigns').update({ _id: t.c }, { status: 'ended', pauseReason: 'goal_reached' });
    }
    if (ev === 'imp') await store.freqInc([t.c && `f:${day}:${t.v}:${t.c}`, `f:${day}:${t.v}:zone:${t.s}:${t.z}`].filter(Boolean));
    await store.incDaily({ workspaceId: t.w, day, campaignId: t.c || null, creativeId: t.r, websiteId: t.s, zone: t.z }, { [DAILY_FIELD[ev]]: 1, spendMicros: charge }, { advertiserId: t.a, lastPath: t.p, lastAt: now });
    if (charge && site?.partnerId) {
      const p = await C('partners').findOne({ _id: site.partnerId });
      if (p?.status === 'active' && p.payout?.model === 'rev_share') await store.incPartner(p._id, { earnedMicros: Math.round(charge * Math.min(0.9, Number(p.payout.rate) || 0)) });
    }
  }

  // Shared ad decision for websites (browser script) and apps (server-to-server).
  async function serveFor({ site, pagePath, zonesOnPage, device, visitor, memberRef }) {
    const placement = matchPlacement(await C('placements').find({ websiteId: site._id }), pagePath);
    if (!placement) return { ads: [] };
    const ws = site.workspaceId, now = new Date(), day = dayKey(now);
    const campaigns = await C('campaigns').find({ workspaceId: ws, status: 'live' });
    const zones = placement.zones instanceof Map ? Object.fromEntries(placement.zones) : placement.zones || {};
    const crIds = [...new Set([...campaigns.flatMap((c) => c.creativeIds || []), ...Object.values(zones).flatMap((z) => z.fallbackCreativeIds || [])].map(String))];
    const creatives = crIds.length ? await C('creatives').find({ _id: { $in: crIds }, status: 'approved' }) : [];
    const advIds = [...new Set(creatives.map((c) => String(c.advertiserId)))];
    const advertisers = advIds.length ? await C('advertisers').find({ _id: { $in: advIds } }) : [];
    const fkeys = [...campaigns.map((c) => `f:${day}:${visitor}:${c._id}`), ...ZONES.map((z) => `f:${day}:${visitor}:zone:${site._id}:${z}`)];
    const raw = await store.freqGet(fkeys);
    const freq = {};
    for (const [k, n] of Object.entries(raw)) freq[k.split(':').slice(3).join(':')] = n;
    const audiencesOk = new Set();
    if (memberRef) {
      const audIds = [...new Set(campaigns.map((c) => c.targeting?.audienceId).filter(Boolean).map(String))];
      for (const a of audIds.length ? await C('audiences').find({ _id: { $in: audIds } }) : []) if (await store.memberIn(ws, a.query, memberRef)) audiencesOk.add(String(a._id));
    }
    const picks = decide({ placement, zonesOnPage, campaigns, creatives, advertisers, device, now, freq, audiencesOk, siteId: site._id });
    const abs = (u) => (!u ? null : /^https?:/.test(u) ? u : `${mediaPublicBase || base}${u}`);
    return {
      max: placement.maxAds,
      ads: picks.map((p) => {
        const token = signToken(secret, { w: S(ws), s: S(site._id), z: p.zone, c: p.campaign ? S(p.campaign._id) : null, r: S(p.creative._id), a: S(p.creative.advertiserId), v: visitor, p: pagePath });
        const cr = p.creative;
        return { zone: p.zone, overlay: OVERLAY.includes(p.zone), token, type: cr.type, src: abs(cr.assetUrl), width: cr.width, height: cr.height, duration: cr.durationSec || null,
          headline: cr.headline || '', body: cr.body || '', cta: cr.cta || '', advertiser: p.advertiser?.name || '', click: cr.clickUrl ? `${base}/api/v1/ads/c?t=${encodeURIComponent(token)}` : null,
          skip: p.skip, delay: p.delaySec, hold: p.durationSec, label: p.label };
      }),
    };
  }

  pub.get('/ads/serve', serveLimit, wrap(async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', Vary: 'Origin' });
    const site = await C('websites').findOne({ trackingKey: String(req.query.k || ''), adsEnabled: true });
    if (!site || site.kind === 'app') return res.status(404).json({ ads: [] });
    const origin = req.get('origin');
    if (origin) { if (!sameSite(origin, site.url)) return res.sendStatus(403); res.set('Access-Control-Allow-Origin', origin); }
    const ua = req.get('user-agent') || '';
    if (classifyRequest({ userAgent: ua }) !== 'human') return res.json({ ads: [] }); // never spend budget on bots
    const device = ['mobile', 'tablet', 'desktop'].includes(req.query.d) ? req.query.d : deviceCategory(ua);
    const memberRef = req.query.m ? verifyMemberRef(site.adsSecret, String(req.query.m)) : null;
    res.json(await serveFor({ site, pagePath: String(req.query.p || '/').slice(0, 300), zonesOnPage: String(req.query.z || '').split(',').filter((x) => SITE_ZONES.includes(x)), device, visitor: visitorHash(config.trackingSecret, req.ip, ua), memberRef }));
  }));

  // ── In-app ads (SampConnect): called by the app's SERVER with the app key, never from the phone ──
  // The app server knows the signed-in member, so it passes memberRef directly. Frequency caps use the
  // member (or a device id for signed-out users). Events are reported the same way.
  const appAuth = async (req) => {
    const key = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const site = await C('websites').findOne({ trackingKey: String(req.body?.k || ''), adsEnabled: true, kind: 'app' });
    if (!site?.adsSecret || !key || key.length !== site.adsSecret.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(site.adsSecret))) return null;
    return site;
  };
  const appZ = z.object({ k: z.string().max(60), screen: z.string().min(1).max(120), zones: z.array(z.enum(APP_ZONES)).min(1).max(4), device: z.enum(['mobile', 'tablet', 'desktop']).default('mobile'), memberRef: z.string().min(4).max(80).optional(), deviceId: z.string().min(6).max(120).optional() }).refine((b) => b.memberRef || b.deviceId, 'memberRef or deviceId is required');
  pub.post('/ads/app/serve', serveLimit, wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const site = await appAuth(req);
    if (!site) return res.status(401).json({ error: 'bad_app_key' });
    const b = appZ.safeParse(req.body);
    if (!b.success) return bad(res, b.error);
    const who = b.data.memberRef ? `m:${b.data.memberRef}` : `d:${b.data.deviceId}`;
    const visitor = crypto.createHmac('sha256', config.trackingSecret).update(`${S(site._id)}:${who}`).digest('base64url').slice(0, 22);
    res.json(await serveFor({ site, pagePath: `/${b.data.screen.replace(/^\/+/, '')}`, zonesOnPage: b.data.zones, device: b.data.device, visitor, memberRef: b.data.memberRef || null }));
  }));
  pub.post('/ads/app/e', eventLimit, wrap(async (req, res) => {
    const site = await appAuth(req);
    if (!site) return res.status(401).json({ error: 'bad_app_key' });
    const t = verifyToken(secret, req.body?.t);
    if (!t || S(t.s) !== S(site._id) || !EVENTS.concat('click').includes(req.body?.e)) return res.sendStatus(400);
    if (!(await store.once(`${String(req.body.t).split('.')[1]}:${req.body.e}`))) return res.sendStatus(204);
    await countEvent(t, req.body.e, site);
    res.sendStatus(204);
  }));

  pub.options('/ads/e', (req, res) => res.set({ 'Access-Control-Allow-Origin': req.get('origin') || '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }).sendStatus(204));
  pub.post('/ads/e', express.text({ type: '*/*', limit: '4kb' }), eventLimit, wrap(async (req, res) => {
    let b; try { b = JSON.parse(req.body); } catch { return res.sendStatus(400); }
    const t = verifyToken(secret, b?.t);
    if (!t || !EVENTS.includes(b.e)) return res.sendStatus(400);
    const site = await C('websites').findOne({ _id: t.s });
    const origin = req.get('origin');
    if (origin) { if (!site || !sameSite(origin, site.url)) return res.sendStatus(403); res.set('Access-Control-Allow-Origin', origin); }
    if (classifyRequest({ userAgent: req.get('user-agent') || '' }) !== 'human') return res.sendStatus(204);
    if (!(await store.once(`${b.t.split('.')[1]}:${b.e}`))) return res.sendStatus(204); // each event counts once per served ad
    await countEvent(t, b.e, site);
    res.sendStatus(204);
  }));

  pub.get('/ads/c', eventLimit, wrap(async (req, res) => {
    const t = verifyToken(secret, String(req.query.t || ''), 24 * 3600e3);
    if (!t) return res.status(404).type('text/plain').send('This ad link has expired.');
    const cr = await C('creatives').findOne({ _id: t.r });
    const dest = safeHttpUrl(cr?.clickUrl);
    if (!dest) return res.status(404).type('text/plain').send('This ad link is not available.');
    const traffic = classifyRequest({ method: req.method, userAgent: req.get('user-agent') || '', purpose: req.get('purpose') || req.get('sec-purpose') || '' });
    if (traffic === 'human' && (await store.once(`${String(req.query.t).split('.')[1]}:click`))) await countEvent(t, 'click', await C('websites').findOne({ _id: t.s })).catch(() => {});
    res.set('Cache-Control', 'no-store').redirect(302, dest);
  }));

  // Partner tracking links: /api/v1/ads/go/:code?pcid=<partner's own click id>
  pub.get('/ads/go/:code', eventLimit, wrap(async (req, res) => {
    const link = await C('links').findOne({ code: req.params.code });
    const dest = safeHttpUrl(link?.destination);
    if (!dest) return res.status(404).type('text/plain').send('This link is not active.');
    const partner = await C('partners').findOne({ _id: link.partnerId });
    const u = new URL(dest);
    if (partner?.status === 'active') {
      const ua = req.get('user-agent') || '', visitor = visitorHash(config.trackingSecret, req.ip, ua), day = dayKey(new Date());
      const fk = `pc:${day}:${visitor}:${link.partnerId}`;
      const v = clickVerdict({ traffic: classifyRequest({ method: req.method, userAgent: ua, purpose: req.get('sec-purpose') || '' }), clicksToday: (await store.freqGet([fk]))[fk] });
      const clickId = newCode(16);
      await C('clicks').create({ workspaceId: link.workspaceId, clickId, partnerId: link.partnerId, linkId: link._id, campaignId: link.campaignId, sub: link.sub, partnerClickId: String(req.query.pcid || '').slice(0, 100) || undefined, visitor, valid: v.valid, reason: v.reason });
      await store.freqInc([fk]);
      const p = await store.incPartner(link.partnerId, { clicks: 1, invalid: v.valid ? 0 : 1 });
      if (p && shouldAutoPause(p.stats)) await C('partners').update({ _id: link.partnerId }, { status: 'auto_paused' });
      if (v.valid) u.searchParams.set('sb_click', clickId);
    }
    res.set('Cache-Control', 'no-store').redirect(302, u.toString());
  }));

  // Conversion pixel on the advertiser's site: /api/v1/ads/conv?cid=<sb_click>&k=<site key>
  pub.get('/ads/conv', eventLimit, wrap(async (req, res) => {
    const gif = () => res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'image/gif' }).send(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
    const site = await C('websites').findOne({ trackingKey: String(req.query.k || '') });
    const click = site && (await C('clicks').findOne({ clickId: String(req.query.cid || ''), workspaceId: site.workspaceId }));
    if (!click || !click.valid || click.convertedAt) return gif();
    const v = conversionVerdict({ msSinceClick: Date.now() - new Date(click.createdAt).getTime() });
    const partner = await C('partners').findOne({ _id: click.partnerId });
    const payout = v.valid && ['CPA', 'CPL'].includes(partner?.payout?.model) ? toMicros(partner.payout.rate) : 0;
    await C('clicks').update({ clickId: click.clickId }, { convertedAt: new Date(), payoutMicros: payout, ...(v.valid ? {} : { valid: false, reason: v.reason }) });
    if (v.valid) {
      await store.incPartner(click.partnerId, { conversions: 1, earnedMicros: payout });
      const pb = safeHttpUrl(partner?.postbackUrl);
      if (pb && pb.startsWith('https://') && click.partnerClickId) {
        const url = pb.replace('{click_id}', encodeURIComponent(click.partnerClickId)).replace('{payout}', toRupees(payout)).replace('{status}', 'approved');
        fetch(url, { method: 'GET', signal: AbortSignal.timeout(5000) }).catch(() => {});
      }
    }
    gif();
  }));

  // ═══ Agency admin (workspace) ══════════════════════════════════════════════
  // One-click unsubscribe (link + List-Unsubscribe-Post). Turns off that channel for the member.
  const unsub = async (req) => {
    const t = readUnsubToken(config.trackingSecret, req.params.token);
    if (!t || !['email', 'wa'].includes(t.channel)) return false;
    const m = await C('members').findOne({ workspaceId: t.workspaceId, source: t.source, memberRef: t.memberRef });
    if (m) await C('members').update({ _id: m._id }, { consent: { ...m.consent, [t.channel === 'wa' ? 'whatsapp' : 'email']: false } });
    return true;
  };
  const page = (msg) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Unsubscribe</title><body style="font-family:Arial,sans-serif;display:grid;place-items:center;min-height:90vh;color:#0f172a"><div style="max-width:420px;text-align:center"><h2>${msg}</h2><p style="color:#64748b">You will still get survey invitations you signed up for. You can turn offers back on from your panel profile.</p></div>`;
  pub.get('/u/:token', wrap(async (req, res) => res.type('html').send(page((await unsub(req)) ? 'You are unsubscribed from offers.' : 'This link is not valid.'))));
  pub.post('/u/:token', wrap(async (req, res) => res.status((await unsub(req)) ? 200 : 400).json({ ok: true })));
  // WhatsApp Cloud API webhook: verification handshake + delivery status updates.
  pub.get('/webhooks/whatsapp', (req, res) => {
    const tok = currentEnv().WHATSAPP_VERIFY_TOKEN;
    if (tok && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === tok) return res.type('text').send(String(req.query['hub.challenge'] || ''));
    res.sendStatus(403);
  });
  pub.post('/webhooks/whatsapp', wrap(async (req, res) => {
    if (!verifyMetaSignature(currentEnv().WHATSAPP_APP_SECRET, req.rawBody, req.get('x-hub-signature-256'))) return res.sendStatus(401);
    const rank = { sent: 1, delivered: 2, read: 3, failed: 9 };
    for (const e of req.body?.entry || []) for (const ch of e.changes || []) for (const st of ch.value?.statuses || []) {
      const row = await C('sends').findOne({ providerId: st.id });
      if (!row || !rank[st.status] || (rank[row.status] || 0) >= rank[st.status]) continue;
      await C('sends').update({ _id: row._id }, { status: st.status, ...(st.status === 'failed' ? { error: st.errors?.[0]?.title || 'failed', costMicros: 0 } : {}) });
      if (st.status === 'failed' && row.costMicros) await store.credit(row.advertiserId, row.costMicros); // undelivered messages are refunded
    }
    res.sendStatus(200);
  }));

  // ── MADP → SampBuzz: panel members (T2O, MFR, MHO) pushed automatically (key from Connect apps → MADP) ──
  pub.post('/madp/members', express.json({ limit: '8mb' }), wrap(async (req, res) => {
    const want = currentEnv().MADP_INBOUND_KEY || '';
    const got = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!want || got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return res.status(401).json({ error: 'bad_key' });
    const net = await C('wsProfiles').findOne({ kind: 'network' });
    if (!net) return res.status(409).json({ error: 'no_network_workspace', message: 'Mark the Frequent Research workspace as "Panel network" in Connect apps → This workspace.' });
    const s = z.object({ members: z.array(memberZ).max(5000) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    if (s.data.members.some((m) => ['own', 'scnet'].includes(m.source))) return bad(res, new Error('MADP sends panel members only (t2o, mfr, mhoh, mhop, mhoc)'));
    let r; try { r = await importMembers(net.workspaceId, s.data.members); } catch (e) { if (e.status) return res.status(e.status).json({ error: 'validation_failed', message: e.message }); throw e; }
    const st = await getSettings(net.workspaceId);
    await C('settings').update({ _id: st._id }, { madpSync: { at: new Date(), imported: r.imported, removed: r.removed } });
    res.json(r);
  }));

  // ── SampConnect → SampBuzz (server-to-server, key from Connect apps → SampConnect) ──
  // Members of a client company's SampConnect workspace go to that company's SampBuzz workspace as "own".
  // Every SampConnect user is also part of the SampConnect network (business decision, Jan 2027), so a basic
  // copy goes to the panel-network workspace as "scnet" — unless the member turned offers off or sent
  // network:false. SampConnect's sign-up terms must say this. Panel members themselves come from MADP.
  const scAuth = (req) => { const want = currentEnv().SAMPCONNECT_INBOUND_KEY || ''; const got = String(req.get('authorization') || '').replace(/^Bearer\s+/i, ''); return !!want && got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)); };
  const BASIC = ['c.gender', 'c.age', 'c.country', 'c.state', 'c.city', 'c.pin'];
  const scMemberZ = z.object({ memberRef: z.string().min(4).max(80), attrs: z.record(z.union([z.string().max(100), z.number(), z.array(z.string().max(100)).max(50)])).default({}), consent: z.object({ offers: z.boolean(), sc: z.boolean().optional(), email: z.boolean().optional(), whatsapp: z.boolean().optional(), network: z.boolean().optional() }), deleted: z.boolean().optional() });
  pub.post('/sc/members', express.json({ limit: '4mb' }), wrap(async (req, res) => {
    if (!scAuth(req)) return res.status(401).json({ error: 'bad_key' });
    const b = z.object({ scWorkspaceId: z.string().min(1).max(80), members: z.array(scMemberZ).max(5000) }).safeParse(req.body);
    if (!b.success) return bad(res, b.error);
    const prof = await C('wsProfiles').findOne({ scWorkspaceId: b.data.scWorkspaceId });
    const net = await C('wsProfiles').findOne({ kind: 'network' });
    const own = [], shared = [], gone = [];
    let rows; try { rows = b.data.members.map((m) => ({ ...m, attrs: normaliseAttrs(m.attrs) })); } catch (e) { return bad(res, e); }
    for (const m of rows) {
      if (m.deleted) { gone.push(m.memberRef); continue; }
      const base = { memberRef: m.memberRef, consent: { offers: m.consent.offers, sc: !!m.consent.sc, email: false, whatsapp: false }, reach: { sc: true } };
      if (prof?.kind === 'sc_client') own.push({ ...base, source: 'own', attrs: m.attrs });
      const basic = Object.fromEntries(Object.entries(m.attrs).filter(([k]) => BASIC.map((x) => x.replace('.', '_')).includes(k)));
      if (net && m.consent.offers && m.consent.network !== false) shared.push({ ...base, source: 'scnet', attrs: basic });
      else if (net) gone.push(`net:${m.memberRef}`);
    }
    if (own.length) await store.upsertMembers(prof.workspaceId, own);
    if (shared.length) await store.upsertMembers(net.workspaceId, shared);
    for (const g of gone) {
      if (g.startsWith('net:')) { if (net) await C('members').remove({ workspaceId: net.workspaceId, source: 'scnet', memberRef: g.slice(4) }); continue; }
      if (prof) await C('members').remove({ workspaceId: prof.workspaceId, source: 'own', memberRef: g });
      if (net) await C('members').remove({ workspaceId: net.workspaceId, source: 'scnet', memberRef: g });
    }
    res.json({ own: own.length, network: shared.length, removed: gone.filter((g) => !g.startsWith('net:')).length, linked: prof?.kind === 'sc_client' });
  }));
  // Delivery receipts and opt-outs for SampConnect sponsored messages.
  pub.post('/webhooks/sampconnect', wrap(async (req, res) => {
    if (!scAuth(req)) return res.status(401).json({ error: 'bad_key' });
    const rank = { sent: 1, delivered: 2, read: 3, failed: 9 };
    for (const st of (req.body?.statuses || []).slice(0, 1000)) {
      const row = await C('sends').findOne({ providerId: String(st.id || ''), channel: 'sc' });
      if (!row || !rank[st.status] || (rank[row.status] || 0) >= rank[st.status]) continue;
      await C('sends').update({ _id: row._id }, { status: st.status, ...(st.status === 'failed' ? { costMicros: 0, error: String(st.error || 'failed').slice(0, 200) } : {}) });
      if (st.status === 'failed' && row.costMicros) await store.credit(row.advertiserId, row.costMicros);
    }
    for (const ref of (req.body?.optOuts || []).slice(0, 1000)) for (const m of await C('members').find({ memberRef: String(ref) })) await C('members').update({ _id: m._id }, { consent: { ...m.consent, sc: false } });
    res.sendStatus(200);
  }));

  // ── Client portal: connect the client's own social pages (official OAuth) ──
  const portalRedirect = (provider) => `${base}/api/v1/portal-oauth/callback/${provider}`;
  pub.get('/portal-oauth/callback/:provider', wrap(async (req, res) => {
    const back = (q) => res.redirect(302, `${config.appBaseUrl}/?${new URLSearchParams(q)}`);
    const st = await C('oauthStates').findOne({ state: String(req.query.state || ''), provider: req.params.provider });
    if (!st || new Date(st.expiresAt) < new Date()) return back({ social_error: 'expired' });
    if (req.query.error) { await C('oauthStates').remove({ _id: st._id }); return back({ social_error: String(req.query.error).slice(0, 60) }); }
    try {
      const tokens = await exchangeCode(st.provider, { code: String(req.query.code || ''), redirectUri: portalRedirect(st.provider), codeVerifier: st.codeVerifier, fetchImpl });
      const found = st.provider === 'meta' ? await discoverMetaAccounts(tokens.accessToken, fetchImpl) : (await new LinkedInConnector({ ...tokens, fetchImpl }).getAccounts()).map((a) => ({ ...a, platform: 'linkedin' }));
      // Page tokens stay encrypted; only names go back to the browser.
      await C('oauthStates').update({ _id: st._id }, { cipher: vault.encrypt(JSON.stringify({ tokens, found })), discovered: found.map(({ pageToken, ...a }) => a), codeVerifier: null });
      back({ social_pick: st.state });
    } catch (e) { back({ social_error: e.code || 'exchange_failed' }); }
  }));

  const admin = express.Router();
  admin.use('/ads', (req, res, next) => (canAds(req) ? next() : res.status(403).json({ error: 'missing_permission_manageAds' })));
  const W = (req, extra = {}) => ({ workspaceId: req.workspaceId, ...extra });
  const own = async (name, req, id) => { const d = await C(name).findOne(W(req, { _id: id })); if (!d) { const e = new Error('not_found'); e.status = 404; throw e; } return d; };

  admin.get('/ads/meta', (_req, res) => res.json({ zones: ZONES, siteZones: SITE_ZONES, appZones: APP_ZONES, zoneFormats: ZONE_FORMATS, overlay: OVERLAY, skipModes: SKIP_MODES, sources: SOURCES }));

  // Advertisers, wallet, portal invites
  admin.get('/ads/advertisers', wrap(async (req, res) => res.json((await C('advertisers').find(W(req), { sort: { name: 1 } })).map(money))));
  admin.post('/ads/advertisers', wrap(async (req, res) => {
    const s = z.object({ name: z.string().min(1).max(120), industry: z.string().max(60).optional(), category: z.string().max(40).optional(), house: z.boolean().default(false), billingEmail: z.string().email().optional(), gstin: z.string().regex(/^\d{2}[A-Z0-9]{13}$/).optional(), billingAddress: z.string().max(300).optional(), defaultModel: z.enum(['CPM', 'CPC', 'CPV', 'Flat']).default('CPM'), plan: z.enum(['free', 'basic', 'pro']).default('free'), trusted: z.boolean().default(false) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const settings = await C('settings').findOne(W(req));
    const a = await C('advertisers').create(W(req, { ...s.data, walletMicros: 0, status: s.data.house ? 'active' : 'onboarding', freeTrialLeft: settings?.freeTrialImpressions ?? 10000 }));
    await auditLog(req, 'ads.advertiser.create', a._id);
    res.status(201).json(money(a));
  }));
  admin.patch('/ads/advertisers/:id', wrap(async (req, res) => {
    await own('advertisers', req, req.params.id);
    const s = z.object({ name: z.string().min(1).max(120).optional(), industry: z.string().max(60).optional(), category: z.string().max(40).optional(), billingEmail: z.string().email().optional(), gstin: z.string().regex(/^\d{2}[A-Z0-9]{13}$/).optional(), billingAddress: z.string().max(300).optional(), plan: z.enum(['free', 'basic', 'pro']).optional(), trusted: z.boolean().optional(), status: z.enum(['onboarding', 'active', 'suspended']).optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    res.json(money(await C('advertisers').update(W(req, { _id: req.params.id }), s.data)));
  }));
  admin.post('/ads/advertisers/:id/funds', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const s = z.object({ amount: z.number().positive().max(1e8), note: z.string().max(200).optional(), reference: z.string().max(80).optional(), kind: z.enum(['credit', 'refund', 'adjust']).default('credit') }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const a = await own('advertisers', req, req.params.id);
    if (a.house) return res.status(400).json({ error: 'house_brands_have_no_wallet' });
    const micros = toMicros(s.data.amount);
    const upd = await store.credit(a._id, micros);
    if (a.status === 'onboarding') await C('advertisers').update({ _id: a._id }, { status: 'active' });
    await C('walletTx').create(W(req, { advertiserId: a._id, kind: s.data.kind, amountMicros: micros, note: s.data.note, reference: s.data.reference, createdBy: req.user.id }));
    // Campaigns paused for an empty wallet resume automatically.
    for (const c of await C('campaigns').find(W(req, { advertiserId: a._id, status: 'paused', pauseReason: 'wallet_empty' }))) await C('campaigns').update({ _id: c._id }, { status: 'live', pauseReason: null });
    await auditLog(req, 'ads.wallet.credit', a._id, { amountMicros: micros, reference: s.data.reference });
    res.json(money(upd));
  }));
  admin.get('/ads/advertisers/:id/wallet', wrap(async (req, res) => { await own('advertisers', req, req.params.id); res.json(await C('walletTx').find(W(req, { advertiserId: req.params.id }), { sort: { createdAt: -1 }, limit: 200 })); }));
  admin.post('/ads/advertisers/:id/invite', wrap(async (req, res) => {
    const s = z.object({ email: z.string().email(), role: z.enum(['owner', 'viewer']).default('owner') }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const a = await own('advertisers', req, req.params.id);
    const email = s.data.email.toLowerCase();
    const ex = await C('advUsers').findOne({ advertiserId: a._id, email });
    const u = ex || (await C('advUsers').create(W(req, { advertiserId: a._id, email, role: s.data.role })));
    await auditLog(req, 'ads.portal.invite', a._id, { email });
    res.status(ex ? 200 : 201).json({ ...u, portalUrl: `${config.appBaseUrl}/portal` }); // the client signs in with SampGuard using this email
  }));

  // Creatives & review
  admin.get('/ads/creatives', wrap(async (req, res) => res.json(await C('creatives').find(W(req, req.query.status ? { status: req.query.status } : {}), { sort: { createdAt: -1 }, limit: 500 }))));
  admin.post('/ads/creatives', wrap(async (req, res) => {
    const s = creativeZ.extend({ dataUrl: z.string().max(12_000_000).optional(), source: z.enum(['agency', 'design_editor']).default('agency') }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    await own('advertisers', req, s.data.advertiserId);
    let assetUrl = s.data.assetUrl;
    if (s.data.dataUrl) { try { assetUrl = await saveDataUrl(s.data.dataUrl); } catch (e) { return bad(res, e); } }
    const { dataUrl, ...rest } = s.data;
    res.status(201).json(await C('creatives').create(W(req, { ...rest, assetUrl, status: 'pending' })));
  }));
  admin.post('/ads/creatives/:id/review', wrap(async (req, res) => {
    const s = z.object({ decision: z.enum(['approved', 'rejected']), reason: z.string().max(300).optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    if (s.data.decision === 'rejected' && !s.data.reason) return bad(res, new Error('A reason is required when rejecting'));
    await own('creatives', req, req.params.id);
    const cr = await C('creatives').update(W(req, { _id: req.params.id }), { status: s.data.decision, rejectReason: s.data.reason || null, reviewedBy: req.user.id, reviewedAt: new Date() });
    await auditLog(req, `ads.creative.${s.data.decision}`, cr._id);
    res.json(cr);
  }));

  // Campaigns
  const toCampaignDoc = (d) => ({ advertiserId: d.advertiserId, name: d.name, goal: d.goal, model: d.model, rate: d.rate, budgetMicros: toMicros(d.budget), dailyCapMicros: toMicros(d.dailyCap), goalImpressions: d.goalImpressions, startAt: d.startAt, endAt: d.endAt, pacing: d.pacing, priority: d.model === 'House' ? 'house' : d.priority, targeting: d.targeting, channels: d.channels, creativeIds: d.creativeIds, ...(d.message ? { message: d.message } : {}), ...(d.social ? { social: d.social } : {}), ...(d.paidSocial ? { paidSocial: d.paidSocial } : {}) });
  admin.get('/ads/campaigns', wrap(async (req, res) => res.json(await C('campaigns').find(W(req, { ...(req.query.status ? { status: req.query.status } : {}), ...(req.query.advertiserId ? { advertiserId: req.query.advertiserId } : {}) }), { sort: { createdAt: -1 }, limit: 500 }))));
  admin.post('/ads/campaigns', wrap(async (req, res) => {
    const s = campaignZ.safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const adv = await own('advertisers', req, s.data.advertiserId);
    if (s.data.model === 'House' && !adv.house) return res.status(400).json({ error: 'house_model_is_for_own_brands' });
    if (s.data.endAt && s.data.startAt && s.data.endAt <= s.data.startAt) return bad(res, new Error('endAt must be after startAt'));
    const c = await C('campaigns').create(W(req, { ...toCampaignDoc(s.data), status: 'draft', source: 'agency', createdBy: req.user.id, delivered: { impressions: 0, clicks: 0, completes: 0 }, spentMicros: 0 }));
    await auditLog(req, 'ads.campaign.create', c._id);
    res.status(201).json(c);
  }));
  admin.patch('/ads/campaigns/:id', wrap(async (req, res) => {
    const c = await own('campaigns', req, req.params.id);
    if (!['draft', 'paused', 'pending_review'].includes(c.status)) return res.status(409).json({ error: 'pause_before_editing' });
    const s = campaignZ.partial().safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const d = { ...s.data };
    const patch = toCampaignDoc({ ...c, budget: toRupees(c.budgetMicros), dailyCap: toRupees(c.dailyCapMicros), ...d });
    res.json(await C('campaigns').update(W(req, { _id: c._id }), patch));
  }));
  const FLOW = { draft: ['pending_review'], pending_review: ['live', 'rejected', 'draft'], live: ['paused', 'ended'], paused: ['live', 'ended'], rejected: ['draft'], ended: [] };
  admin.post('/ads/campaigns/:id/status', wrap(async (req, res) => {
    const s = z.object({ to: z.enum(['pending_review', 'live', 'paused', 'ended', 'rejected', 'draft']), reason: z.string().max(300).optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const c = await own('campaigns', req, req.params.id);
    if (!FLOW[c.status]?.includes(s.data.to)) return res.status(409).json({ error: `cannot_go_from_${c.status}_to_${s.data.to}` });
    if (['live', 'rejected'].includes(s.data.to) && c.status === 'pending_review' && !mgr(req)) return res.status(403).json({ error: 'manager_approval_required' });
    if (s.data.to === 'live') {
      const crs = await C('creatives').find({ _id: { $in: (c.creativeIds || []).map(String) }, status: 'approved' });
      if (!crs.length) return res.status(409).json({ error: 'needs_an_approved_creative' });
      const adv = await C('advertisers').findOne({ _id: c.advertiserId });
      if (!adv.house && c.model !== 'House' && !(adv.walletMicros > 0)) return res.status(409).json({ error: 'wallet_empty' });
    }
    if (s.data.to === 'rejected' && !s.data.reason) return bad(res, new Error('A reason is required when rejecting'));
    const upd = await C('campaigns').update(W(req, { _id: c._id }), { status: s.data.to, pauseReason: s.data.to === 'paused' ? 'manual' : null, rejectReason: s.data.to === 'rejected' ? s.data.reason : c.rejectReason, ...(s.data.to === 'live' && c.status === 'pending_review' ? { approvedBy: req.user.id } : {}) });
    await auditLog(req, `ads.campaign.${s.data.to}`, c._id);
    res.json(upd);
  }));

  // Websites: enable ads and get the embed code
  admin.get('/ads/websites', wrap(async (req, res) => res.json((await C('websites').find(W(req))).map((w) => ({ _id: w._id, name: w.name, url: w.url, kind: w.kind || 'site', adsEnabled: !!w.adsEnabled, trackingKey: w.adsEnabled ? w.trackingKey : undefined, partnerId: w.partnerId })))));
  admin.post('/ads/websites/:id/enable', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const site = await own('websites', req, req.params.id);
    const patch = { adsEnabled: true };
    if (!site.trackingKey) patch.trackingKey = 'trk_' + newCode(20);
    const freshSecret = !site.adsSecret;
    if (freshSecret) patch.adsSecret = crypto.randomBytes(32).toString('base64url');
    const upd = await C('websites').update(W(req, { _id: site._id }), patch);
    await auditLog(req, 'ads.website.enable', site._id);
    res.json({
      websiteId: upd._id, trackingKey: upd.trackingKey,
      embed: `<script async src="${base}/api/v1/ads/sb-ads.js" data-key="${upd.trackingKey}"></script>`,
      slot: '<div data-sampbuzz-zone="inline1"></div>',
      memberSecret: freshSecret ? upd.adsSecret : undefined, // shown once — keep it on your website's server only
    });
  }));
  // Add an app (e.g. SampConnect) as an ad property. The app key is shown once: it goes on the app's server only.
  admin.post('/ads/apps', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const b = z.object({ name: z.string().min(1).max(80), url: z.string().url(), organizationId: z.string().min(1) }).safeParse(req.body);
    if (!b.success) return bad(res, b.error);
    const key = crypto.randomBytes(32).toString('base64url');
    const app = await C('websites').create(W(req, { organizationId: b.data.organizationId, name: b.data.name, url: b.data.url, technology: 'app', kind: 'app', adsEnabled: true, trackingKey: 'app_' + newCode(20), adsSecret: key }));
    await auditLog(req, 'ads.app.create', app._id);
    res.status(201).json({ websiteId: app._id, trackingKey: app.trackingKey, appKey: key, serveUrl: `${base}/api/v1/ads/app/serve`, eventsUrl: `${base}/api/v1/ads/app/e` });
  }));
  admin.post('/ads/websites/:id/disable', wrap(async (req, res) => { if (!mgr(req)) return res.status(403).json({ error: 'manager_only' }); await own('websites', req, req.params.id); res.json(await C('websites').update(W(req, { _id: req.params.id }), { adsEnabled: false })); }));

  // Placements (page + position + rules)
  admin.get('/ads/placements', wrap(async (req, res) => res.json(await C('placements').find(W(req, req.query.websiteId ? { websiteId: req.query.websiteId } : {})))));
  admin.put('/ads/placements', wrap(async (req, res) => {
    const s = placementZ.safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    await own('websites', req, s.data.websiteId);
    for (const [zk, zv] of Object.entries(s.data.zones)) {
      const bad1 = zv.formats.find((f) => !ZONE_FORMATS[zk].includes(f));
      if (bad1) return bad(res, new Error(`${bad1} is not allowed in ${zk}`));
    }
    const ex = await C('placements').findOne(W(req, { websiteId: s.data.websiteId, page: s.data.page }));
    const doc = ex ? await C('placements').update({ _id: ex._id }, s.data) : await C('placements').create(W(req, s.data));
    await auditLog(req, 'ads.placement.save', doc._id, { page: s.data.page });
    res.status(ex ? 200 : 201).json(doc);
  }));
  admin.delete('/ads/placements/:id', wrap(async (req, res) => { await own('placements', req, req.params.id); await C('placements').remove(W(req, { _id: req.params.id })); res.sendStatus(204); }));

  // Reports
  const report = async (filter) => {
    const rows = await C('daily').find(filter, { limit: 50000 });
    const sum = (arr) => arr.reduce((a, r) => { for (const k of ['impressions', 'views', 'clicks', 'q25', 'q50', 'q75', 'completes', 'skips', 'closes', 'spendMicros']) a[k] = (a[k] || 0) + (r[k] || 0); return a; }, {});
    const group = (k) => Object.entries(rows.reduce((m, r) => ((m[S(r[k]) || 'house'] = m[S(r[k]) || 'house'] || []).push(r), m), {})).map(([key, rs]) => ({ key, ...sum(rs) }));
    const t = sum(rows);
    return { totals: { ...t, ctr: t.impressions ? t.clicks / t.impressions : 0, completionRate: t.q25 || t.completes ? (t.completes || 0) / Math.max(1, (t.completes || 0) + (t.skips || 0)) : null, spendRupees: toRupees(t.spendMicros) }, byCampaign: group('campaignId'), byZone: group('zone'), byWebsite: group('websiteId'), byDay: group('day') };
  };
  const range = (req) => ({ day: { $gte: String(req.query.from || dayKey(new Date(Date.now() - 30 * 864e5))), $lte: String(req.query.to || dayKey(new Date())) } });
  admin.get('/ads/reports', wrap(async (req, res) => res.json(await report(W(req, { ...range(req), ...(req.query.advertiserId ? { advertiserId: req.query.advertiserId } : {}), ...(req.query.campaignId ? { campaignId: req.query.campaignId } : {}) })))));

  // Audiences
  admin.get('/ads/audiences/catalog', wrap(async (req, res) => { const k = await kindOf(req.workspaceId); res.json({ kind: k, sources: sourcesFor(false, k), catalog: catalogFor(false, k), ...catalogInfo }); }));
  admin.get('/ads/audiences/options/:id', (req, res) => { const r = searchOptions(req.params.id, req.query.q, req.query.parent); return r ? res.json(r) : res.status(404).json({ error: 'not_a_list_attribute' }); });
  admin.post('/ads/audiences/count', wrap(async (req, res) => {
    let q; try { q = validateQuery(req.body?.query, { allowed: allowedSources(await kindOf(req.workspaceId)) }); } catch (e) { return bad(res, e); }
    const raw = await store.countAudience(req.workspaceId, q);
    res.json({ ...raw, advertiserView: publicCount(raw, q), sensitive: q.sensitive });
  }));
  admin.get('/ads/audiences', wrap(async (req, res) => res.json(await C('audiences').find(W(req), { sort: { createdAt: -1 } }))));
  admin.post('/ads/audiences', wrap(async (req, res) => {
    let q; try { q = validateQuery(req.body?.query, { allowed: allowedSources(await kindOf(req.workspaceId)) }); } catch (e) { return bad(res, e); }
    const name = String(req.body?.name || '').trim().slice(0, 120);
    if (!name) return bad(res, new Error('name required'));
    const raw = await store.countAudience(req.workspaceId, q);
    res.status(201).json(await C('audiences').create(W(req, { name, query: q, sensitive: q.sensitive, size: raw.total, reach: { web: raw.web, email: raw.email, wa: raw.wa }, countedAt: new Date(), createdBy: req.user.id })));
  }));
  // Member profile sync from MADP (opaque ids + profile answers + consent only).
  const memberZ = z.object({ source: z.enum(Object.keys(SOURCES)), memberRef: z.string().min(4).max(80), deleted: z.boolean().optional(), email: z.string().email().max(200).optional(), phone: z.string().regex(/^\+?[1-9]\d{7,14}$/).optional(), attrs: z.record(z.union([z.string().max(100), z.number(), z.array(z.string().max(100)).max(50)])).default({}), consent: z.object({ offers: z.boolean(), email: z.boolean().optional(), whatsapp: z.boolean().optional(), health: z.boolean().optional(), sc: z.boolean().optional() }), reach: z.object({ web: z.boolean().optional(), email: z.boolean().optional(), wa: z.boolean().optional(), sc: z.boolean().optional() }).default({}) });
  // Member import, shared by the admin upload and MADP's automatic sync. Email/phone are kept only for members
  // who opted in to that channel, encrypted, and never shown again; withdrawing consent erases them.
  async function importMembers(ws, list) {
    const okSrc = allowedSources(await kindOf(ws)).concat('own');
    if (list.some((m) => !okSrc.includes(m.source))) { const e = new Error('A SampConnect client workspace can only import its own members (source "own")'); e.status = 400; throw e; }
    if (list.some((m) => m.email || m.phone) && !vault) { const e = new Error('vault_not_configured'); e.status = 409; throw e; }
    const gone = list.filter((m) => m.deleted);
    for (const m of gone) await C('members').remove({ workspaceId: ws, source: m.source, memberRef: m.memberRef });
    const rows = list.filter((m) => !m.deleted).map(({ email, phone, deleted, ...m }) => {
      const contact = {
        email: m.consent.email && email ? vault.encrypt(email.toLowerCase()) : '',
        phone: m.consent.whatsapp && phone ? vault.encrypt(phone.replace(/[^\d+]/g, '')) : '',
      };
      return { ...m, attrs: normaliseAttrs(m.attrs), contact, reach: { ...m.reach, email: !!contact.email || !!m.reach?.email && !!m.consent.email, wa: !!contact.phone || !!m.reach?.wa && !!m.consent.whatsapp } };
    });
    const n = rows.length ? await store.upsertMembers(ws, rows) : 0;
    return { imported: n, removed: gone.length };
  }
  admin.post('/ads/audiences/members/import', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const s = z.array(memberZ).max(5000).safeParse(req.body?.members);
    if (!s.success) return bad(res, s.error);
    let r; try { r = await importMembers(req.workspaceId, s.data); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.status === 409 ? e.message : 'validation_failed', message: e.message }); throw e; }
    await auditLog(req, 'ads.members.import', null, { count: r.imported });
    res.json(r);
  }));
  admin.get('/ads/audiences/sync-status', wrap(async (req, res) => { const st = await getSettings(req.workspaceId); res.json({ madp: st.madpSync || null, members: await C('members').count({ workspaceId: req.workspaceId }) }); }));

  // Partners
  admin.get('/ads/partners', wrap(async (req, res) => res.json(await C('partners').find(W(req), { sort: { createdAt: -1 } }))));
  admin.post('/ads/partners', wrap(async (req, res) => {
    const s = z.object({ name: z.string().min(1).max(120), type: z.enum(['publisher', 'affiliate', 'vendor']), payout: z.object({ model: z.enum(['rev_share', 'CPA', 'CPL', 'CPC']), rate: z.number().min(0).max(100000) }), website: z.string().url().optional(), postbackUrl: z.string().url().optional(), contactEmail: z.string().email().optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    if (s.data.payout.model === 'rev_share' && s.data.payout.rate > 0.9) return bad(res, new Error('revenue share is a fraction, at most 0.9'));
    res.status(201).json(await C('partners').create(W(req, { ...s.data, status: 'pending', stats: { clicks: 0, invalid: 0, conversions: 0, earnedMicros: 0 } })));
  }));
  admin.patch('/ads/partners/:id', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const s = z.object({ showToClients: z.boolean() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    await own('partners', req, req.params.id);
    res.json(await C('partners').update(W(req, { _id: req.params.id }), s.data));
  }));
  admin.post('/ads/partners/:id/status', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const s = z.object({ to: z.enum(['active', 'paused']) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    await own('partners', req, req.params.id);
    await auditLog(req, `ads.partner.${s.data.to}`, req.params.id);
    res.json(await C('partners').update(W(req, { _id: req.params.id }), { status: s.data.to }));
  }));
  admin.post('/ads/partners/:id/links', wrap(async (req, res) => {
    const s = z.object({ destination: z.string().url(), campaignId: z.string().optional(), sub: z.string().max(80).optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const p = await own('partners', req, req.params.id);
    if (p.type === 'publisher') return bad(res, new Error('publishers use the ad code, not tracking links'));
    const code = newCode(8);
    const l = await C('links').create(W(req, { code, partnerId: p._id, campaignId: s.data.campaignId, destination: s.data.destination, sub: s.data.sub }));
    res.status(201).json({ ...l, url: `${base}/api/v1/ads/go/${code}` });
  }));
  admin.get('/ads/partners/:id/clicks', wrap(async (req, res) => { await own('partners', req, req.params.id); res.json(await C('clicks').find(W(req, { partnerId: req.params.id }), { sort: { createdAt: -1 }, limit: 500 })); }));

  // Self-serve settings and approval queue
  const settingsZ = z.object({ approvalMode: z.enum(['manual', 'trusted', 'auto']), channels: z.record(z.enum(['site', 'trial', 'own_social', 'paid_social', 'member', 'wa', 'sc']), z.boolean()), zonesOpen: z.array(z.enum(ZONES)), marginPct: z.number().min(0).max(300), freeTrialImpressions: z.number().int().min(0).max(1e7), dailyCap: z.number().min(0).max(1e8), blockedCategories: z.array(z.string().max(40)).max(50), baseCpm: z.number().min(1).max(100000), emailRate: z.number().min(0).max(100), waRate: z.number().min(0).max(100), scRate: z.number().min(0).max(100), audienceNames: z.object({ t2o: z.string().min(2).max(60), mfr: z.string().min(2).max(60), mhoh: z.string().min(2).max(60), scnet: z.string().min(2).max(60) }).partial(), seller: z.object({ name: z.string().max(160).optional(), gstin: z.string().regex(/^\d{2}[A-Z0-9]{13}$/).or(z.literal('')).optional(), address: z.string().max(300).optional(), email: z.string().email().or(z.literal('')).optional(), sac: z.string().regex(/^\d{0,8}$/).optional(), gstRate: z.number().min(0).max(28).optional(), supply: z.enum(['auto', 'intra', 'inter']).optional(), prefix: z.string().regex(/^[A-Z0-9/-]{0,12}$/).optional(), notes: z.string().max(500).optional() }) }).partial();
  const getSettings = async (ws) => (await C('settings').findOne({ workspaceId: ws })) || (await C('settings').create({ workspaceId: ws, approvalMode: 'manual', channels: { site: true, trial: true, own_social: true, paid_social: true, member: true, wa: true }, zonesOpen: ['topbar', 'hbanner', 'hero', 'inline1', 'inline2', 'sideL', 'sideR', 'footer', 'sticky'], marginPct: 25, freeTrialImpressions: 10000, dailyCapMicros: toMicros(25000), blockedCategories: ['alcohol', 'gambling', 'tobacco', 'competitor_panels', 'unapproved_medicine', 'crypto_schemes'], baseCpm: 180 }));
  admin.put('/ads/campaigns/:id/paid-social', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const s = paidSocialZ.safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const c = await own('campaigns', req, req.params.id);
    if (c.paidSocial?.ext) return res.status(409).json({ error: 'already_on_platform', message: 'Already created on the platform — pause it and create a new campaign to change targeting.' });
    const channels = [...new Set([...(c.channels || []), 'paid_social'])];
    res.json(await C('campaigns').update(W(req, { _id: c._id }), { paidSocial: s.data, channels }));
  }));
  admin.get('/ads/paid-social/status', wrap(async (req, res) => {
    const env = currentEnv(); const ap = (await paid.get(req.workspaceId)) || {};
    res.json({ meta: { keys: !!(env.META_ADS_TOKEN && env.META_ADS_ACCOUNT_ID && env.META_ADS_PAGE_ID), approved: !!ap.meta_ads }, linkedin: { keys: !!env.LINKEDIN_ADS_ACCOUNT_ID, approved: !!ap.linkedin_ads }, google: { keys: !!(env.GOOGLE_ADS_DEVELOPER_TOKEN && env.GOOGLE_ADS_LOGIN_CUSTOMER_ID), approved: !!ap.google_ads } });
  }));

  // ── Workspace type: panel network or SampConnect client (Console Administrator only) ──
  admin.get('/ads/workspace-profile', wrap(async (req, res) => { const p = await C('wsProfiles').findOne({ workspaceId: req.workspaceId }); res.json({ kind: p?.kind || 'network', scWorkspaceId: p?.scWorkspaceId || null, company: p?.company || null }); }));
  admin.put('/ads/workspace-profile', wrap(async (req, res) => {
    if (!req.user?.isConsoleAdmin) return res.status(403).json({ error: 'console_admin_only' });
    const b = z.object({ kind: z.enum(['network', 'sc_client']), scWorkspaceId: z.string().min(1).max(80).optional(), company: z.string().max(120).optional() }).safeParse(req.body);
    if (!b.success) return bad(res, b.error);
    if (b.data.kind === 'sc_client' && !b.data.scWorkspaceId) return bad(res, new Error('SampConnect workspace id is required for a client workspace'));
    if (b.data.scWorkspaceId) { const taken = await C('wsProfiles').findOne({ scWorkspaceId: b.data.scWorkspaceId }); if (taken && S(taken.workspaceId) !== S(req.workspaceId)) return res.status(409).json({ error: 'sc_workspace_already_linked' }); }
    if (b.data.kind === 'network') { const other = (await C('wsProfiles').find({ kind: 'network' })).find((x) => S(x.workspaceId) !== S(req.workspaceId)); if (other) return res.status(409).json({ error: 'network_workspace_exists', message: 'Only one workspace can be the panel network.' }); }
    const cur = await C('wsProfiles').findOne({ workspaceId: req.workspaceId });
    const doc = cur ? await C('wsProfiles').update({ _id: cur._id }, b.data) : await C('wsProfiles').create(W(req, b.data));
    await auditLog(req, 'ads.workspace_profile', req.workspaceId, b.data);
    res.json(doc);
  }));

  // ── Email / WhatsApp to members ──
  admin.put('/ads/campaigns/:id/message', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const s = messageZ.safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    await own('campaigns', req, req.params.id);
    res.json(await C('campaigns').update(W(req, { _id: req.params.id }), { message: s.data }));
  }));
  admin.get('/ads/campaigns/:id/sends', wrap(async (req, res) => {
    await own('campaigns', req, req.params.id);
    const rows = await C('sends').find(W(req, { campaignId: req.params.id }));
    const by = {};
    for (const r of rows) { const k = by[r.channel] = by[r.channel] || { queued: 0, sent: 0, delivered: 0, read: 0, failed: 0, costRupees: 0 }; k[r.status] = (k[r.status] || 0) + 1; k.costRupees += toRupees(r.costMicros || 0); }
    res.json(by);
  }));
  admin.get('/ads/messaging/status', wrap(async (req, res) => {
    const env = currentEnv(); const ap = (await paid.get(req.workspaceId)) || {};
    const out = { email: { ready: !!(env.EMAIL_FROM && (env.EMAIL_MODE === 'smtp' ? env.SMTP_HOST : env.EMAIL_API_URL && env.EMAIL_API_KEY)), from: env.EMAIL_FROM || null }, whatsapp: { ready: !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID), approved: !!ap.whatsapp, templates: [] }, sampconnect: { ready: !!(env.SAMPCONNECT_API_URL && env.SAMPCONNECT_API_KEY) } };
    if (out.whatsapp.ready && env.WHATSAPP_WABA_ID) {
      try {
        const r = await fetchImpl(`https://graph.facebook.com/${env.META_GRAPH_VERSION || 'v21.0'}/${env.WHATSAPP_WABA_ID}/message_templates?fields=name,language,status,category,components&limit=200`, { headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` } });
        const j = await r.json();
        out.whatsapp.templates = (j.data || []).filter((t) => t.status === 'APPROVED' && t.category === 'MARKETING').map((t) => ({ name: t.name, language: t.language, params: ((t.components || []).find((c) => c.type === 'BODY')?.text?.match(/\{\{\d+\}\}/g) || []).length, header: (t.components || []).find((c) => c.type === 'HEADER')?.format || null, body: (t.components || []).find((c) => c.type === 'BODY')?.text || '' }));
      } catch (e) { out.whatsapp.error = e.message; }
    }
    res.json(out);
  }));
  admin.get('/ads/selfserve/settings', wrap(async (req, res) => res.json(await getSettings(req.workspaceId))));
  admin.put('/ads/selfserve/settings', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const s = settingsZ.safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const cur = await getSettings(req.workspaceId);
    const { dailyCap, ...rest } = s.data;
    const upd = await C('settings').update({ _id: cur._id }, { ...rest, ...(dailyCap != null ? { dailyCapMicros: toMicros(dailyCap) } : {}) });
    await auditLog(req, 'ads.selfserve.settings', cur._id);
    res.json(upd);
  }));
  admin.get('/ads/selfserve/queue', wrap(async (req, res) => {
    const [campaigns, creatives] = await Promise.all([C('campaigns').find(W(req, { source: 'self_serve', status: 'pending_review' })), C('creatives').find(W(req, { source: 'self_serve', status: 'pending' }))]);
    res.json({ campaigns, creatives });
  }));

  // Invoices (monthly, GST)
  admin.get('/ads/invoices', wrap(async (req, res) => res.json(await C('invoices').find(W(req, req.query.advertiserId ? { advertiserId: req.query.advertiserId } : {}), { sort: { createdAt: -1 } }))));
  admin.post('/ads/invoices/generate', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const s = z.object({ advertiserId: z.string(), period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const adv = await own('advertisers', req, s.data.advertiserId);
    const exists = await C('invoices').findOne(W(req, { advertiserId: adv._id, period: s.data.period, status: { $ne: 'void' } }));
    if (exists) return res.status(409).json({ error: 'invoice_exists', invoice: exists });
    const rows = await C('daily').find(W(req, { advertiserId: adv._id, day: { $gte: `${s.data.period}-01`, $lte: `${s.data.period}-31` } }), { limit: 50000 });
    const camps = await C('campaigns').find(W(req, { advertiserId: adv._id }));
    const name = (id) => camps.find((c) => S(c._id) === S(id))?.name || 'House';
    const sel = (await getSettings(req.workspaceId)).seller || {};
    const inv = buildInvoiceLines(rows.map((r) => ({ ...r, name: name(r.campaignId) })), (sel.gstRate ?? 18) / 100);
    if (!inv.lines.length) return res.status(409).json({ error: 'nothing_to_bill' });
    const n = (await C('invoices').count(W(req))) + 1;
    const doc = await C('invoices').create(W(req, { advertiserId: adv._id, number: `${sel.prefix || 'INV'}-${s.data.period.slice(0, 4)}-${String(n).padStart(4, '0')}`, period: s.data.period, ...inv, status: 'due',
      // Snapshot of the GST settings used, so later changes never alter an issued invoice.
      seller: { name: sel.name, gstin: sel.gstin, address: sel.address, email: sel.email }, sac: sel.sac || '', supply: sel.supply || 'auto', notes: sel.notes || '' }));
    await auditLog(req, 'ads.invoice.generate', doc._id);
    res.status(201).json(doc);
  }));
  admin.post('/ads/invoices/:id/status', wrap(async (req, res) => {
    if (!mgr(req)) return res.status(403).json({ error: 'manager_only' });
    const s = z.object({ to: z.enum(['paid', 'void']) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    await own('invoices', req, req.params.id);
    res.json(await C('invoices').update(W(req, { _id: req.params.id }), { status: s.data.to }));
  }));

  // Where an ad ran, as a client may see it: our own sites by name; vendor/partner sites masked unless allowed.
  async function clientSiteLabels(ws) {
    const sites = await C('websites').find({ workspaceId: ws });
    const partners = await C('partners').find({ workspaceId: ws });
    const out = {};
    for (const s of sites) {
      const p = s.partnerId && partners.find((x) => S(x._id) === S(s.partnerId));
      out[S(s._id)] = p && !p.showToClients ? { name: `Partner site P-${S(s._id).slice(-4).toUpperCase()}${s.category ? ` · ${s.category}` : ''}`, masked: true } : { name: s.name || s.url, masked: false };
    }
    return out;
  }
  // ── PDFs: GST invoice and proof of ads ──
  const sendPdf = (res, buf, name) => res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' }).send(buf);
  const localFile = (url) => { const m = /^\/m\/([a-f0-9]{64}\.(png|jpe?g))$/.exec(url || ''); const f = m && storageDir ? path.join(storageDir, 'media', m[1]) : null; return f && fs.existsSync(f) ? f : null; };
  async function proofData(ws, advId, from, to) {
    const adv = await C('advertisers').findOne({ _id: advId });
    const camps = await C('campaigns').find({ workspaceId: ws, advertiserId: advId });
    const rows = await C('daily').find({ workspaceId: ws, advertiserId: advId, day: { $gte: from, $lte: to } }, { limit: 20000 });
    const labels = await clientSiteLabels(ws);
    const out = [];
    for (const c of camps) {
      const mine = rows.filter((r) => S(r.campaignId) === S(c._id) && (r.impressions || r.clicks));
      const sends = (await C('sends').find({ campaignId: c._id })).filter((s) => ['sent', 'delivered', 'read'].includes(s.status));
      const posts = (await C('socialPosts').find({ campaignId: c._id, status: 'posted' })).map((p) => ({ platform: p.platform, url: p.url, at: p.postedAt }));
      if (!mine.length && !sends.length && !posts.length) continue;
      const cr = c.creativeIds?.length ? await C('creatives').findOne({ _id: c.creativeIds[0] }) : null;
      const counts = {}; for (const s of sends) counts[s.channel] = (counts[s.channel] || 0) + 1;
      out.push({ name: c.name, model: c.model, status: c.status, creative: cr && { name: cr.name, headline: cr.headline, file: localFile(cr.assetUrl) }, sends: counts, posts,
        rows: mine.sort((a, b) => (a.day < b.day ? 1 : -1)).map((r) => { const s = labels[S(r.websiteId)]; return { day: r.day, where: s ? (s.masked ? s.name : `${s.name}${r.lastPath || ''}`) : r.zone === 'flat' ? 'Flat-rate day' : '', zone: r.zone, impressions: r.impressions || 0, clicks: r.clicks || 0 }; }) });
    }
    return { advertiser: adv?.name || '', from, to, campaigns: out };
  }
  const span = (req) => { const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : dayKey(new Date()); const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : dayKey(new Date(Date.now() - 30 * 864e5)); return { from, to }; };
  admin.get('/ads/invoices/:id/pdf', wrap(async (req, res) => {
    const inv = await own('invoices', req, req.params.id);
    const adv = await C('advertisers').findOne({ _id: inv.advertiserId });
    sendPdf(res, await invoicePdf(inv, adv || {}, inv.seller?.name ? { ...inv.seller, sac: inv.sac } : (await getSettings(req.workspaceId)).seller || {}), `${inv.number}.pdf`);
  }));
  admin.get('/ads/advertisers/:id/proof.pdf', wrap(async (req, res) => {
    const adv = await own('advertisers', req, req.params.id); const { from, to } = span(req);
    sendPdf(res, await proofPdf(await proofData(req.workspaceId, adv._id, from, to)), `proof-${S(adv._id)}-${from}-${to}.pdf`);
  }));

  // ═══ Client portal (self-serve) ════════════════════════════════════════════
  const portal = express.Router();
  portal.use('/portal', wrap(async (req, res, next) => {
    const links = req.user.advertisers || [];
    if (!links.length) return res.status(403).json({ error: 'no_advertiser_access' });
    req.adv = links;
    next();
  }));
  const pick = (req) => {
    const l = req.adv.find((x) => S(x.advertiserId) === S(req.params.advId));
    if (!l) { const e = new Error('not_found'); e.status = 404; throw e; }
    return l;
  };
  const ownerOnly = (l) => { if (l.role === 'viewer') { const e = new Error('viewer_read_only'); e.status = 403; throw e; } };
  portal.get('/portal/me', wrap(async (req, res) => {
    const advs = await C('advertisers').find({ _id: { $in: req.adv.map((l) => S(l.advertiserId)) } });
    res.json(advs.map((a) => ({ _id: a._id, name: a.name, plan: a.plan, status: a.status, walletRupees: toRupees(a.walletMicros), freeTrialLeft: a.freeTrialLeft, role: req.adv.find((l) => S(l.advertiserId) === S(a._id)).role })));
  }));
  portal.get('/portal/catalog', wrap(async (req, res) => { const ws = req.adv[0].workspaceId; const k = await kindOf(ws); res.json({ sources: sourcesFor(true, k, (await getSettings(ws)).audienceNames || {}), catalog: catalogFor(true, k) }); }));
  portal.get('/portal/options/:id', (req, res) => { if (!(req.user.advertisers || []).length) return res.status(403).json({ error: 'no_advertiser_access' }); const r = searchOptions(req.params.id, req.query.q, req.query.parent, { client: true }); return r ? res.json(r) : res.status(404).json({ error: 'not_a_list_attribute' }); });
  portal.get('/portal/:advId/settings', wrap(async (req, res) => {
    const l = pick(req); const st = await getSettings(l.workspaceId);
    res.json({ channels: st.channels, zonesOpen: st.zonesOpen, cpm: clientCpm(st.baseCpm, st.marginPct), freeTrialImpressions: st.freeTrialImpressions, dailyCapRupees: toRupees(st.dailyCapMicros) });
  }));
  portal.get('/portal/:advId/summary', wrap(async (req, res) => {
    const l = pick(req);
    const [adv, campaigns, creatives] = await Promise.all([C('advertisers').findOne({ _id: l.advertiserId }), C('campaigns').find({ advertiserId: l.advertiserId }, { sort: { createdAt: -1 } }), C('creatives').find({ advertiserId: l.advertiserId }, { sort: { createdAt: -1 } })]);
    const strip = (c) => ({ _id: c._id, name: c.name, model: c.model, status: c.status, pauseReason: c.pauseReason, rejectReason: c.rejectReason, delivered: c.delivered, spentRupees: toRupees(c.spentMicros), budgetRupees: toRupees(c.budgetMicros), startAt: c.startAt, endAt: c.endAt, channels: c.channels, source: c.source });
    res.json({ advertiser: { name: adv.name, walletRupees: toRupees(adv.walletMicros), freeTrialLeft: adv.freeTrialLeft, plan: adv.plan }, campaigns: campaigns.map(strip), creatives: creatives.map((c) => ({ _id: c._id, name: c.name, type: c.type, status: c.status, rejectReason: c.rejectReason, assetUrl: c.assetUrl })) });
  }));
  portal.get('/portal/:advId/reports', wrap(async (req, res) => { const l = pick(req); res.json(await report({ workspaceId: l.workspaceId, advertiserId: l.advertiserId, ...range(req) })); }));
  portal.get('/portal/:advId/proof', wrap(async (req, res) => {
    const l = pick(req);
    const rows = await C('daily').find({ advertiserId: l.advertiserId, impressions: { $gte: 1 } }, { sort: { lastAt: -1 }, limit: 100 });
    const labels = await clientSiteLabels(l.workspaceId);
    res.json(rows.map((r) => { const s = labels[S(r.websiteId)]; return { day: r.day, website: s?.name, path: s?.masked ? null : r.lastPath, zone: r.zone, lastServedAt: r.lastAt, impressions: r.impressions }; }));
  }));
  portal.get('/portal/:advId/social', wrap(async (req, res) => { const l = pick(req); res.json((await C('clientSocial').find({ workspaceId: l.workspaceId, advertiserId: l.advertiserId })).filter((a) => a.status !== 'disconnected').map(({ cipher, ...a }) => a)); }));
  portal.post('/portal/:advId/social/connect', wrap(async (req, res) => {
    const l = pick(req); ownerOnly(l);
    const provider = req.body?.platform === 'linkedin' ? 'linkedin' : 'meta';
    if (!vault) return res.status(409).json({ error: 'vault_not_configured' });
    const state = crypto.randomBytes(24).toString('base64url'); const pk = pkcePair();
    await C('oauthStates').create({ state, provider, workspaceId: l.workspaceId, advertiserId: l.advertiserId, userId: req.user.id, codeVerifier: pk.verifier, expiresAt: new Date(Date.now() + 15 * 60000) });
    try { res.json({ url: authorizeUrl(provider, { redirectUri: portalRedirect(provider), state, codeChallenge: pk.challenge }) }); }
    catch (e) { res.status(409).json({ error: 'not_configured', message: 'This platform is not connected yet. Please ask your account manager.' }); }
  }));
  portal.get('/portal/:advId/social/pick/:state', wrap(async (req, res) => {
    const l = pick(req);
    const st = await C('oauthStates').findOne({ state: req.params.state, advertiserId: l.advertiserId, userId: req.user.id });
    if (!st?.cipher) return res.status(404).json({ error: 'expired_or_unknown' });
    res.json({ provider: st.provider, accounts: st.discovered || [] });
  }));
  portal.post('/portal/:advId/social/pick/:state', wrap(async (req, res) => {
    const l = pick(req); ownerOnly(l);
    const b = z.object({ externalIds: z.array(z.string()).min(1).max(20) }).safeParse(req.body);
    if (!b.success) return bad(res, b.error);
    const st = await C('oauthStates').findOne({ state: req.params.state, advertiserId: l.advertiserId, userId: req.user.id });
    if (!st?.cipher) return res.status(404).json({ error: 'expired_or_unknown' });
    const { tokens, found } = JSON.parse(vault.decrypt(st.cipher));
    const made = [];
    for (const a of found.filter((x) => b.data.externalIds.includes(x.externalId))) {
      const cipher = vault.encrypt(JSON.stringify({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresAt: tokens.expiresAt, pageToken: a.pageToken }));
      const cur = await C('clientSocial').findOne({ workspaceId: l.workspaceId, advertiserId: l.advertiserId, platform: a.platform, externalId: a.externalId });
      const doc = { workspaceId: l.workspaceId, advertiserId: l.advertiserId, platform: a.platform, externalId: a.externalId, name: a.name, url: a.url, cipher, status: 'connected', tokenExpiresAt: tokens.expiresAt || null, connectedBy: req.user.id, lastError: null };
      const saved = cur ? await C('clientSocial').update({ _id: cur._id }, doc) : await C('clientSocial').create(doc);
      const { cipher: _c, ...pub } = saved; made.push(pub);
    }
    await C('oauthStates').remove({ _id: st._id });
    await auditLog({ workspaceId: l.workspaceId, user: req.user }, 'ads.client_social.connect', l.advertiserId, { count: made.length });
    res.status(201).json(made);
  }));
  portal.delete('/portal/:advId/social/:id', wrap(async (req, res) => {
    const l = pick(req); ownerOnly(l);
    const a = await C('clientSocial').update({ _id: req.params.id, advertiserId: l.advertiserId }, { status: 'disconnected', cipher: null });
    res.sendStatus(a ? 204 : 404);
  }));
  portal.get('/portal/:advId/posts', wrap(async (req, res) => { const l = pick(req); res.json((await C('socialPosts').find({ advertiserId: l.advertiserId }, { sort: { createdAt: -1 }, limit: 100 })).map((p) => ({ campaignId: p.campaignId, platform: p.platform, status: p.status, url: p.url, error: p.status === 'failed' ? p.error : undefined, postedAt: p.postedAt }))); }));
  portal.get('/portal/:advId/invoices/:id/pdf', wrap(async (req, res) => {
    const l = pick(req);
    const inv = await C('invoices').findOne({ _id: req.params.id, advertiserId: l.advertiserId });
    if (!inv) return res.status(404).json({ error: 'not_found' });
    sendPdf(res, await invoicePdf(inv, (await C('advertisers').findOne({ _id: l.advertiserId })) || {}, inv.seller?.name ? { ...inv.seller, sac: inv.sac } : (await getSettings(l.workspaceId)).seller || {}), `${inv.number}.pdf`);
  }));
  portal.get('/portal/:advId/proof.pdf', wrap(async (req, res) => { const l = pick(req); const { from, to } = span(req); sendPdf(res, await proofPdf(await proofData(l.workspaceId, l.advertiserId, from, to)), `proof-${from}-${to}.pdf`); }));
  portal.get('/portal/:advId/invoices', wrap(async (req, res) => { const l = pick(req); res.json(await C('invoices').find({ advertiserId: l.advertiserId }, { sort: { createdAt: -1 } })); }));
  portal.get('/portal/:advId/wallet', wrap(async (req, res) => { const l = pick(req); res.json((await C('walletTx').find({ advertiserId: l.advertiserId }, { sort: { createdAt: -1 }, limit: 200 })).map((t) => ({ kind: t.kind, amountRupees: toRupees(t.amountMicros), note: t.note, at: t.createdAt }))); }));
  portal.post('/portal/:advId/audiences/count', wrap(async (req, res) => {
    const l = pick(req);
    let q; try { q = validateQuery(req.body?.query, { client: true, allowed: allowedSources(await kindOf(pick(req).workspaceId), true) }); } catch (e) { return bad(res, e); }
    res.json(publicCount(await store.countAudience(l.workspaceId, q), q)); // counts only — never member data
  }));
  portal.get('/portal/:advId/audiences', wrap(async (req, res) => { const l = pick(req); res.json((await C('audiences').find({ workspaceId: l.workspaceId, ownerAdvertiserId: l.advertiserId })).map((a) => ({ _id: a._id, name: a.name, ...publicCount({ total: a.size || 0, web: a.reach?.web || 0, email: a.reach?.email || 0, wa: a.reach?.wa || 0 }, a.query) }))); }));
  portal.post('/portal/:advId/audiences', wrap(async (req, res) => {
    const l = pick(req); ownerOnly(l);
    let q; try { q = validateQuery(req.body?.query, { client: true, allowed: allowedSources(await kindOf(pick(req).workspaceId), true) }); } catch (e) { return bad(res, e); }
    const raw = await store.countAudience(l.workspaceId, q), pc = publicCount(raw, q);
    if (pc.total == null) return res.status(409).json({ error: 'audience_too_small', minimum: pc.below });
    const a = await C('audiences').create({ workspaceId: l.workspaceId, name: String(req.body?.name || 'My audience').slice(0, 120), query: q, sensitive: false, ownerAdvertiserId: l.advertiserId, size: raw.total, reach: { web: raw.web, email: raw.email, wa: raw.wa }, countedAt: new Date(), createdBy: req.user.id });
    res.status(201).json({ _id: a._id, name: a.name, ...pc });
  }));
  // Store an uploaded image/video (data URL ≤ 8 MB) in the media folder; returns its /m/ path.
  async function saveDataUrl(dataUrl) {
    const m = /^data:(image\/(png|jpeg|webp|gif)|video\/(mp4|webm));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m) throw new Error('Only PNG, JPG, WebP, GIF, MP4 or WebM files are accepted');
    const buf = Buffer.from(m[4], 'base64');
    if (buf.length > 8 * 1024 * 1024) throw new Error('File is larger than 8 MB');
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm' }[m[1]];
    const name = crypto.createHash('sha256').update(buf).digest('hex') + '.' + ext;
    const dir = path.join(storageDir, 'media');
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(path.join(dir, name), buf);
    return `/m/${name}`;
  }
  // Creative upload: image or video as a data URL (≤ 8 MB) or an https URL.
  portal.post('/portal/:advId/creatives', express.json({ limit: '12mb' }), wrap(async (req, res) => {
    const l = pick(req); ownerOnly(l);
    const s = creativeZ.omit({ advertiserId: true, assetUrl: true }).extend({ assetUrl: z.string().url().optional(), dataUrl: z.string().max(12_000_000).optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    let assetUrl = s.data.assetUrl;
    if (s.data.dataUrl) { try { assetUrl = await saveDataUrl(s.data.dataUrl); } catch (e) { return bad(res, e); } }
    if (!assetUrl && s.data.type !== 'native') return bad(res, new Error('Upload a file or give an https URL'));
    const st = await getSettings(l.workspaceId);
    const adv = await C('advertisers').findOne({ _id: l.advertiserId });
    const auto = st.approvalMode === 'auto' || (st.approvalMode === 'trusted' && adv.trusted);
    const blocked = adv.category && st.blockedCategories.includes(adv.category);
    const cr = await C('creatives').create({ workspaceId: l.workspaceId, advertiserId: l.advertiserId, ...s.data, dataUrl: undefined, assetUrl, source: 'self_serve', status: blocked ? 'rejected' : auto ? 'approved' : 'pending', rejectReason: blocked ? 'This category is not accepted on our sites' : undefined });
    res.status(201).json({ _id: cr._id, status: cr.status, assetUrl: cr.assetUrl, rejectReason: cr.rejectReason });
  }));
  // Self-serve ad: free (own social post / free trial on unsold space) or paid (sites, member audiences, WhatsApp, paid social).
  portal.post('/portal/:advId/campaigns', wrap(async (req, res) => {
    const l = pick(req); ownerOnly(l);
    const s = z.object({ name: z.string().min(1).max(160), type: z.enum(['free', 'paid']), channels: z.array(z.enum(['site', 'trial', 'member', 'wa', 'sc', 'own_social', 'paid_social'])).min(1), creativeIds: z.array(z.string()).min(1).max(10), websiteIds: z.array(z.string()).max(50).default([]), zones: z.array(z.enum(ZONES)).default([]), audienceId: z.string().optional(), budget: z.number().min(0).max(1e8).default(0), days: z.number().int().min(1).max(365).default(14), socialAccountIds: z.array(z.string()).max(20).default([]), caption: z.string().max(2000).optional(), paidSocial: z.object({ dailyBudget: z.number().min(100).max(1e6), countries: z.array(z.string().regex(/^[A-Z]{2}$/)).max(10).default(['IN']), ageMin: z.number().int().min(18).max(65).default(18), ageMax: z.number().int().min(18).max(65).default(65), genders: z.enum(['all', 'male', 'female']).default('all') }).optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const d = s.data, st = await getSettings(l.workspaceId), adv = await C('advertisers').findOne({ _id: l.advertiserId });
    const off = d.channels.find((c) => st.channels?.[c] === false || (st.channels instanceof Map && st.channels.get(c) === false));
    if (off) return res.status(403).json({ error: `channel_not_offered_${off}` });
    if (d.type === 'free' && d.channels.some((c) => !['trial', 'own_social'].includes(c))) return bad(res, new Error('Free ads can only use the free trial or your own social pages'));
    if (d.type === 'paid' && d.channels.some((c) => ['trial'].includes(c))) return bad(res, new Error('The free trial is not a paid channel'));
    const zonesClosed = d.zones.find((zk) => !st.zonesOpen.includes(zk));
    if (zonesClosed) return res.status(403).json({ error: `zone_not_open_${zonesClosed}` });
    const crs = await C('creatives').find({ _id: { $in: d.creativeIds }, advertiserId: l.advertiserId });
    if (crs.length !== d.creativeIds.length) return res.status(404).json({ error: 'creative_not_found' });
    if (d.audienceId && !(await C('audiences').findOne({ _id: d.audienceId, workspaceId: l.workspaceId, ownerAdvertiserId: l.advertiserId }))) return res.status(404).json({ error: 'audience_not_found' });
    if (d.channels.includes('own_social')) { const mine = (await C('clientSocial').find({ advertiserId: l.advertiserId, status: 'connected' })).map((a) => S(a._id)); if (!mine.length) return bad(res, new Error('Connect your social pages first')); if (d.socialAccountIds.some((x) => !mine.includes(S(x)))) return res.status(404).json({ error: 'social_account_not_found' }); }
    if (adv.category && st.blockedCategories.includes(adv.category)) return res.status(403).json({ error: 'category_not_accepted' });
    const now = new Date(), end = new Date(now.getTime() + d.days * 864e5);
    let doc;
    if (d.type === 'free') {
      if (d.channels.includes('trial') && !(adv.freeTrialLeft > 0)) return res.status(409).json({ error: 'free_trial_used' });
      doc = { model: 'House', priority: 'house', rate: 0, budgetMicros: 0, goalImpressions: d.channels.includes('trial') ? adv.freeTrialLeft : 0 };
    } else {
      const cpm = clientCpm(st.baseCpm, st.marginPct), budgetMicros = toMicros(d.budget);
      if (budgetMicros <= 0) return bad(res, new Error('Set a budget for a paid ad'));
      if ((adv.walletMicros || 0) < budgetMicros) return res.status(402).json({ error: 'add_money_to_wallet', walletRupees: toRupees(adv.walletMicros), needRupees: d.budget });
      doc = { model: 'CPM', priority: 'standard', rate: cpm, budgetMicros, dailyCapMicros: Math.min(st.dailyCapMicros, Math.ceil(budgetMicros / d.days) * 2), goalImpressions: Math.floor((d.budget / cpm) * 1000) };
    }
    const auto = st.approvalMode === 'auto' || (st.approvalMode === 'trusted' && adv.trusted);
    const allApproved = crs.every((c) => c.status === 'approved');
    const channels = d.channels.map((c) => ({ trial: 'site', member: 'site' }[c] || c));
    const campaign = await C('campaigns').create({ workspaceId: l.workspaceId, advertiserId: l.advertiserId, name: d.name, ...doc, startAt: now, endAt: end, pacing: 'even', channels: [...new Set(channels)], creativeIds: d.creativeIds, targeting: { websiteIds: d.websiteIds, zones: d.zones.length ? d.zones : st.zonesOpen, devices: [], daypart: [], audienceId: d.audienceId, freqCapPerDay: 3 }, ...(d.channels.includes('own_social') ? { social: { accountIds: d.socialAccountIds, caption: d.caption } } : {}), ...(d.channels.includes('paid_social') && d.paidSocial ? { paidSocial: { platform: 'meta', ...d.paidSocial, marginPct: st.marginPct } } : {}), status: auto && allApproved ? 'live' : 'pending_review', source: 'self_serve', createdBy: req.user.id, delivered: { impressions: 0, clicks: 0, completes: 0 }, spentMicros: 0 });
    if (d.channels.includes('trial')) await C('advertisers').update({ _id: adv._id }, { freeTrialLeft: 0 });
    res.status(201).json({ _id: campaign._id, status: campaign.status, model: campaign.model, rate: campaign.rate, goalImpressions: campaign.goalImpressions, note: d.channels.some((c) => ['wa', 'own_social', 'paid_social'].includes(c)) ? 'Social and WhatsApp delivery starts once those channels are connected and approved by the agency.' : undefined });
  }));

  // ═══ Online wallet top-up (Razorpay Standard Checkout) ═════════════════════
  // Enabled when the Razorpay keys are set in Setup → Connect apps AND a Console Administrator approved
  // Razorpay for the workspace. The wallet is credited once, by whichever arrives first: the browser's
  // signed confirmation or the payment.captured webhook.
  const rzpEnv = () => { const e = currentEnv(); return { id: e.RAZORPAY_KEY_ID, secret: e.RAZORPAY_KEY_SECRET, hook: e.RAZORPAY_WEBHOOK_SECRET }; };
  const rzpOn = async (ws) => { const k = rzpEnv(); return !!(k.id && k.secret && (await paid.get(ws))?.razorpay); };
  const hmacHex = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
  const sameHex = (a, b) => { const x = Buffer.from(String(a || ''), 'hex'), y = Buffer.from(String(b || ''), 'hex'); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };
  async function settlePayment(orderId, paymentId, via) {
    const p = await C('payments').update({ orderId, status: 'created' }, { status: 'paid', paymentId, paidVia: via });
    if (!p) return null; // already credited (or unknown order)
    await store.credit(p.advertiserId, p.amountMicros);
    await C('walletTx').create({ workspaceId: p.workspaceId, advertiserId: p.advertiserId, kind: 'credit', amountMicros: p.amountMicros, note: 'Online payment (Razorpay)', reference: paymentId, createdBy: p.createdBy });
    for (const c of await C('campaigns').find({ workspaceId: p.workspaceId, advertiserId: p.advertiserId, status: 'paused', pauseReason: 'wallet_empty' })) await C('campaigns').update({ _id: c._id }, { status: 'live', pauseReason: null });
    await auditLog({ workspaceId: p.workspaceId, user: { id: p.createdBy || 'razorpay' } }, 'ads.wallet.online_payment', p.advertiserId, { amountMicros: p.amountMicros, paymentId, via });
    return p;
  }
  portal.get('/portal/:advId/pay/config', wrap(async (req, res) => {
    const l = pick(req); const on = await rzpOn(l.workspaceId);
    res.json({ enabled: on, keyId: on ? rzpEnv().id : null, test: on ? rzpEnv().id.startsWith('rzp_test_') : false, minRupees: 500, maxRupees: 500000 });
  }));
  portal.post('/portal/:advId/pay/order', wrap(async (req, res) => {
    const l = pick(req); ownerOnly(l);
    if (!(await rzpOn(l.workspaceId))) return res.status(409).json({ error: 'online_payment_not_enabled' });
    const s = z.object({ amount: z.number().int().min(500).max(500000) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const k = rzpEnv();
    const r = await fetchImpl('https://api.razorpay.com/v1/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${k.id}:${k.secret}`).toString('base64') }, body: JSON.stringify({ amount: s.data.amount * 100, currency: 'INR', receipt: `sb-${Date.now().toString(36)}`, notes: { workspaceId: S(l.workspaceId), advertiserId: S(l.advertiserId) } }) });
    const o = await r.json().catch(() => ({}));
    if (!r.ok || !o.id) return res.status(502).json({ error: 'payment_provider_error', message: o?.error?.description || 'Razorpay did not create the order' });
    await C('payments').create({ workspaceId: l.workspaceId, advertiserId: l.advertiserId, orderId: o.id, amountMicros: toMicros(s.data.amount), status: 'created', createdBy: req.user.id });
    const adv = await C('advertisers').findOne({ _id: l.advertiserId });
    res.status(201).json({ keyId: k.id, orderId: o.id, amountPaise: o.amount, currency: 'INR', name: 'SampBuzz Ads', description: 'Ad wallet top-up', prefill: { name: adv?.name, email: adv?.billingEmail || req.user.email } });
  }));
  portal.post('/portal/:advId/pay/verify', wrap(async (req, res) => {
    const l = pick(req);
    const s = z.object({ razorpay_order_id: z.string().max(60), razorpay_payment_id: z.string().max(60), razorpay_signature: z.string().max(200) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const d = s.data; const k = rzpEnv();
    const p = await C('payments').findOne({ orderId: d.razorpay_order_id, advertiserId: l.advertiserId });
    if (!p) return res.status(404).json({ error: 'unknown_order' });
    if (!k.secret || !sameHex(hmacHex(k.secret, `${d.razorpay_order_id}|${d.razorpay_payment_id}`), d.razorpay_signature)) return res.status(400).json({ error: 'bad_signature' });
    await settlePayment(d.razorpay_order_id, d.razorpay_payment_id, 'checkout');
    const adv = await C('advertisers').findOne({ _id: l.advertiserId });
    res.json({ ok: true, walletRupees: toRupees(adv.walletMicros) });
  }));
  pub.post('/pay/razorpay/webhook', wrap(async (req, res) => {
    const k = rzpEnv();
    if (!k.hook || !req.rawBody || !sameHex(hmacHex(k.hook, req.rawBody), req.get('x-razorpay-signature'))) return res.status(400).json({ error: 'bad_signature' });
    const pay = req.body?.payload?.payment?.entity;
    if (req.body?.event === 'payment.captured' && pay?.order_id) {
      const p = await C('payments').findOne({ orderId: pay.order_id });
      if (p && pay.amount === Math.round(p.amountMicros / 1e4) && pay.currency === 'INR') await settlePayment(pay.order_id, pay.id, 'webhook');
    }
    res.json({ ok: true }); // always 200 for valid signatures so Razorpay stops retrying
  }));

  return { pub, admin, portal };
}
