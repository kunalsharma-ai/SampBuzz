// Phase 4 + 5: workspaces, members, approval policies, Integration Center, paid-API approval.
import express from 'express';
import { z } from 'zod';
import { EncryptedCredential, Workspace, User, OrganizationMember, Organization, SocialAccount, ApiUsageLog, PublishingResult, AuditLog, ContentItem, Campaign, MediaAsset, CampaignLink, WhatsAppContact } from '../models/index.js';
import { memberPerformance } from '../lib/alerts.js';
import { canAccessOrg } from '../auth/rbac.js';
import { hasAtLeast, requireConsoleAdmin } from '../auth/rbac.js';
import { PLATFORMS } from '../connectors/registry.js';
import { wrap, bad, audit, allowedOrgIds, paginate } from './util.js';

export function consoleRouter() {
  const r = express.Router();
  r.get('/workspaces', wrap(async (req, res) => {
    const ids = req.user.isConsoleAdmin ? undefined : req.user.memberships.map((m) => m.workspaceId);
    res.json(await Workspace.find(ids ? { _id: { $in: ids } } : {}).sort({ name: 1 }).lean());
  }));
  r.post('/workspaces', requireConsoleAdmin, wrap(async (req, res) => {
    const s = z.object({ name: z.string().min(2), slug: z.string().regex(/^[a-z0-9-]{2,60}$/) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    res.status(201).json(await Workspace.create(s.data));
  }));
  return r;
}

export function adminRouter({ vault, keyId } = {}) {
  const r = express.Router();
  const superOnly = (req, res, next) => (hasAtLeast(req.user, req.workspaceId, 'super_workspace') ? next() : res.status(403).json({ error: 'super_workspace_only' }));

  // ── Members ─────────────────────────────────────────────
  r.get('/members', wrap(async (req, res) => {
    const ms = await OrganizationMember.find({ workspaceId: req.workspaceId }).populate('userId', 'name email jobTitle lastLoginAt').lean();
    res.json(ms.map((m) => ({ ...m, user: m.userId, userId: m.userId?._id })));
  }));
  const memberSchema = z.object({ email: z.string().email().optional(), sub: z.string().optional(), name: z.string().optional(), jobTitle: z.string().max(80).optional(),
    level: z.enum(['super_workspace', 'organization', 'manager', 'executive']), organizationIds: z.array(z.string()).default([]), socialAccountIds: z.array(z.string()).default([]),
    permissions: z.object({ publish: z.boolean().default(false), approve: z.boolean().default(false), manageCampaigns: z.boolean().default(false), manageIntegrations: z.boolean().default(false) }).default({}) });
  r.post('/members', superOnly, wrap(async (req, res) => {
    const s = memberSchema.safeParse(req.body);
    if (!s.success || (!s.data.email && !s.data.sub)) return bad(res, s.error || 'email or SampGuard subject required');
    // The user record links to SampGuard on first sign-in (matched by sub, or pre-provisioned by email).
    const user = await User.findOneAndUpdate(s.data.sub ? { sub: s.data.sub } : { email: s.data.email.toLowerCase() },
      { $setOnInsert: { sub: s.data.sub || `pending:${s.data.email.toLowerCase()}`, email: s.data.email?.toLowerCase() }, $set: { ...(s.data.name ? { name: s.data.name } : {}), ...(s.data.jobTitle ? { jobTitle: s.data.jobTitle } : {}) } }, { upsert: true, new: true });
    const m = await OrganizationMember.findOneAndUpdate({ workspaceId: req.workspaceId, userId: user._id },
      { level: s.data.level, organizationIds: s.data.organizationIds, socialAccountIds: s.data.socialAccountIds, permissions: s.data.permissions }, { upsert: true, new: true });
    await audit(req, 'member.upsert', m._id, { level: s.data.level });
    res.status(201).json(m);
  }));
  r.delete('/members/:id', superOnly, wrap(async (req, res) => {
    await OrganizationMember.deleteOne({ _id: req.params.id, workspaceId: req.workspaceId });
    await audit(req, 'member.remove', req.params.id);
    res.sendStatus(204);
  }));
  r.get('/members/:userId/activity', wrap(async (req, res) => {
    res.json(await AuditLog.find({ workspaceId: req.workspaceId, userId: req.params.userId }).sort({ at: -1 }).limit(100).lean());
  }));
  r.get('/audit-logs', superOnly, wrap(async (req, res) => {
    const { limit, skip } = paginate(req);
    res.json(await AuditLog.find({ workspaceId: req.workspaceId }).sort({ at: -1 }).skip(skip).limit(limit).lean());
  }));

  r.get('/members/performance', wrap(async (req, res) => {
    const since = new Date(Date.now() - (Number(req.query.days) || 30) * 864e5);
    const entries = await AuditLog.find({ workspaceId: req.workspaceId, at: { $gte: since } }, { userId: 1, action: 1, at: 1 }).lean();
    const perf = memberPerformance(entries);
    const users = await User.find({ _id: { $in: perf.map((p) => p.userId).filter((x) => /^[a-f0-9]{24}$/.test(x)) } }, { name: 1, email: 1 }).lean();
    res.json(perf.map((p) => ({ ...p, user: users.find((u) => String(u._id) === p.userId) || null })));
  }));

  // ── Organization edit / archive ───────────────────────
  r.patch('/organizations/:orgId', superOnly, wrap(async (req, res) => {
    const s = z.object({ name: z.string().min(2).max(120).optional(), websiteUrl: z.string().url().optional(), timezone: z.string().optional(), verifiedDomains: z.array(z.string()).optional(), archived: z.boolean().optional(), creativeThresholds: z.record(z.number()).optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const o = await Organization.findOneAndUpdate({ _id: req.params.orgId, workspaceId: req.workspaceId }, s.data, { new: true }).lean();
    if (!o) return res.status(404).json({ error: 'not_found' });
    await audit(req, s.data.archived ? 'organization.archive' : 'organization.update', o._id);
    res.json(o);
  }));

  // ── Global search (content, campaigns, media, links) ─────
  r.get('/search', wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (q.length < 2) return res.json({ content: [], campaigns: [], media: [], links: [] });
    const rx = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const orgs = await allowedOrgIds(req);
    const base = { workspaceId: req.workspaceId };
    const [content, campaigns, media, links] = await Promise.all([
      ContentItem.find({ ...base, organizationIds: { $in: orgs }, $or: [{ title: rx }, { caption: rx }] }, { title: 1, caption: 1, status: 1, scheduledAt: 1 }).limit(10).lean(),
      Campaign.find({ ...base, organizationId: { $in: orgs }, name: rx }, { name: 1, status: 1 }).limit(10).lean(),
      MediaAsset.find({ ...base, organizationIds: { $in: orgs }, $or: [{ name: rx }, { folder: rx }] }, { name: 1, type: 1, storageKey: 1 }).limit(10).lean(),
      CampaignLink.find({ ...base, organizationId: { $in: orgs }, $or: [{ slug: rx }, { destination: rx }] }, { slug: 1, destination: 1 }).limit(10).lean(),
    ]);
    res.json({ content, campaigns, media, links });
  }));

  // ── WhatsApp opted-in contacts ─────────────────────────
  r.get('/whatsapp/contacts', wrap(async (req, res) => {
    const orgs = await allowedOrgIds(req);
    const q = { workspaceId: req.workspaceId, organizationId: { $in: req.query.organizationId && orgs.includes(String(req.query.organizationId)) ? [req.query.organizationId] : orgs } };
    res.json(await WhatsAppContact.find(q).sort({ createdAt: -1 }).limit(1000).lean());
  }));
  r.post('/whatsapp/contacts', wrap(async (req, res) => {
    const s = z.object({ organizationId: z.string(), contacts: z.array(z.object({ phone: z.string().regex(/^\+[1-9]\d{7,14}$/), name: z.string().max(120).optional(), optInAt: z.coerce.date(), optInSource: z.string().min(3).max(200), tags: z.array(z.string()).default([]) })).min(1).max(5000) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    if (!canAccessOrg(req.user, req.workspaceId, s.data.organizationId)) return res.status(403).json({ error: 'forbidden_organization' });
    const ops = s.data.contacts.map((c) => ({ updateOne: { filter: { organizationId: s.data.organizationId, phone: c.phone }, update: { $set: { ...c, workspaceId: req.workspaceId, organizationId: s.data.organizationId }, $unset: { optedOutAt: 1 } }, upsert: true } }));
    const r0 = await WhatsAppContact.bulkWrite(ops);
    await audit(req, 'whatsapp.contacts_import', s.data.organizationId, { count: ops.length });
    res.status(201).json({ upserted: r0.upsertedCount, updated: r0.modifiedCount });
  }));
  // WhatsApp Business number: connected with a Meta system-user token (no OAuth account picker exists for it).
  r.post('/whatsapp/number', superOnly, wrap(async (req, res) => {
    const s = z.object({ organizationId: z.string(), name: z.string().min(2), phoneNumberId: z.string().regex(/^\d{6,20}$/), wabaId: z.string().regex(/^\d{6,20}$/), accessToken: z.string().min(20) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    if (!vault) return res.status(500).json({ error: 'vault_not_configured' });
    const cred = await EncryptedCredential.create({ workspaceId: req.workspaceId, kind: 'api_key', keyId, ciphertext: vault.encrypt(JSON.stringify({ accessToken: s.data.accessToken, phoneNumberId: s.data.phoneNumberId, wabaId: s.data.wabaId })) });
    const a = await SocialAccount.findOneAndUpdate({ workspaceId: req.workspaceId, platform: 'whatsapp', externalId: s.data.phoneNumberId },
      { organizationId: s.data.organizationId, name: s.data.name, status: 'connected', credentialId: cred._id, connectedBy: req.user.id, mode: 'api' }, { upsert: true, new: true, projection: { credentialId: 0 } }).lean();
    await audit(req, 'whatsapp.number_connect', a._id);
    res.status(201).json(a);
  }));
  r.post('/whatsapp/contacts/:id/opt-out', wrap(async (req, res) => {
    await WhatsAppContact.updateOne({ _id: req.params.id, workspaceId: req.workspaceId }, { optedOutAt: new Date() });
    res.sendStatus(204);
  }));

  // ── Organization approval policy ───────────────────────
  r.put('/organizations/:orgId/approval-policy', superOnly, wrap(async (req, res) => {
    const s = z.object({ required: z.boolean(), approverLevels: z.array(z.enum(['super_workspace', 'organization', 'manager'])).min(1) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const o = await Organization.findOneAndUpdate({ _id: req.params.orgId, workspaceId: req.workspaceId }, { approvalPolicy: s.data }, { new: true }).lean();
    if (!o) return res.status(404).json({ error: 'not_found' });
    await audit(req, 'organization.approval_policy', o._id, s.data);
    res.json(o);
  }));

  // ── Integration Center ─────────────────────────────────
  r.get('/integrations/accounts', wrap(async (req, res) => {
    const orgs = await allowedOrgIds(req);
    const accs = await SocialAccount.find({ workspaceId: req.workspaceId, organizationId: { $in: orgs } }, { credentialId: 0 }).lean();
    const soon = Date.now() + 14 * 864e5;
    res.json(accs.map((a) => ({ ...a, health: a.status !== 'connected' ? a.status : a.tokenExpiresAt && new Date(a.tokenExpiresAt).getTime() < soon ? 'token_expiring' : 'healthy' })));
  }));
  r.patch('/social-accounts/:id', superOnly, wrap(async (req, res) => {
    const s = z.object({ mode: z.enum(['api', 'manual']).optional(), status: z.enum(['connected', 'disconnected']).optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const a = await SocialAccount.findOneAndUpdate({ _id: req.params.id, workspaceId: req.workspaceId }, s.data, { new: true, projection: { credentialId: 0 } }).lean();
    await audit(req, 'social_account.update', req.params.id, s.data);
    res.json(a);
  }));
  r.delete('/social-accounts/:id', superOnly, wrap(async (req, res) => {
    await SocialAccount.updateOne({ _id: req.params.id, workspaceId: req.workspaceId }, { status: 'disconnected', $unset: { credentialId: 1 } });
    await audit(req, 'social_account.disconnect', req.params.id);
    res.sendStatus(204);
  }));
  r.get('/integrations/paid', wrap(async (req, res) => {
    const ws = await Workspace.findById(req.workspaceId).lean();
    res.json(Object.entries(PLATFORMS).filter(([, p]) => p.paid).map(([k, p]) => ({ platform: k, name: p.name, terms: p.approval, approved: !!ws?.features?.[`paid:${k}`] })));
  }));
  r.put('/integrations/paid/:platform', requireConsoleAdmin, wrap(async (req, res) => {
    if (!PLATFORMS[req.params.platform]?.paid) return res.status(400).json({ error: 'not_a_paid_platform' });
    const approved = !!req.body?.approved;
    await Workspace.updateOne({ _id: req.workspaceId }, { $set: { [`features.paid:${req.params.platform}`]: approved } });
    await audit(req, approved ? 'paid_api.approve' : 'paid_api.revoke', req.params.platform);
    res.json({ platform: req.params.platform, approved });
  }));
  r.get('/integrations/usage', wrap(async (req, res) => {
    const since = new Date(Date.now() - 30 * 864e5);
    res.json(await ApiUsageLog.aggregate([{ $match: { workspaceId: toId(req.workspaceId), at: { $gte: since } } }, { $group: { _id: '$platform', calls: { $sum: 1 }, units: { $sum: '$units' }, costUsd: { $sum: '$costUsd' } } }, { $sort: { _id: 1 } }]));
  }));
  r.get('/integrations/logs', wrap(async (req, res) => {
    res.json(await PublishingResult.find({ workspaceId: req.workspaceId, ...(req.query.platform ? { platform: req.query.platform } : {}) }).sort({ at: -1 }).limit(100).lean());
  }));
  return r;
}
import mongoose from 'mongoose';
const toId = (v) => new mongoose.Types.ObjectId(String(v));
