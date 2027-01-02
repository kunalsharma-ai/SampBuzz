// Background worker: publishing, automations, daily analytics sync and scheduled reports.
// Runs as its own container so none of this work blocks the API.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig } from './config.js';
import { connectDb, PublishingJob, PublishingResult, ContentVariant, ContentItem, SocialAccount, Website, EncryptedCredential, MediaAsset, ApiUsageLog, AnalyticsSnapshot, Workspace, AutomationWorkflow, AutomationExecution, OrganizationMember, ReportRun, CampaignLink, Campaign, Notification, WhatsAppContact } from './models/index.js';
import { tokenAlerts } from './lib/alerts.js';
import { createConnection, createPublishWorker, createQueueApi, QUEUES } from './publishing/queue.js';
import { aggregateStatus } from './publishing/status.js';
import { getConnector } from './connectors/index.js';
import { refreshAccessToken, PROVIDER_FOR } from './connectors/http.js';
import { createVault } from './lib/vault.js';
import { runWorkflow } from './automation/engine.js';
import { buildReport } from './reports/build.js';
import { toCsv, toXlsx, toPdf, periodFor } from './reports/render.js';
import { createCampaignLinks } from './routes/operations.js';
import { notify } from './routes/util.js';
import { createAppKeys, currentEnv } from './lib/appkeys.js';
import { createMongoAdsStore } from './ads/store.js';

const config = loadConfig();
await connectDb(config.mongoUri);
const vault = createVault(config.vault);
// Keys saved in Setup → Connect apps; reloaded every minute so admin changes apply without a restart.
const adsStore = await createMongoAdsStore();
const appKeys = createAppKeys({ store: adsStore, vault });
await appKeys.load();
const paidFor = async (ws) => Object.fromEntries(Object.entries((await Workspace.findById(ws, { features: 1 }).lean())?.features || {}).filter(([k]) => k.startsWith('paid:')).map(([k, v]) => [k.slice(5), !!v]));
import('./ads/paidsocial.js').then(({ runPaidSocial }) => {
  // Paid social (Meta Ads): launch approved campaigns, mirror pause/resume, sync insights and charge wallets — hourly.
  let busy = false;
  const tick = async () => { if (busy) return; busy = true; try { const r = await runPaidSocial({ store: adsStore, env: currentEnv(), paidGet: paidFor, storageDir: config.storageDir }); if (r.created || r.synced || r.errors.length) console.log('paid social', r); } catch (e) { console.error('paid social failed', e.message); } finally { busy = false; } };
  setTimeout(tick, 60000).unref(); setInterval(tick, 60 * 60000).unref();
});
import('./ads/clientsocial.js').then(({ runClientSocial }) => {
  // Clients' own social pages: post approved own_social campaigns (every 5 minutes, once per page).
  let busy = false;
  setInterval(async () => { if (busy) return; busy = true; try { const r = await runClientSocial({ store: adsStore, vault, mediaBase: config.mediaPublicBase || config.publicBaseUrl, storageDir: config.storageDir }); if (r.posted || r.failed) console.log('client social', r); } catch (e) { console.error('client social failed', e.message); } finally { busy = false; } }, 5 * 60000).unref();
});
import('./ads/flat.js').then(({ runFlatBilling }) => {
  // Flat-rate campaigns: charge each day's fee once (checked every 30 minutes; the day is claimed atomically).
  const tick = () => runFlatBilling({ store: adsStore }).then((r) => r.charged && console.log('flat billing', r)).catch((e) => console.error('flat billing failed', e.message));
  tick(); setInterval(tick, 30 * 60000).unref();
});
import('./ads/messaging.js').then(({ runMemberSends }) => {
  // Email / WhatsApp ads to opted-in members: one pass every 5 minutes (at most 200 per campaign per channel).
  let busy = false;
  setInterval(async () => {
    if (busy) return; busy = true;
    try {
      const r = await runMemberSends({ store: adsStore, env: currentEnv(), vault, secret: config.trackingSecret, baseUrl: config.publicBaseUrl, mediaBase: config.mediaPublicBase || config.publicBaseUrl, paidGet: paidFor });
      if (r.sent || r.failed) console.log('member sends', r);
    } catch (e) { console.error('member sends failed', e.message); } finally { busy = false; }
  }, 5 * 60000).unref();
});
setInterval(() => appKeys.load().catch((e) => console.error('app keys reload failed', e.message)), 60000).unref();
const conn = createConnection(config.redisUrl);
const queueApi = createQueueApi(conn, config.publishing);
await queueApi.ensureAnalyticsSchedule();

const COST = { x: (v) => (/https?:\/\//.test(v.caption || '') || v.link ? 0.2 : 0.015) }; // pay-per-use (Dec 2026 rates)
const UNITS = { youtube: 1600 };
const loadMedia = (m) => fs.promises.readFile(path.join(config.storageDir, 'media', m.storageKey));

async function credentialsFor(target) {
  const cred = target?.credentialId ? await EncryptedCredential.findById(target.credentialId) : null;
  if (!cred) return {};
  let c = JSON.parse(vault.decrypt(cred.ciphertext));
  // Refresh OAuth tokens that expire within 10 minutes (and store the new ones encrypted).
  const provider = PROVIDER_FOR[target.platform];
  if (provider && c.refreshToken && c.expiresAt && new Date(c.expiresAt).getTime() < Date.now() + 600000) {
    try {
      const n = await refreshAccessToken(provider, { refreshToken: c.refreshToken });
      c = { ...c, ...n };
      cred.ciphertext = vault.encrypt(JSON.stringify(c)); await cred.save();
      await SocialAccount.updateOne({ _id: target._id }, { tokenExpiresAt: n.expiresAt, status: 'connected' });
    } catch (e) {
      await SocialAccount.updateOne({ _id: target._id }, { status: 'needs_reauth', lastError: e.message });
      throw Object.assign(new Error(`Token refresh failed — re-authorize ${target.name}`), { retryable: false });
    }
  }
  return c;
}

async function handlePublish(job) {
  const pj = await PublishingJob.findById(job.data.jobId);
  if (!pj || ['succeeded', 'cancelled'].includes(pj.state)) return { skipped: true }; // already done → never publish twice
  pj.state = 'running'; pj.attempts = job.attemptsMade + 1; await pj.save();
  await refresh(pj.contentItemId);
  const v = await ContentVariant.findById(pj.variantId).lean();
  const target = v.socialAccountId ? await SocialAccount.findById(v.socialAccountId).lean() : await Website.findById(v.websiteId).lean();
  const ws = await Workspace.findById(pj.workspaceId).lean();
  const item = await ContentItem.findById(pj.contentItemId).lean();
  const assets = await MediaAsset.find({ _id: { $in: v.mediaIds?.length ? v.mediaIds : item.mediaIds || [] } }).lean();
  const media = assets.map((a) => ({ id: String(a._id), type: a.type, storageKey: a.storageKey, url: `${config.mediaPublicBase}/m/${a.storageKey}`, mime: a.type === 'video' ? 'video/mp4' : undefined }));
  try {
    if (target?.status && !['connected', 'tracking_only', 'untested'].includes(target.status) && target.mode !== 'manual') throw Object.assign(new Error(`${target.name || v.platform} is ${target.status}`), { retryable: false });
    const credentials = await credentialsFor(target ? { ...target, platform: v.platform } : null);
    const connector = getConnector(v.platform, { mode: target?.mode, baseUrl: target?.apiBase || target?.url, approvedSpend: !!ws?.features?.[`paid:${v.platform}`] }, credentials, { loadMedia });
    let caption = v.caption;
    if (v.trackedLinkId) { const l = await CampaignLink.findById(v.trackedLinkId).lean(); if (l) caption = `${caption}\n${config.shortLinkBase}/r/${l.slug}`; }
    const recipients = v.platform === 'whatsapp' ? await WhatsAppContact.find({ organizationId: target?.organizationId, optedOutAt: null }).lean() : undefined;
    const r = await connector.publish({ accountExternalId: target?.externalId, title: v.title, caption, html: caption, link: v.link, boardId: v.boardId, media, idempotencyKey: pj.idempotencyKey, scheduledAt: undefined,
      templateName: v.extra?.templateName, language: v.extra?.language, variables: v.extra?.variables, recipients });
    pj.state = r.manual ? 'manual_required' : 'succeeded';
    await PublishingResult.create({ workspaceId: pj.workspaceId, jobId: pj._id, contentItemId: pj.contentItemId, platform: v.platform, ok: !r.manual, manual: !!r.manual, exportPackage: r.exportPackage, externalId: r.externalId, url: r.url, at: new Date() });
    if (!r.manual) await ApiUsageLog.create({ workspaceId: pj.workspaceId, platform: v.platform, socialAccountId: target?._id, endpoint: 'publish', units: r.delivery?.sent ?? (UNITS[v.platform] || 1), costUsd: COST[v.platform]?.(v) || 0 });
    if (r.manual) await notify(pj.workspaceId, [item.createdBy], { kind: 'manual_publish', title: `${v.platform}: ready for manual posting`, body: 'This platform is restricted or not approved — the export package is ready.', link: `/calendar?item=${item._id}` });
  } catch (e) {
    const final = e.retryable === false || job.attemptsMade + 1 >= (job.opts.attempts || 1);
    pj.lastError = e.message;
    if (final) {
      pj.state = 'failed';
      await PublishingResult.create({ workspaceId: pj.workspaceId, jobId: pj._id, contentItemId: pj.contentItemId, platform: v.platform, ok: false, error: e.message, at: new Date() });
      await notify(pj.workspaceId, [item.createdBy], { kind: 'publish_failed', title: `Publishing to ${v.platform} failed`, body: e.message, link: `/calendar?item=${item._id}` });
      await queueApi.automationEvent(pj.workspaceId, { type: 'publish_failed', contentItemId: String(item._id), platform: v.platform, error: e.message });
    }
    await pj.save(); await refresh(pj.contentItemId);
    if (!final) throw e; // BullMQ retries with exponential backoff
    e.retryable = false; throw e;
  }
  await pj.save(); await refresh(pj.contentItemId);
  if ((await ContentItem.findById(pj.contentItemId).lean()).status === 'published') await notify(pj.workspaceId, [item.createdBy], { kind: 'publish_success', title: 'Published', body: item.title || (item.caption || '').slice(0, 80) });
  return { ok: true };
}
async function refresh(contentItemId) {
  const states = (await PublishingJob.find({ contentItemId }, { state: 1 }).lean()).map((j) => j.state);
  await ContentItem.updateOne({ _id: contentItemId }, { status: aggregateStatus(states) });
}

// ── Daily incremental analytics: one snapshot per account per day, no real-time polling ──
async function handleAnalytics() {
  const date = new Date().toISOString().slice(0, 10);
  // Token expiry: mark expired accounts and remind the people who connected them.
  for (const a of tokenAlerts(await SocialAccount.find({ status: 'connected' }).lean())) {
    const acc = await SocialAccount.findById(a.accountId).lean();
    if (a.kind === 'expired') await SocialAccount.updateOne({ _id: a.accountId }, { status: 'needs_reauth', lastError: 'Access token expired' });
    const managers = (await OrganizationMember.find({ workspaceId: acc.workspaceId, level: { $in: ['super_workspace', 'organization'] } }, { userId: 1 }).lean()).map((m) => m.userId);
    await notify(acc.workspaceId, [...new Set([String(acc.connectedBy), ...managers.map(String)])].filter((x) => x !== 'undefined'), { kind: 'token_expiry', title: a.kind === 'expired' ? `${a.name} (${a.platform}) disconnected — re-authorize` : `${a.name} (${a.platform}) token expires in ${a.days} day(s)`, link: '/accounts' });
  }
  for await (const acc of SocialAccount.find({ status: 'connected', mode: 'api' }).cursor()) {
    if (await AnalyticsSnapshot.exists({ socialAccountId: acc._id, date })) continue;
    try {
      const credentials = await credentialsFor({ ...acc.toObject(), platform: acc.platform });
      const ws = await Workspace.findById(acc.workspaceId).lean();
      if (acc.platform === 'x' && !ws?.features?.['paid:x']) continue; // reads are billable too
      const metrics = await getConnector(acc.platform, { approvedSpend: true }, credentials).getAnalytics({ accountExternalId: acc.externalId });
      const clean = Object.fromEntries(Object.entries(metrics).filter(([, v]) => typeof v === 'number' && !Number.isNaN(v)));
      await AnalyticsSnapshot.updateOne({ socialAccountId: acc._id, date }, { $set: { workspaceId: acc.workspaceId, organizationId: acc.organizationId, platform: acc.platform, metrics: clean } }, { upsert: true });
      await SocialAccount.updateOne({ _id: acc._id }, { lastSyncAt: new Date(), lastError: null });
    } catch (e) {
      await SocialAccount.updateOne({ _id: acc._id }, { lastError: e.message });
    }
  }
  return { date };
}

// ── Automations ──
const ACTIONS = {
  async notify(p, ctx, ws) { const ids = (await OrganizationMember.find({ workspaceId: ws, level: { $in: p.levels || ['manager', 'super_workspace'] } }, { userId: 1 }).lean()).map((m) => m.userId); await notify(ws, ids, { kind: 'automation', title: p.title || 'Automation', body: p.body || JSON.stringify(ctx.event).slice(0, 200) }); },
  async generate_tracking_links(p, ctx) { const c = await Campaign.findById(ctx.event.campaignId).lean(); if (c?.landingPage) return { links: (await createCampaignLinks(c, null, config)).map((l) => l.slug) }; },
  async submit_for_approval(p, ctx) { if (ctx.event.contentItemId) await ContentItem.updateOne({ _id: ctx.event.contentItemId, status: 'draft' }, { status: 'pending_approval' }); },
  async record_error(p, ctx) { return { recordedError: ctx.event.error || 'unknown' }; },
  async retry_publish(p, ctx) { const j = await PublishingJob.findOne({ contentItemId: ctx.event.contentItemId, platform: ctx.event.platform, state: 'failed' }); if (j) { j.state = 'queued'; await j.save(); await queueApi.queues.publish.add('publish', { jobId: String(j._id), variantId: String(j.variantId), idempotencyKey: j.idempotencyKey }, { jobId: `${j.idempotencyKey.replace(/:/g, '_')}_retry_${Date.now()}`, attempts: 1 }); } },
  async collect_analytics() { await queueApi.queues.analytics.add('sync-all', {}); },
  async generate_report(p, ctx, ws) { const r = await ReportRun.create({ workspaceId: ws, organizationId: p.organizationId || ctx.event.organizationId, type: p.reportType || 'weekly', format: p.format || 'pdf', status: 'scheduled' }); await queueApi.queues.reports.add('once', { reportRunId: String(r._id) }); },
};
async function handleAutomation(job) {
  if (job.name === 'resume') {
    const ex = await AutomationExecution.findById(job.data.executionId);
    const wf = await AutomationWorkflow.findById(ex.workflowId).lean();
    return advance(wf, ex, ex.event, ex.resumeAt, ex.context);
  }
  const { workspaceId, event } = job.data;
  for (const wf of await AutomationWorkflow.find({ workspaceId, enabled: true, 'trigger.event': event.type }).lean()) {
    if (wf.organizationId && event.organizationId && String(wf.organizationId) !== String(event.organizationId)) continue;
    const ex = await AutomationExecution.create({ workspaceId, workflowId: wf._id, event, status: 'running' });
    await advance(wf, ex, event, 0, {});
  }
}
async function advance(wf, ex, event, startAt, context) {
  const out = await runWorkflow({ workflow: wf, event, startAt, context }, async (type, params, ctx) => (ACTIONS[type] ? ACTIONS[type](params, ctx, wf.workspaceId) : { [`${type}_note`]: 'logged' }));
  Object.assign(ex, { status: out.status, resumeAt: out.resumeAt, context: out.context, log: [...(ex.log || []), ...(out.log || [])] });
  await ex.save();
  if (out.status === 'waiting') await queueApi.automationResume(ex._id, out.delayMs);
  if (out.status === 'awaiting_approval') { const ids = (await OrganizationMember.find({ workspaceId: wf.workspaceId, level: { $in: ['manager', 'super_workspace'] } }, { userId: 1 }).lean()).map((m) => m.userId); await notify(wf.workspaceId, ids, { kind: 'automation_approval', title: `Approval needed: ${wf.name}`, link: `/automations?execution=${ex._id}` }); }
  return out.status;
}

// ── Reports ──
async function handleReport(job) {
  const tpl = await ReportRun.findById(job.data.reportRunId).lean();
  if (!tpl) return;
  const period = periodFor(tpl.type);
  const report = await buildReport({ workspaceId: tpl.workspaceId, organizationId: tpl.organizationId, type: tpl.type, period });
  const buf = tpl.format === 'csv' ? Buffer.from(toCsv(report)) : tpl.format === 'xlsx' ? await toXlsx(report) : await toPdf(report);
  const key = `${crypto.randomUUID()}.${tpl.format}`;
  fs.mkdirSync(path.join(config.storageDir, 'reports'), { recursive: true });
  fs.writeFileSync(path.join(config.storageDir, 'reports', key), buf);
  const run = tpl.schedule ? await ReportRun.create({ workspaceId: tpl.workspaceId, organizationId: tpl.organizationId, type: tpl.type, format: tpl.format, period, storageKey: key, status: 'ready', requestedBy: tpl.requestedBy }) : await ReportRun.findByIdAndUpdate(tpl._id, { period, storageKey: key, status: 'ready' }, { new: true });
  if (tpl.requestedBy) await Notification.create({ workspaceId: tpl.workspaceId, userId: tpl.requestedBy, kind: 'report_ready', title: `${report.title} ready`, link: `/reports?run=${run._id}` });
}

// ── Housekeeping: remove temp uploads older than 24 h ──
setInterval(() => {
  const dir = path.join(config.storageDir, 'tmp');
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) { const p = path.join(dir, f); try { if (Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { force: true }); } catch { /* ignore */ } }
}, 3600000).unref();

createPublishWorker(conn, handlePublish, { concurrency: config.publishing.concurrency });
createPublishWorker(conn, handleAutomation, { concurrency: 2, name: QUEUES.automation });
createPublishWorker(conn, handleAnalytics, { concurrency: 1, name: QUEUES.analytics });
createPublishWorker(conn, handleReport, { concurrency: 1, name: QUEUES.reports });
console.log(`SampBuzz worker started (publish concurrency ${config.publishing.concurrency})`);
