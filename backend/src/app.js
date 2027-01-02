// Express application factory. Dependencies are injected so the same app runs against MongoDB +
// BullMQ in production and against in-memory fakes in automated tests.
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { requireAuth } from './auth/oidc.js';
import { requireWorkspace, requireOrg, requirePermission, canAccessOrg, hasAtLeast, can } from './auth/rbac.js';
import { PLATFORMS, RULES } from './connectors/registry.js';
import { checkAll } from './connectors/compatibility.js';
import { buildDestination, isAllowedDestination, classifyRequest, deviceCategory, visitorHash, newSlug, referrerHost } from './lib/tracking.js';
import { aggregateStatus, idempotencyKey, canTransition, zonedToUtc } from './publishing/status.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bad = (res, e) => res.status(400).json({ error: 'validation_failed', details: e.issues ?? String(e.message) });

// extra = { public: [router], authed: [router], workspace: [router] } — Mongo-backed module routers (server.js)
// isPaidApproved(workspaceId, platform) → whether a Console Admin approved spend for a paid API.
export function createApp({ config, repo, verifyToken, resolveUser, enqueue = async () => {}, extra = {}, isPaidApproved = async () => false, staticMediaDir }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 2)); // outer publicweb proxy + sampbuzz gateway
  app.use(helmet());
  const keepRaw = (req, _res, buf) => { if (req.originalUrl.startsWith('/api/v1/pay/') || req.originalUrl.startsWith('/api/v1/webhooks/')) req.rawBody = buf; }; // payment/WhatsApp webhooks are signed over the exact bytes
  const jsonSmall = express.json({ limit: '1mb', verify: keepRaw }), jsonUpload = express.json({ limit: '12mb' });
  app.use((req, res, next) => (/^\/api\/v1\/(portal\/[^/]+\/creatives|ads\/creatives|designs(\/[^/]+)?)$/.test(req.path) ? jsonUpload : jsonSmall)(req, res, next)); // client creative uploads may be larger

  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  // Published media must be publicly fetchable by Instagram/Threads/Pinterest/Facebook.
  // File names are SHA-256 hashes, so they cannot be guessed or enumerated.
  if (staticMediaDir) app.use('/m', express.static(staticMediaDir, { index: false, dotfiles: 'deny', immutable: true, maxAge: '30d', setHeaders: (res) => res.set('Cross-Origin-Resource-Policy', 'cross-origin') }));
  for (const r of extra.public || []) app.use('/api/v1', r);

  // ── Public: tracked short-link redirect ───────────────────────────────────
  const redirectLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
  app.all('/r/:slug', redirectLimiter, async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) return res.sendStatus(405);
    const link = await repo.findLinkBySlug(req.params.slug);
    if (!link) return res.status(404).type('text/plain').send('This link is not active.');
    const ua = req.get('user-agent') || '';
    const traffic = classifyRequest({ method: req.method, userAgent: ua, purpose: req.get('purpose') || req.get('sec-purpose') || '' });
    // Fire-and-forget: a tracking failure must never block the visitor's redirect.
    repo.recordEvent({
      workspaceId: link.workspaceId, organizationId: link.organizationId, linkId: link._id, campaignId: link.campaignId, contentItemId: link.contentItemId,
      type: 'click', traffic, visitor: visitorHash(config.trackingSecret, req.ip, ua), sourcePlatform: link.sourcePlatform || link.utm?.utm_source,
      device: deviceCategory(ua), country: req.get('cf-ipcountry') || req.get('x-country-code') || undefined, // set by the edge/proxy if available
      referrerHost: referrerHost(req.get('referer')), utm: link.utm,
    }).catch(() => {});
    res.set('Cache-Control', 'no-store').redirect(302, buildDestination(link.destination, link.utm));
  });

  // ── Public: first-party website tracker ───────────────────────────────────
  app.get('/sb.js', (_req, res) => res.set({ 'Cache-Control': 'public, max-age=3600', 'Cross-Origin-Resource-Policy': 'cross-origin' }).sendFile(path.join(here, '..', 'public', 'sb.js')));
  const collectSchema = z.object({ k: z.string().min(8).max(64), t: z.enum(['page_view', 'form_submit', 'conversion', 'custom']), n: z.string().max(80).optional(), p: z.string().max(500).optional(), r: z.string().max(500).optional(), u: z.record(z.string().max(120)).optional() });
  app.options('/api/v1/collect', (req, res) => res.set({ 'Access-Control-Allow-Origin': req.get('origin') || '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }).sendStatus(204));
  app.post('/api/v1/collect', express.text({ type: '*/*', limit: '4kb' }), rateLimit({ windowMs: 60_000, limit: 300 }), async (req, res) => {
    let body;
    try { body = collectSchema.parse(typeof req.body === 'string' ? JSON.parse(req.body) : req.body); } catch { return res.sendStatus(400); }
    const site = await repo.findWebsiteByTrackingKey(body.k);
    if (!site) return res.sendStatus(404);
    const origin = req.get('origin');
    if (origin && site.url && new URL(site.url).hostname !== new URL(origin).hostname) return res.sendStatus(403);
    if (origin) res.set('Access-Control-Allow-Origin', origin);
    if (req.get('dnt') === '1' || req.get('sec-gpc') === '1') return res.sendStatus(204); // respect browser privacy signals
    const ua = req.get('user-agent') || '';
    await repo.recordEvent({ workspaceId: site.workspaceId, organizationId: site.organizationId, websiteId: site._id, type: body.t, name: body.n, path: body.p, referrerHost: referrerHost(body.r), utm: body.u,
      traffic: classifyRequest({ userAgent: ua }), device: deviceCategory(ua), visitor: visitorHash(config.trackingSecret, req.ip, ua) });
    res.sendStatus(204);
  });

  // ── Authenticated API ─────────────────────────────────────────────────────
  const api = express.Router();
  api.use(requireAuth(verifyToken, resolveUser));
  // Accounts that must set up 2-step verification can only reach the setup endpoints until they do.
  api.use((req, res, next) => (req.claims?.mfa_setup && !/^\/(me$|auth\/(2fa|change-password|social\/[a-z]+\/link))/.test(req.path) ? res.status(403).json({ error: 'mfa_setup_required', message: 'Set up 2-step verification to continue.' }) : next()));
  api.get('/me', (req, res) => res.json({ ...req.user, mfaSetupRequired: !!req.claims?.mfa_setup }));

  api.get('/integrations/capabilities', (_req, res) => res.json(Object.entries(PLATFORMS).map(([key, p]) => ({ key, ...p, rules: RULES[key] }))));

  api.post('/compatibility/check', (req, res) => {
    const s = z.object({ platforms: z.array(z.string()).min(1), variant: z.object({ caption: z.string().default(''), title: z.string().optional(), link: z.string().optional(), boardId: z.string().optional(), templateName: z.string().optional(), asShort: z.boolean().optional(), media: z.array(z.object({ type: z.enum(['image', 'video', 'document']), format: z.string().optional(), durationSec: z.number().optional(), width: z.number().optional(), height: z.number().optional() })).default([]) }) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    res.json(checkAll(s.data.platforms, s.data.variant));
  });

  for (const r of extra.authed || []) api.use(r);
  const ws = express.Router();
  ws.use(requireWorkspace());
  const visibleOrgIds = async (req) => (await repo.listOrgs(req.workspaceId)).filter((o) => canAccessOrg(req.user, req.workspaceId, o._id)).map((o) => String(o._id));

  ws.get('/organizations', async (req, res) => res.json(await repo.listOrgs(req.workspaceId, await visibleOrgIds(req))));
  ws.post('/organizations', async (req, res) => {
    if (!hasAtLeast(req.user, req.workspaceId, 'super_workspace')) return res.status(403).json({ error: 'super_workspace_only' });
    const s = z.object({ name: z.string().min(2).max(120), slug: z.string().regex(/^[a-z0-9-]{2,60}$/), websiteUrl: z.string().url().optional(), verifiedDomains: z.array(z.string()).default([]), timezone: z.string().default('Asia/Kolkata'), colors: z.array(z.string()).default([]) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const { colors, ...rest } = s.data;
    const org = await repo.createOrg({ ...rest, branding: { colors }, workspaceId: req.workspaceId });
    await repo.audit({ workspaceId: req.workspaceId, userId: req.user.id, action: 'organization.create', targetId: String(org._id) });
    res.status(201).json(org);
  });

  ws.get('/links', async (req, res) => res.json(await repo.listLinks(req.workspaceId, await visibleOrgIds(req))));
  ws.post('/links', requireOrg(), requirePermission('manageCampaigns'), async (req, res) => {
    const s = z.object({ organizationId: z.string(), destination: z.string().url(), campaignId: z.string().optional(), contentItemId: z.string().optional(), sourcePlatform: z.string().optional(),
      utm: z.object({ utm_source: z.string().max(80).optional(), utm_medium: z.string().max(80).optional(), utm_campaign: z.string().max(120).optional(), utm_content: z.string().max(120).optional(), utm_term: z.string().max(120).optional() }).default({}) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const org = await repo.getOrg(req.workspaceId, s.data.organizationId);
    if (!org) return res.status(404).json({ error: 'organization_not_found' });
    if (!isAllowedDestination(s.data.destination, org.verifiedDomains)) return res.status(422).json({ error: 'destination_not_verified', message: 'Destination must be on one of the organization\'s verified domains.' });
    for (let i = 0; i < 5; i++) {
      try {
        const link = await repo.createLink({ ...s.data, workspaceId: req.workspaceId, slug: newSlug(), createdBy: req.user.id });
        return res.status(201).json({ ...link, shortUrl: `${config.shortLinkBase}/r/${link.slug}`, finalUrl: buildDestination(link.destination, link.utm) });
      } catch (e) { if (e.code !== 11000) throw e; }
    }
    res.status(500).json({ error: 'slug_generation_failed' });
  });
  ws.get('/links/:id/stats', async (req, res) => {
    const link = await repo.getLink(req.workspaceId, req.params.id);
    if (!link || !canAccessOrg(req.user, req.workspaceId, link.organizationId)) return res.status(404).json({ error: 'not_found' });
    res.json(await repo.linkStats(link._id));
  });

  // Content: create once → per-target variants with compatibility results.
  const contentSchema = z.object({ organizationIds: z.array(z.string()).min(1), type: z.string().default('post'), title: z.string().max(200).optional(), caption: z.string().max(70000).default(''), link: z.string().url().optional(), mediaIds: z.array(z.string()).default([]), campaignId: z.string().optional(),
    targets: z.array(z.object({ platform: z.string(), socialAccountId: z.string().optional(), websiteId: z.string().optional(), caption: z.string().optional(), title: z.string().optional(), boardId: z.string().optional(), media: z.array(z.any()).default([]),
      templateName: z.string().optional(), language: z.string().optional(), variables: z.array(z.string()).optional() })).min(1) });
  ws.post('/content', requireOrg((req) => req.body?.organizationIds), async (req, res) => {
    const s = contentSchema.safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const d = s.data;
    const variants = [];
    for (const t of d.targets) {
      const v = { platform: t.platform, socialAccountId: t.socialAccountId, websiteId: t.websiteId, caption: t.caption ?? d.caption, title: t.title ?? d.title, link: d.link, boardId: t.boardId, media: t.media, mediaIds: d.mediaIds, templateName: t.templateName, extra: t.templateName ? { templateName: t.templateName, language: t.language || 'en', variables: t.variables || [] } : undefined };
      variants.push({ ...v, compatibility: checkAll([t.platform], v, { approvedSpend: await isPaidApproved(req.workspaceId, t.platform) })[0] });
    }
    const { item, variants: saved } = await repo.createContent({ workspaceId: req.workspaceId, organizationIds: d.organizationIds, type: d.type, title: d.title, caption: d.caption, link: d.link, mediaIds: d.mediaIds, campaignId: d.campaignId, createdBy: req.user.id }, variants);
    await repo.audit({ workspaceId: req.workspaceId, userId: req.user.id, action: 'content.create', targetId: String(item._id) });
    res.status(201).json({ item, variants: saved });
  });

  const transition = (to, guard) => async (req, res) => {
    const item = await repo.getContent(req.workspaceId, req.params.id);
    if (!item || !item.organizationIds.every((o) => canAccessOrg(req.user, req.workspaceId, o))) return res.status(404).json({ error: 'not_found' });
    if (guard && !guard(req)) return res.status(403).json({ error: 'not_allowed' });
    if (!canTransition(item.status, to)) return res.status(409).json({ error: 'invalid_transition', from: item.status, to });
    const approvals = to === 'approved' || (item.status === 'pending_approval' && to === 'draft') ? [...(item.approvals || []), { by: req.user.id, decision: to === 'approved' ? 'approved' : 'rejected', note: req.body?.note, at: new Date() }] : item.approvals;
    const updated = await repo.updateContent(item._id, { status: to, approvals });
    await repo.audit({ workspaceId: req.workspaceId, userId: req.user.id, action: `content.${to}`, targetId: String(item._id) });
    res.json(updated);
  };
  ws.post('/content/:id/submit', transition('pending_approval'));
  ws.post('/content/:id/approve', transition('approved', (req) => can(req.user, req.workspaceId, 'approve')));
  ws.post('/content/:id/reject', transition('draft', (req) => can(req.user, req.workspaceId, 'approve')));

  // Schedule / publish now: one job per target; idempotency keys make repeated calls safe.
  async function queueContent(req, res, runAt, action) {
    const item = await repo.getContent(req.workspaceId, req.params.id);
    if (!item || !item.organizationIds.every((o) => canAccessOrg(req.user, req.workspaceId, o))) return res.status(404).json({ error: 'not_found' });
    // Organizations whose approval policy is "not required" may schedule straight from draft.
    const orgs = await Promise.all(item.organizationIds.map((o) => repo.getOrg(req.workspaceId, o)));
    const approvalNeeded = orgs.some((o) => o?.approvalPolicy?.required !== false);
    if (!canTransition(item.status, 'scheduled') && !(item.status === 'draft' && !approvalNeeded)) return res.status(409).json({ error: 'needs_approval_first', status: item.status });
    const variants = await repo.getVariants(item._id);
    const results = [];
    for (const v of variants) {
      const key = idempotencyKey({ contentItemId: item._id, targetId: v.socialAccountId || v.websiteId || v.platform, version: v.version });
      if (v.compatibility?.status === 'blocked') { results.push({ platform: v.platform, skipped: true, reason: v.compatibility.issues.filter((i) => i.level === 'error').map((i) => i.message) }); continue; }
      const { job, created } = await repo.upsertJob({ workspaceId: req.workspaceId, contentItemId: item._id, variantId: v._id, platform: v.platform, idempotencyKey: key, runAt });
      if (created) await enqueue({ idempotencyKey: key, runAt, payload: { jobId: String(job._id), variantId: String(v._id), platform: v.platform } });
      results.push({ platform: v.platform, jobId: job._id, duplicate: !created });
    }
    const states = (await repo.jobsFor(item._id)).map((j) => j.state);
    const updated = await repo.updateContent(item._id, { status: states.length ? aggregateStatus(states) : item.status, scheduledAt: runAt });
    await repo.audit({ workspaceId: req.workspaceId, userId: req.user.id, action: action, targetId: String(item._id) });
    res.json({ item: updated, runAt, results });
  }
  ws.post('/content/:id/schedule', requirePermission('publish'), async (req, res) => {
    const s = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/), timezone: z.string() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    return queueContent(req, res, zonedToUtc(s.data.date, s.data.time, s.data.timezone), 'content.schedule');
  });
  ws.post('/content/:id/publish-now', requirePermission('publish'), (req, res) => queueContent(req, res, new Date(), 'content.publish_now'));

  ws.get('/dashboard/summary', async (req, res) => res.json(await repo.countSummary(req.workspaceId)));
  for (const r of extra.workspace || []) ws.use(r);

  api.use(ws);
  app.use('/api/v1', api);
  app.use((err, _req, res, _next) => { if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message }); console.error(err); res.status(500).json({ error: 'internal_error' }); });
  return app;
}
