// Role-based access control with workspace + organization isolation.
// req.user = { id, isConsoleAdmin, memberships: [{ workspaceId, level, organizationIds:[], permissions:{} }] }
const RANK = { executive: 1, manager: 2, organization: 3, super_workspace: 4 };

export function membershipFor(user, workspaceId) {
  return user?.memberships?.find((m) => String(m.workspaceId) === String(workspaceId)) || null;
}

export function canAccessOrg(user, workspaceId, organizationId) {
  if (user?.isConsoleAdmin) return true;
  const m = membershipFor(user, workspaceId);
  if (!m) return false;
  if (RANK[m.level] >= RANK.super_workspace || !m.organizationIds?.length) return true;
  return m.organizationIds.map(String).includes(String(organizationId));
}

export function hasAtLeast(user, workspaceId, level) {
  if (user?.isConsoleAdmin) return true;
  const m = membershipFor(user, workspaceId);
  return !!m && RANK[m.level] >= RANK[level];
}

export function can(user, workspaceId, permission) {
  if (user?.isConsoleAdmin) return true;
  const m = membershipFor(user, workspaceId);
  if (!m) return false;
  if (RANK[m.level] >= RANK.manager) return true; // managers and above hold all content permissions
  return !!m.permissions?.[permission];
}

// Express guards. Workspace comes from the X-Workspace-Id header; org from params/body/query.
export const requireWorkspace = (level = 'executive') => (req, res, next) => {
  const ws = req.get('x-workspace-id');
  if (!ws || !hasAtLeast(req.user, ws, level)) return res.status(403).json({ error: 'forbidden_workspace' });
  req.workspaceId = ws;
  next();
};

export const requireOrg = (pick = (req) => req.params.orgId || req.body?.organizationId || req.query.organizationId) => (req, res, next) => {
  const orgs = [].concat(pick(req) || []);
  if (!orgs.length) return res.status(400).json({ error: 'organization_required' });
  if (!orgs.every((o) => canAccessOrg(req.user, req.workspaceId, o))) return res.status(403).json({ error: 'forbidden_organization' });
  next();
};

export const requirePermission = (p) => (req, res, next) =>
  can(req.user, req.workspaceId, p) ? next() : res.status(403).json({ error: `missing_permission_${p}` });

export const requireConsoleAdmin = (req, res, next) => (req.user?.isConsoleAdmin ? next() : res.status(403).json({ error: 'console_admin_only' }));
