// Design Editor API: save/load designs (with the last 10 versions), comments, approval, client templates,
// and the workspace AI switch. Designs are JSON documents rendered by the editor; exports happen in the
// browser (PNG/JPG/SVG/WebM) and server-side renders (PDF/MP4) are queued by the worker in a later phase.
import express from 'express';
import { z } from 'zod';
import { hasAtLeast, can } from '../auth/rbac.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import PDFDocument from 'pdfkit';

// WebM (recorded in the browser) → MP4 (H.264 + AAC-free, plays everywhere and uploads to every platform).
function toMp4(webm, { timeoutMs = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbmp4-'));
    const inF = path.join(dir, 'in.webm'), outF = path.join(dir, 'out.mp4');
    fs.writeFileSync(inF, webm);
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', inF, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', outF]);
    let err = '';
    const kill = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(kill); fs.rmSync(dir, { recursive: true, force: true }); reject(e); });
    p.on('close', (code) => { clearTimeout(kill); try { if (code !== 0) throw new Error(err.slice(0, 300) || `ffmpeg exited ${code}`); resolve(fs.readFileSync(outF)); } catch (e) { reject(e); } finally { fs.rmSync(dir, { recursive: true, force: true }); } });
  });
}
// Page images (rendered in the browser) → one PDF, each page at the design's size (96 px = 72 pt, so A4 designs print as A4).
function pagesToPdf(pages, W, H) {
  return new Promise((resolve, reject) => {
    const size = [Math.round(W * 0.75), Math.round(H * 0.75)];
    const doc = new PDFDocument({ size, margin: 0, autoFirstPage: false, info: { Creator: 'SampBuzz Design Editor' } });
    const parts = []; doc.on('data', (c) => parts.push(c)); doc.on('end', () => resolve(Buffer.concat(parts))); doc.on('error', reject);
    try { for (const p of pages) { doc.addPage({ size, margin: 0 }); doc.image(Buffer.from(p.split(',')[1], 'base64'), 0, 0, { width: size[0], height: size[1] }); } doc.end(); } catch (e) { reject(e); }
  });
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bad = (res, e) => res.status(400).json({ error: 'validation_failed', details: e.issues ?? String(e.message ?? e) });
const MAX_DOC = 10 * 1024 * 1024;

export function designsRouter({ store }) {
  const r = express.Router();
  const C = (n) => store.col(n);
  const W = (req, extra = {}) => ({ workspaceId: req.workspaceId, ...extra });
  const canEdit = (req) => hasAtLeast(req.user, req.workspaceId, 'manager') || can(req.user, req.workspaceId, 'publish') || can(req.user, req.workspaceId, 'design');
  const docZ = z.object({ name: z.string().min(1).max(160), sz: z.string().max(40).optional(), W: z.number().int().min(16).max(10000), H: z.number().int().min(16).max(10000), doc: z.record(z.any()), clientTemplate: z.boolean().optional() });
  const summary = (d) => ({ _id: d._id, name: d.name, sz: d.sz, W: d.W, H: d.H, status: d.status, version: d.version, clientTemplate: d.clientTemplate, updatedAt: d.updatedAt, comments: (d.comments || []).length });

  r.get('/designs/settings', wrap(async (req, res) => { const p = await C('designPrefs').findOne(W(req)); res.json({ aiEnabled: !!p?.aiEnabled, aiApprovedAt: p?.aiApprovedAt || null }); }));
  // AI tools run on self-hosted models and are off by default; only a super-workspace admin can switch them on.
  r.put('/designs/settings', wrap(async (req, res) => {
    if (!hasAtLeast(req.user, req.workspaceId, 'super_workspace')) return res.status(403).json({ error: 'admin_approval_required' });
    const s = z.object({ aiEnabled: z.boolean() }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const cur = await C('designPrefs').findOne(W(req));
    const patch = { aiEnabled: s.data.aiEnabled, aiApprovedBy: s.data.aiEnabled ? req.user.id : null, aiApprovedAt: s.data.aiEnabled ? new Date() : null };
    res.json(cur ? await C('designPrefs').update({ _id: cur._id }, patch) : await C('designPrefs').create(W(req, patch)));
  }));
  // Server-side renders: multi-page PDF and MP4 video.
  r.post('/designs/pdf', wrap(async (req, res) => {
    const s = z.object({ name: z.string().max(160).default('design'), W: z.number().int().min(16).max(10000), H: z.number().int().min(16).max(10000), pages: z.array(z.string().regex(/^data:image\/(png|jpeg);base64,/)).min(1).max(40) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const pdf = await pagesToPdf(s.data.pages, s.data.W, s.data.H);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${s.data.name.replace(/[^\w.-]+/g, '-')}.pdf"` }).send(pdf);
  }));
  r.post('/designs/mp4', express.raw({ type: ['video/webm', 'application/octet-stream'], limit: '80mb' }), wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length < 100) return res.status(400).json({ error: 'send the WebM video as the request body' });
    if (req.body.subarray(0, 4).toString('hex') !== '1a45dfa3') return res.status(400).json({ error: 'not_a_webm_file' });
    try { res.set({ 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename="design.mp4"' }).send(await toMp4(req.body)); }
    catch (e) { res.status(e.code === 'ENOENT' ? 501 : 422).json({ error: e.code === 'ENOENT' ? 'ffmpeg_not_installed' : 'convert_failed', message: String(e.message).slice(0, 200) }); }
  }));
  r.get('/designs', wrap(async (req, res) => res.json((await C('designs').find(W(req), { sort: { updatedAt: -1 }, limit: 300 })).map(summary))));
  r.get('/designs/:id', wrap(async (req, res) => { const d = await C('designs').findOne(W(req, { _id: req.params.id })); if (!d) return res.status(404).json({ error: 'not_found' }); const { history, ...rest } = d; res.json({ ...rest, versions: (history || []).map((h, i) => ({ i, at: h.at, by: h.by })) }); }));
  r.post('/designs', wrap(async (req, res) => {
    if (!canEdit(req)) return res.status(403).json({ error: 'missing_permission_design' });
    const s = docZ.safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    if (JSON.stringify(s.data.doc).length > MAX_DOC) return bad(res, new Error('Design is too large — use smaller images'));
    res.status(201).json(summary(await C('designs').create(W(req, { ...s.data, status: 'draft', version: 1, history: [], comments: [], createdBy: req.user.id, updatedBy: req.user.id }))));
  }));
  r.put('/designs/:id', wrap(async (req, res) => {
    if (!canEdit(req)) return res.status(403).json({ error: 'missing_permission_design' });
    const s = docZ.partial().safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const d = await C('designs').findOne(W(req, { _id: req.params.id }));
    if (!d) return res.status(404).json({ error: 'not_found' });
    if (s.data.doc && JSON.stringify(s.data.doc).length > MAX_DOC) return bad(res, new Error('Design is too large — use smaller images'));
    const history = s.data.doc ? [{ at: new Date(), by: d.updatedBy, doc: d.doc }, ...(d.history || [])].slice(0, 10) : d.history;
    const upd = await C('designs').update(W(req, { _id: d._id }), { ...s.data, history, version: (d.version || 1) + (s.data.doc ? 1 : 0), updatedBy: req.user.id, ...(s.data.doc && d.status === 'approved' ? { status: 'draft' } : {}) });
    res.json(summary(upd));
  }));
  r.post('/designs/:id/restore/:i', wrap(async (req, res) => {
    const d = await C('designs').findOne(W(req, { _id: req.params.id }));
    const h = d?.history?.[Number(req.params.i)];
    if (!h) return res.status(404).json({ error: 'not_found' });
    const history = [{ at: new Date(), by: d.updatedBy, doc: d.doc }, ...d.history.filter((_, i) => i !== Number(req.params.i))].slice(0, 10);
    await C('designs').update(W(req, { _id: d._id }), { doc: h.doc, history, version: d.version + 1, updatedBy: req.user.id });
    res.json({ doc: h.doc });
  }));
  r.post('/designs/:id/comments', wrap(async (req, res) => {
    const s = z.object({ text: z.string().min(1).max(1000) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const d = await C('designs').findOne(W(req, { _id: req.params.id }));
    if (!d) return res.status(404).json({ error: 'not_found' });
    const comments = [...(d.comments || []), { by: req.user.id, name: req.user.name || req.user.email || 'Teammate', text: s.data.text, at: new Date() }];
    await C('designs').update({ _id: d._id }, { comments });
    res.status(201).json(comments);
  }));
  const FLOW = { draft: ['in_review'], in_review: ['approved', 'draft'], approved: ['published', 'draft'], published: ['draft'] };
  r.post('/designs/:id/status', wrap(async (req, res) => {
    const s = z.object({ to: z.enum(['draft', 'in_review', 'approved', 'published']) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const d = await C('designs').findOne(W(req, { _id: req.params.id }));
    if (!d) return res.status(404).json({ error: 'not_found' });
    if (!FLOW[d.status]?.includes(s.data.to)) return res.status(409).json({ error: `cannot_go_from_${d.status}_to_${s.data.to}` });
    if (s.data.to === 'approved' && !(hasAtLeast(req.user, req.workspaceId, 'manager') || can(req.user, req.workspaceId, 'approve'))) return res.status(403).json({ error: 'approver_only' });
    res.json(summary(await C('designs').update({ _id: d._id }, { status: s.data.to })));
  }));
  r.delete('/designs/:id', wrap(async (req, res) => { if (!hasAtLeast(req.user, req.workspaceId, 'manager')) return res.status(403).json({ error: 'manager_only' }); res.sendStatus((await C('designs').remove(W(req, { _id: req.params.id }))) ? 204 : 404); }));
  return r;
}
