import { canAccessOrg } from '../auth/rbac.js';
import { Organization, AuditLog, Notification, User } from '../models/index.js';

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
export const bad = (res, e) => res.status(400).json({ error: 'validation_failed', details: e.issues ?? String(e.message ?? e) });

// Organization ids this user may see in the current workspace.
export async function allowedOrgIds(req) {
  const orgs = await Organization.find({ workspaceId: req.workspaceId }, { _id: 1 }).lean();
  return orgs.map((o) => String(o._id)).filter((id) => canAccessOrg(req.user, req.workspaceId, id));
}
// Narrow by an optional ?organizationId while enforcing access.
export async function orgFilter(req) {
  const ids = await allowedOrgIds(req);
  const q = req.query.organizationId;
  if (q) { if (!ids.includes(String(q))) { const e = new Error('forbidden_organization'); e.status = 403; throw e; } return [String(q)]; }
  return ids;
}
export const audit = (req, action, targetId, meta) => AuditLog.create({ workspaceId: req.workspaceId, userId: req.user.id, action, targetId: targetId && String(targetId), meta });

// Respect each user's notification preferences (kind → false disables in-app notice).
export async function notify(workspaceId, userIds, { kind, title, body, link }) {
  const users = await User.find({ _id: { $in: userIds } }, { notificationPrefs: 1 }).lean();
  const docs = users.filter((u) => u.notificationPrefs?.[kind] !== false).map((u) => ({ workspaceId, userId: u._id, kind, title, body, link }));
  if (docs.length) await Notification.insertMany(docs);
}
export const paginate = (req) => { const limit = Math.min(Number(req.query.limit) || 50, 200); const page = Math.max(Number(req.query.page) || 1, 1); return { limit, skip: (page - 1) * limit }; };
