// Phases 8–12: calendar & rescheduling, websites, campaigns, analytics, creative performance,
// automations, reports and notifications.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { ContentItem, PublishingJob, Website, EncryptedCredential, Campaign, CampaignLink, Organization, TrackingEvent, AnalyticsSnapshot, PublishingResult, AutomationWorkflow, AutomationExecution, ReportRun, Notification, User } from '../models/index.js';
import { canAccessOrg, hasAtLeast, can } from '../auth/rbac.js';
import { zonedToUtc, aggregateStatus } from '../publishing/status.js';
import { getConnector } from '../connectors/index.js';
import { newSlug, buildDestination, isAllowedDestination } from '../lib/tracking.js';
import { followerGrowth, comparePeriods } from '../analytics/metrics.js';
import { evaluateCreative, compareCreatives, DEFAULT_THRESHOLDS } from '../analytics/creative.js';
import { validateWorkflow } from '../automation/engine.js';
import { toCsv, toXlsx, toPdf, periodFor } from '../reports/render.js';
import { buildReport } from '../reports/build.js';
import { wrap, bad, orgFilter, audit } from './util.js';

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const day = (d) => new Date(d).toISOString().slice(0, 10);

export function operationsRouter({ config, vault, queueApi, storageDir }) {
  const r = express.Router();

  // ── Calendar (Phase 8) ─────────────────────────────────
  r.get('/calendar', wrap(async (req, res) => {
    const orgs = await orgFilter(req);
    const from = new Date(String(req.query.from || day(Date.now() - 31 * 864e5))), to = new Date(String(req.query.to || day(Date.now() + 62 * 864e5)));
    const items = await ContentItem.find({ workspaceId: req.workspaceId, organizationIds: { $in: orgs }, $or: [{ scheduledAt: { $gte: from, $lte: to } }, { scheduledAt: null, createdAt: { $gte: from, $lte: to } }] }).sort({ scheduledAt: 1 }).limit(1000).lean();
    const jobs = await PublishingJob.find({ contentItemId: { $in: items.map((i) => i._id) } }, { contentItemId: 1, platform: 1, state: 1, runAt: 1 }).lean();
    const plat = req.query.platform;
    res.json(items.map((i) => ({ ...i, jobs: jobs.filter((j) => String(j.contentItemId) === String(i._id)) })).filter((i) => !plat || i.jobs.some((j) => j.platform === plat)));
  }));
  r.post('/content/:id/reschedule', wrap(async (req, res) => {
    const s = z.object({ date: z.string(), time: z.string(), timezone: z.string() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const item = await ContentItem.findOne({ _id: req.params.id, workspaceId: req.workspaceId });
    if (!item || !item.organizationIds.every((o) => canAccessOrg(req.user, req.workspaceId, o)) || !can(req.user, req.workspaceId, 'publish')) return res.status(404).json({ error: 'not_found' });
    if (['published', 'publishing'].includes(item.status)) return res.status(409).json({ error: 'already_published' });
    const runAt = zonedToUtc(s.data.date, s.data.time, s.data.timezone);
    for (const j of await PublishingJob.find({ contentItemId: item._id, state: 'queued' })) { j.runAt = runAt; await j.save(); await queueApi.reschedule(j.idempotencyKey, runAt); }
    item.scheduledAt = runAt; await item.save();
    await audit(req, 'content.reschedule', item._id, { runAt });
    res.json(item);
  }));
  r.post('/content/:id/cancel', wrap(async (req, res) => {
    const item = await ContentItem.findOne({ _id: req.params.id, workspaceId: req.workspaceId });
    if (!item || !item.organizationIds.every((o) => canAccessOrg(req.user, req.workspaceId, o))) return res.status(404).json({ error: 'not_found' });
    for (const j of await PublishingJob.find({ contentItemId: item._id, state: 'queued' })) { await queueApi.remove(j.idempotencyKey); j.state = 'cancelled'; await j.save(); }
    const states = (await PublishingJob.find({ contentItemId: item._id }, { state: 1 }).lean()).map((j) => j.state);
    item.status = states.length ? aggregateStatus(states) : 'cancelled'; await item.save();
    await audit(req, 'content.cancel', item._id);
    res.json(item);
  }));
  r.get('/content/:id/results', wrap(async (req, res) => res.json(await PublishingResult.find({ contentItemId: req.params.id, workspaceId: req.workspaceId }).sort({ at: -1 }).lean())));

  // ── Websites (Phase 9) ──────────────────────────────────
  r.get('/websites', wrap(async (req, res) => res.json(await Website.find({ workspaceId: req.workspaceId, organizationId: { $in: await orgFilter(req) } }, { credentialId: 0 }).lean())));
  r.post('/websites', wrap(async (req, res) => {
    const s = z.object({ organizationId: z.string(), name: z.string().min(2), url: z.string().url(), technology: z.enum(['wordpress', 'custom_site', 'static']), apiBase: z.string().url().optional(),
      credentials: z.object({ username: z.string().optional(), appPassword: z.string().optional(), apiKey: z.string().optional() }).default({}), modules: z.array(z.string()).default(['tracking']) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    if (!canAccessOrg(req.user, req.workspaceId, s.data.organizationId) || !hasAtLeast(req.user, req.workspaceId, 'organization')) return res.status(403).json({ error: 'forbidden' });
    const { credentials, ...rest } = s.data;
    const credentialId = Object.keys(credentials).length ? (await EncryptedCredential.create({ workspaceId: req.workspaceId, kind: credentials.apiKey ? 'api_key' : 'app_password', keyId: config.vault.keyId, ciphertext: vault.encrypt(JSON.stringify(credentials)) }))._id : undefined;
    const w = await Website.create({ ...rest, workspaceId: req.workspaceId, credentialId, trackingKey: 'trk_' + crypto.randomBytes(12).toString('hex'), status: rest.technology === 'static' ? 'tracking_only' : 'untested' });
    await Organization.updateOne({ _id: rest.organizationId }, { $addToSet: { verifiedDomains: new URL(rest.url).hostname.replace(/^www\./, '') } });
    await audit(req, 'website.create', w._id);
    res.status(201).json({ ...w.toObject(), credentialId: undefined, snippet: `<script defer src="${config.publicBaseUrl}/sb.js" data-key="${w.trackingKey}"></script>` });
  }));
  r.post('/websites/:id/test', wrap(async (req, res) => {
    const w = await Website.findOne({ _id: req.params.id, workspaceId: req.workspaceId });
    if (!w || !canAccessOrg(req.user, req.workspaceId, w.organizationId)) return res.status(404).json({ error: 'not_found' });
    if (w.technology === 'static') return res.json({ ok: true, note: 'Tracking-only website — no content API.' });
    const cred = w.credentialId ? JSON.parse(vault.decrypt((await EncryptedCredential.findById(w.credentialId)).ciphertext)) : {};
    try {
      const out = await getConnector(w.technology, { baseUrl: w.apiBase || w.url }, cred).testConnection();
      w.status = 'connected'; w.lastError = null;
      res.json(out);
    } catch (e) { w.status = 'error'; w.lastError = e.message; res.status(502).json({ ok: false, error: e.message }); }
    w.lastCheckedAt = new Date(); await w.save();
  }));

  // ── Campaigns (Phase 11) ────────────────────────────────
  const campSchema = z.object({ organizationId: z.string(), name: z.string().min(2).max(160), objective: z.string(), audience: z.string().optional(), countries: z.array(z.string()).default([]), regions: z.array(z.string()).default([]),
    startAt: z.coerce.date().optional(), endAt: z.coerce.date().optional(), budget: z.number().nonnegative().optional(), currency: z.string().default('INR'), description: z.string().optional(), landingPage: z.string().url().optional(),
    platforms: z.array(z.string()).default([]), assignees: z.array(z.string()).default([]), status: z.enum(['planning', 'draft', 'approval', 'active', 'paused', 'completed', 'cancelled']).default('planning') });
  r.get('/campaigns', wrap(async (req, res) => res.json(await Campaign.find({ workspaceId: req.workspaceId, organizationId: { $in: await orgFilter(req) }, ...(req.query.status ? { status: req.query.status } : {}) }).sort({ createdAt: -1 }).lean())));
  r.post('/campaigns', wrap(async (req, res) => {
    const s = campSchema.safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    if (!canAccessOrg(req.user, req.workspaceId, s.data.organizationId) || !can(req.user, req.workspaceId, 'manageCampaigns')) return res.status(403).json({ error: 'forbidden' });
    const c = await Campaign.create({ ...s.data, workspaceId: req.workspaceId });
    await audit(req, 'campaign.create', c._id);
    await queueApi.automationEvent(req.workspaceId, { type: 'campaign_created', campaignId: String(c._id), organizationId: s.data.organizationId });
    res.status(201).json(c);
  }));
  r.patch('/campaigns/:id', wrap(async (req, res) => {
    const s = campSchema.partial().omit({ organizationId: true }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const c = await Campaign.findOne({ _id: req.params.id, workspaceId: req.workspaceId });
    if (!c || !canAccessOrg(req.user, req.workspaceId, c.organizationId) || !can(req.user, req.workspaceId, 'manageCampaigns')) return res.status(404).json({ error: 'not_found' });
    Object.assign(c, s.data); await c.save();
    res.json(c);
  }));
  // One tracked link per selected platform, tagged with consistent UTMs.
  r.post('/campaigns/:id/links', wrap(async (req, res) => {
    const c = await Campaign.findOne({ _id: req.params.id, workspaceId: req.workspaceId }).lean();
    if (!c || !canAccessOrg(req.user, req.workspaceId, c.organizationId)) return res.status(404).json({ error: 'not_found' });
    const org = await Organization.findById(c.organizationId).lean();
    if (!c.landingPage || !isAllowedDestination(c.landingPage, org.verifiedDomains)) return res.status(422).json({ error: 'landing_page_not_verified' });
    res.status(201).json(await createCampaignLinks(c, req.user.id, config));
  }));
  r.get('/campaigns/:id/performance', wrap(async (req, res) => {
    const c = await Campaign.findOne({ _id: req.params.id, workspaceId: req.workspaceId }).lean();
    if (!c || !canAccessOrg(req.user, req.workspaceId, c.organizationId)) return res.status(404).json({ error: 'not_found' });
    const ev = await TrackingEvent.aggregate([{ $match: { campaignId: c._id, traffic: 'human' } }, { $group: { _id: '$type', n: { $sum: 1 }, u: { $addToSet: '$visitor' } } }]);
    const g = Object.fromEntries(ev.map((e) => [e._id, { total: e.n, unique: e.u.length }]));
    const leads = (g.form_submit?.total || 0) + (g.conversion?.total || 0);
    const clicks = g.click?.total || 0;
    res.json({ clicks, uniqueClicks: g.click?.unique || 0, landingVisits: g.page_view?.total || 0, leads, conversionRate: clicks ? leads / clicks : null, costPerLead: c.budget && leads ? c.budget / leads : null, posts: await ContentItem.countDocuments({ campaignId: c._id }) });
  }));

  // ── Analytics (Phase 10) ────────────────────────────────
  r.get('/analytics/growth', wrap(async (req, res) => {
    const orgs = (await orgFilter(req)).map(oid);
    const snaps = await AnalyticsSnapshot.find({ workspaceId: req.workspaceId, organizationId: { $in: orgs }, date: { $gte: day(Date.now() - 70 * 864e5) } }).lean();
    res.json(followerGrowth(snaps, { today: day(Date.now()) }));
  }));
  r.get('/analytics/compare', wrap(async (req, res) => {
    const s = z.object({ aFrom: z.string(), aTo: z.string(), bFrom: z.string(), bTo: z.string() }).safeParse(req.query);
    if (!s.success) return bad(res, s.error);
    const orgs = (await orgFilter(req)).map(oid);
    const snaps = await AnalyticsSnapshot.find({ workspaceId: req.workspaceId, organizationId: { $in: orgs }, date: { $gte: [s.data.aFrom, s.data.bFrom].sort()[0], $lte: [s.data.aTo, s.data.bTo].sort().at(-1) } }).lean();
    res.json(comparePeriods(snaps, { from: s.data.aFrom, to: s.data.aTo }, { from: s.data.bFrom, to: s.data.bTo }));
  }));
  r.get('/analytics/website', wrap(async (req, res) => {
    const orgs = (await orgFilter(req)).map(oid);
    const since = new Date(String(req.query.from || day(Date.now() - 30 * 864e5)));
    const m = { workspaceId: oid(req.workspaceId), organizationId: { $in: orgs }, traffic: 'human', at: { $gte: since }, ...(req.query.websiteId ? { websiteId: oid(req.query.websiteId) } : {}) };
    const grp = (field) => [{ $match: { ...m, type: 'page_view' } }, { $group: { _id: field, n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 20 }];
    const [r0] = await TrackingEvent.aggregate([{ $facet: {
      totals: [{ $match: m }, { $group: { _id: '$type', n: { $sum: 1 }, v: { $addToSet: '$visitor' } } }],
      sessions: [{ $match: { ...m, type: 'page_view' } }, { $group: { _id: { v: '$visitor', d: { $dateToString: { date: '$at', format: '%Y-%m-%d' } } } } }, { $count: 'n' }],
      sources: grp({ $ifNull: ['$utm.utm_source', { $ifNull: ['$referrerHost', 'direct'] }] }), landing: grp('$path'), devices: grp('$device'), countries: grp('$country'),
      byWebsite: [{ $match: { ...m, type: 'page_view' } }, { $group: { _id: '$websiteId', n: { $sum: 1 } } }],
    } }]);
    const t = Object.fromEntries(r0.totals.map((x) => [x._id, { n: x.n, unique: x.v.length }]));
    const sessions = r0.sessions[0]?.n || 0, conv = (t.form_submit?.n || 0) + (t.conversion?.n || 0);
    const map = (a) => a.map((x) => ({ key: x._id ?? 'unknown', count: x.n }));
    res.json({ pageViews: t.page_view?.n || 0, uniqueVisitorDays: sessions, sessions, formSubmissions: t.form_submit?.n || 0, conversions: conv, conversionRate: sessions ? conv / sessions : null, trackedClicks: t.click?.n || 0, sources: map(r0.sources), landingPages: map(r0.landing), devices: map(r0.devices), countries: map(r0.countries), byWebsite: map(r0.byWebsite),
      note: 'Sessions = unique visitor per day (no cookies). Unique visitors cannot be linked across days by design.' });
  }));
  r.get('/analytics/creatives', wrap(async (req, res) => {
    const orgs = await orgFilter(req);
    const org = orgs.length === 1 ? await Organization.findById(orgs[0]).lean() : null;
    const items = await ContentItem.find({ workspaceId: req.workspaceId, organizationIds: { $in: orgs }, status: { $in: ['published', 'partially_published'] } }).sort({ scheduledAt: -1 }).limit(100).lean();
    const ids = items.map((i) => i._id);
    const [clicks, conv, metrics] = await Promise.all([
      TrackingEvent.aggregate([{ $match: { contentItemId: { $in: ids }, type: 'click', traffic: 'human' } }, { $group: { _id: '$contentItemId', n: { $sum: 1 }, c: { $push: '$country' } } }]),
      TrackingEvent.aggregate([{ $match: { contentItemId: { $in: ids }, type: { $in: ['form_submit', 'conversion'] }, traffic: 'human' } }, { $group: { _id: '$contentItemId', n: { $sum: 1 } } }]),
      PublishingResult.aggregate([{ $match: { contentItemId: { $in: ids }, ok: true } }, { $group: { _id: '$contentItemId', platforms: { $addToSet: '$platform' }, impressions: { $sum: '$metrics.impressions' }, engagement: { $sum: '$metrics.engagement' }, shares: { $sum: '$metrics.shares' }, saves: { $sum: '$metrics.saves' } } }]),
    ]);
    const by = (a) => Object.fromEntries(a.map((x) => [String(x._id), x]));
    const C = by(clicks), V = by(conv), M = by(metrics);
    res.json(items.map((i) => {
      const k = String(i._id), countries = (C[k]?.c || []).filter(Boolean).reduce((m, c) => ((m[c] = (m[c] || 0) + 1), m), {});
      const row = { id: k, title: i.title || (i.caption || '').slice(0, 60), mediaIds: i.mediaIds, platforms: M[k]?.platforms || [], impressions: M[k]?.impressions || null, engagement: M[k]?.engagement || null, shares: M[k]?.shares || null, saves: M[k]?.saves || null, clicks: C[k]?.n || 0, conversions: V[k]?.n || 0, countries };
      return { ...row, ...evaluateCreative(row, { ...DEFAULT_THRESHOLDS, ...(org?.creativeThresholds || {}) }) };
    }));
  }));
  r.post('/analytics/creatives/compare', wrap(async (req, res) => {
    const s = z.object({ a: z.record(z.any()), b: z.record(z.any()), objective: z.enum(['awareness', 'engagement', 'traffic', 'conversions', 'clicks']).default('traffic') }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    res.json(compareCreatives(s.data.a, s.data.b, s.data.objective));
  }));

  // ── Automations (Phase 11) ──────────────────────────────
  const wfSchema = z.object({ name: z.string().min(2), organizationId: z.string().optional(), enabled: z.boolean().default(false), trigger: z.object({ event: z.string(), params: z.record(z.any()).optional() }),
    steps: z.array(z.object({ kind: z.enum(['condition', 'action', 'delay', 'approval', 'complete']), params: z.record(z.any()).default({}) })).max(30) });
  r.get('/automations', wrap(async (req, res) => res.json(await AutomationWorkflow.find({ workspaceId: req.workspaceId }).sort({ createdAt: -1 }).lean())));
  r.post('/automations', wrap(async (req, res) => {
    if (!hasAtLeast(req.user, req.workspaceId, 'manager')) return res.status(403).json({ error: 'manager_only' });
    const s = wfSchema.safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const errors = validateWorkflow(s.data);
    if (errors.length) return res.status(422).json({ error: 'invalid_workflow', errors });
    res.status(201).json(await AutomationWorkflow.create({ ...s.data, workspaceId: req.workspaceId }));
  }));
  r.put('/automations/:id', wrap(async (req, res) => {
    if (!hasAtLeast(req.user, req.workspaceId, 'manager')) return res.status(403).json({ error: 'manager_only' });
    const s = wfSchema.safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const errors = validateWorkflow(s.data);
    if (errors.length) return res.status(422).json({ error: 'invalid_workflow', errors });
    res.json(await AutomationWorkflow.findOneAndUpdate({ _id: req.params.id, workspaceId: req.workspaceId }, s.data, { new: true }).lean());
  }));
  r.post('/automations/:id/toggle', wrap(async (req, res) => {
    const w = await AutomationWorkflow.findOne({ _id: req.params.id, workspaceId: req.workspaceId });
    if (!w) return res.status(404).json({ error: 'not_found' });
    w.enabled = !w.enabled; await w.save(); res.json(w);
  }));
  r.post('/automations/:id/duplicate', wrap(async (req, res) => {
    const w = await AutomationWorkflow.findOne({ _id: req.params.id, workspaceId: req.workspaceId }).lean();
    if (!w) return res.status(404).json({ error: 'not_found' });
    const { _id, createdAt, updatedAt, ...rest } = w;
    res.status(201).json(await AutomationWorkflow.create({ ...rest, name: `${w.name} (copy)`, enabled: false }));
  }));
  r.get('/automations/:id/executions', wrap(async (req, res) => res.json(await AutomationExecution.find({ workflowId: req.params.id, workspaceId: req.workspaceId }).sort({ createdAt: -1 }).limit(50).lean())));

  // ── Reports (Phase 12) ──────────────────────────────────
  fs.mkdirSync(path.join(storageDir, 'reports'), { recursive: true });
  r.post('/reports', wrap(async (req, res) => {
    const s = z.object({ type: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'annual', 'campaign', 'organization', 'social', 'website', 'creative']), organizationId: z.string(), format: z.enum(['pdf', 'xlsx', 'csv']), from: z.string().optional(), to: z.string().optional(), campaignId: z.string().optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    if (!canAccessOrg(req.user, req.workspaceId, s.data.organizationId)) return res.status(403).json({ error: 'forbidden_organization' });
    const period = s.data.from && s.data.to ? { from: s.data.from, to: s.data.to } : periodFor(['campaign', 'organization', 'social', 'website', 'creative'].includes(s.data.type) ? 'monthly' : s.data.type);
    const report = await buildReport({ workspaceId: req.workspaceId, organizationId: s.data.organizationId, type: s.data.type, period, campaignId: s.data.campaignId });
    const buf = s.data.format === 'csv' ? Buffer.from(toCsv(report)) : s.data.format === 'xlsx' ? await toXlsx(report) : await toPdf(report);
    const key = `${crypto.randomUUID()}.${s.data.format}`;
    fs.writeFileSync(path.join(storageDir, 'reports', key), buf);
    const run = await ReportRun.create({ workspaceId: req.workspaceId, organizationId: s.data.organizationId, type: s.data.type, period, format: s.data.format, storageKey: key, status: 'ready', requestedBy: req.user.id });
    res.status(201).json(run);
  }));
  r.get('/reports', wrap(async (req, res) => res.json(await ReportRun.find({ workspaceId: req.workspaceId, organizationId: { $in: await orgFilter(req) } }).sort({ createdAt: -1 }).limit(100).lean())));
  r.get('/reports/:id/download', wrap(async (req, res) => {
    const run = await ReportRun.findOne({ _id: req.params.id, workspaceId: req.workspaceId }).lean();
    if (!run || !canAccessOrg(req.user, req.workspaceId, run.organizationId)) return res.status(404).json({ error: 'not_found' });
    const types = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv' };
    res.type(types[run.format]).attachment(`sampbuzz-${run.type}-${run.period.from}-${run.period.to}.${run.format}`).sendFile(path.join(storageDir, 'reports', run.storageKey));
  }));
  r.post('/reports/schedules', wrap(async (req, res) => {
    const s = z.object({ type: z.enum(['daily', 'weekly', 'monthly', 'quarterly']), organizationId: z.string(), format: z.enum(['pdf', 'xlsx', 'csv']) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    if (!canAccessOrg(req.user, req.workspaceId, s.data.organizationId)) return res.status(403).json({ error: 'forbidden_organization' });
    const cron = { daily: '30 3 * * *', weekly: '30 3 * * 1', monthly: '30 3 1 * *', quarterly: '30 3 1 1,4,7,10 *' }[s.data.type]; // 09:00 IST
    const run = await ReportRun.create({ ...s.data, workspaceId: req.workspaceId, status: 'scheduled', schedule: cron, requestedBy: req.user.id });
    await queueApi.scheduleReport(String(run._id), cron);
    res.status(201).json(run);
  }));

  // ── Notifications (Phase 12) ────────────────────────────
  r.get('/notifications', wrap(async (req, res) => res.json(await Notification.find({ workspaceId: req.workspaceId, userId: req.user.id }).sort({ createdAt: -1 }).limit(100).lean())));
  r.post('/notifications/:id/read', wrap(async (req, res) => { await Notification.updateOne({ _id: req.params.id, userId: req.user.id }, { readAt: new Date() }); res.sendStatus(204); }));
  r.post('/notifications/read-all', wrap(async (req, res) => { await Notification.updateMany({ workspaceId: req.workspaceId, userId: req.user.id, readAt: null }, { readAt: new Date() }); res.sendStatus(204); }));
  r.put('/me/notification-prefs', wrap(async (req, res) => {
    const prefs = z.record(z.boolean()).safeParse(req.body);
    if (!prefs.success) return bad(res, prefs.error);
    await User.updateOne({ _id: req.user.id }, { notificationPrefs: prefs.data });
    res.json(prefs.data);
  }));
  return r;
}

export async function createCampaignLinks(c, userId, config) {
  const out = [];
  for (const p of c.platforms?.length ? c.platforms : ['website']) {
    const utm = { utm_source: p, utm_medium: p === 'website' ? 'referral' : 'social', utm_campaign: c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) };
    let link;
    for (let i = 0; i < 5 && !link; i++) { try { link = await CampaignLink.create({ workspaceId: c.workspaceId, organizationId: c.organizationId, campaignId: c._id, slug: newSlug(), destination: c.landingPage, utm, sourcePlatform: p, createdBy: userId }); } catch (e) { if (e.code !== 11000) throw e; } }
    out.push({ ...link.toObject(), shortUrl: `${config.shortLinkBase}/r/${link.slug}`, finalUrl: buildDestination(link.destination, utm) });
  }
  return out;
}
