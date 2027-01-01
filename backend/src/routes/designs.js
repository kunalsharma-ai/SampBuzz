// Design Editor API: save/load designs (with the last 10 versions), comments, approval, client templates,
// and the workspace AI switch. Designs are JSON documents rendered by the editor; exports happen in the
// browser (PNG/JPG/SVG/WebM) and server-side renders (PDF/MP4) are queued by the worker in a later phase.
import express from 'express';
import { z } from 'zod';
import { hasAtLeast, can } from '../auth/rbac.js';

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
