// Phase 7: Media Library (stored once, deduplicated by SHA-256) and Brand Kit / templates.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { imageSize } from 'image-size';
import { z } from 'zod';
import { MediaAsset, Organization, ContentTemplate } from '../models/index.js';
import { canAccessOrg } from '../auth/rbac.js';
import { wrap, bad, orgFilter, audit, paginate } from './util.js';

const run = promisify(execFile);
const TYPES = { 'image/jpeg': ['image', 'jpeg'], 'image/png': ['image', 'png'], 'image/webp': ['image', 'webp'], 'image/gif': ['image', 'gif'], 'video/mp4': ['video', 'mp4'], 'video/quicktime': ['video', 'mov'], 'application/pdf': ['document', 'pdf'] };
const MAX = { image: 20 * 1024 ** 2, video: 500 * 1024 ** 2, document: 100 * 1024 ** 2 };

// Video duration/size via ffprobe when installed (it is in the production image); otherwise left empty.
async function probeVideo(file) {
  try {
    const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file], { timeout: 20000 });
    const j = JSON.parse(stdout);
    return { width: j.streams?.[0]?.width, height: j.streams?.[0]?.height, durationSec: Math.round(Number(j.format?.duration) || 0) };
  } catch { return {}; }
}

export function mediaRouter({ storageDir, queueApi }) {
  const r = express.Router();
  fs.mkdirSync(path.join(storageDir, 'media'), { recursive: true });
  fs.mkdirSync(path.join(storageDir, 'tmp'), { recursive: true });

  // Raw streaming upload: POST /media?organizationId=..&folder=..  (Content-Type = file type, X-Filename header)
  r.post('/media', wrap(async (req, res) => {
    const orgId = String(req.query.organizationId || '');
    if (!canAccessOrg(req.user, req.workspaceId, orgId)) return res.status(403).json({ error: 'forbidden_organization' });
    const t = TYPES[(req.get('content-type') || '').split(';')[0]];
    if (!t) return res.status(415).json({ error: 'unsupported_type', allowed: Object.keys(TYPES) });
    const tmp = path.join(storageDir, 'tmp', crypto.randomUUID());
    const hash = crypto.createHash('sha256');
    let bytes = 0;
    try {
      await pipeline(req, new Transform({ transform(chunk, _e, cb) { bytes += chunk.length; if (bytes > MAX[t[0]]) return cb(Object.assign(new Error('too_large'), { status: 413 })); hash.update(chunk); cb(null, chunk); } }), fs.createWriteStream(tmp));
    } catch (e) { fs.rmSync(tmp, { force: true }); return res.status(e.status || 400).json({ error: e.message }); }
    const sha256 = hash.digest('hex');
    const existing = await MediaAsset.findOne({ workspaceId: req.workspaceId, sha256 });
    if (existing) { // identical file already stored → reuse, just link the organization
      fs.rmSync(tmp, { force: true });
      await MediaAsset.updateOne({ _id: existing._id }, { $addToSet: { organizationIds: orgId } });
      return res.json({ ...existing.toObject(), deduplicated: true });
    }
    const key = `${sha256.slice(0, 2)}/${sha256}.${t[1]}`;
    const dest = path.join(storageDir, 'media', key);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(tmp, dest);
    let dims = {};
    if (t[0] === 'image') { try { const d = imageSize(fs.readFileSync(dest)); dims = { width: d.width, height: d.height }; } catch { /* unreadable image */ } }
    if (t[0] === 'video') dims = await probeVideo(dest);
    const asset = await MediaAsset.create({ workspaceId: req.workspaceId, organizationIds: [orgId], folder: String(req.query.folder || ''), type: t[0], format: t[1], storageKey: key, sha256, bytes, uploadedBy: req.user.id, name: String(req.get('x-filename') || '').slice(0, 200), ...dims });
    await audit(req, 'media.upload', asset._id);
    await queueApi?.automationEvent(req.workspaceId, { type: 'content_uploaded', mediaId: String(asset._id), organizationId: orgId });
    res.status(201).json(asset);
  }));
  r.get('/media', wrap(async (req, res) => {
    const orgs = await orgFilter(req);
    const { limit, skip } = paginate(req);
    const q = { workspaceId: req.workspaceId, organizationIds: { $in: orgs }, archived: req.query.archived === 'true' ? true : { $ne: true } };
    if (req.query.type) q.type = req.query.type;
    if (req.query.folder) q.folder = req.query.folder;
    if (req.query.q) q.name = { $regex: String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const [items, total] = await Promise.all([MediaAsset.find(q).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(), MediaAsset.countDocuments(q)]);
    res.json({ items, total });
  }));
  r.patch('/media/:id', wrap(async (req, res) => {
    const s = z.object({ folder: z.string().max(120).optional(), archived: z.boolean().optional(), name: z.string().max(200).optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    res.json(await MediaAsset.findOneAndUpdate({ _id: req.params.id, workspaceId: req.workspaceId }, s.data, { new: true }).lean());
  }));
  r.get('/media/folders', wrap(async (req, res) => res.json((await MediaAsset.distinct('folder', { workspaceId: req.workspaceId })).filter(Boolean))));

  // ── Brand kit & templates ───────────────────────────────
  r.get('/organizations/:orgId/brand', wrap(async (req, res) => {
    if (!canAccessOrg(req.user, req.workspaceId, req.params.orgId)) return res.status(403).json({ error: 'forbidden_organization' });
    const o = await Organization.findOne({ _id: req.params.orgId, workspaceId: req.workspaceId }, { branding: 1, name: 1, websiteUrl: 1, creativeThresholds: 1 }).lean();
    const templates = await ContentTemplate.find({ workspaceId: req.workspaceId, organizationId: req.params.orgId }).lean();
    res.json({ ...o, templates });
  }));
  r.put('/organizations/:orgId/brand', wrap(async (req, res) => {
    if (!canAccessOrg(req.user, req.workspaceId, req.params.orgId)) return res.status(403).json({ error: 'forbidden_organization' });
    const s = z.object({ logoMediaId: z.string().optional(), colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).max(8).optional(), fonts: z.array(z.string()).max(4).optional(), description: z.string().max(2000).optional(),
      contact: z.object({ email: z.string().email().optional(), phone: z.string().optional() }).optional(), socialUrls: z.record(z.string().url()).optional(), hashtags: z.array(z.string().regex(/^#\w+$/)).max(60).optional(), guidelines: z.string().max(5000).optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const set = Object.fromEntries(Object.entries(s.data).map(([k, v]) => [`branding.${k}`, v]));
    const o = await Organization.findOneAndUpdate({ _id: req.params.orgId, workspaceId: req.workspaceId }, { $set: set }, { new: true }).lean();
    await audit(req, 'brand.update', req.params.orgId);
    res.json(o.branding);
  }));
  r.post('/organizations/:orgId/templates', wrap(async (req, res) => {
    if (!canAccessOrg(req.user, req.workspaceId, req.params.orgId)) return res.status(403).json({ error: 'forbidden_organization' });
    const s = z.object({ platform: z.string(), name: z.string().min(1).max(80), body: z.string().max(10000), width: z.number().optional(), height: z.number().optional() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    res.status(201).json(await ContentTemplate.create({ ...s.data, workspaceId: req.workspaceId, organizationId: req.params.orgId }));
  }));
  r.delete('/templates/:id', wrap(async (req, res) => { await ContentTemplate.deleteOne({ _id: req.params.id, workspaceId: req.workspaceId }); res.sendStatus(204); }));
  return r;
}

// Apply a template with this organization's own branding only (never another organization's).
export function applyTemplate(tpl, { caption, link, org }) {
  return tpl.body.replace(/\{\{(\w+)\}\}/g, (_, k) => ({ caption: caption || '', link: link || '', org: org?.name || '', website: org?.websiteUrl || '', hashtags: (org?.branding?.hashtags || []).join(' ') }[k] ?? ''));
}
