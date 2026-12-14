// Token-expiry alerts for connected accounts (runs daily in the worker).
export function tokenAlerts(accounts, now = new Date(), warnDays = 14) {
  const out = [];
  for (const a of accounts) {
    if (a.status !== 'connected' || !a.tokenExpiresAt) continue;
    const days = Math.floor((new Date(a.tokenExpiresAt) - now) / 864e5);
    if (days < 0) out.push({ accountId: String(a._id), kind: 'expired', days, name: a.name, platform: a.platform });
    else if (days <= warnDays && [warnDays, 7, 3, 1, 0].includes(days)) out.push({ accountId: String(a._id), kind: 'expiring', days, name: a.name, platform: a.platform }); // remind on a few days only, not daily spam
  }
  return out;
}

// Per-member activity summary from audit entries (employee performance).
export function memberPerformance(entries) {
  const by = {};
  for (const e of entries) {
    const u = (by[String(e.userId)] ||= { userId: String(e.userId), created: 0, submitted: 0, approved: 0, rejected: 0, scheduled: 0, campaigns: 0, last: null });
    if (e.action === 'content.create') u.created++;
    if (e.action === 'content.pending_approval') u.submitted++;
    if (e.action === 'content.approved') u.approved++;
    if (e.action === 'content.draft') u.rejected++;
    if (e.action === 'content.schedule' || e.action === 'content.publish_now') u.scheduled++;
    if (e.action === 'campaign.create') u.campaigns++;
    if (!u.last || new Date(e.at) > new Date(u.last)) u.last = e.at;
  }
  return Object.values(by).sort((a, b) => b.created + b.scheduled - (a.created + a.scheduled));
}
