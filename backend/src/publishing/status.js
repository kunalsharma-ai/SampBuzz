// Pure publishing-state logic, shared by API and worker (unit tested).

// One failed platform never undoes the others: the item's status is derived from per-target results.
export function aggregateStatus(jobStates) {
  if (!jobStates.length) return 'draft';
  const done = jobStates.filter((s) => ['succeeded', 'failed', 'manual_required', 'cancelled'].includes(s));
  if (done.length < jobStates.length) return jobStates.some((s) => s === 'running') ? 'publishing' : 'scheduled';
  const ok = jobStates.filter((s) => s === 'succeeded').length;
  const live = jobStates.filter((s) => s !== 'cancelled').length;
  if (live === 0) return 'cancelled';
  if (ok === live) return 'published';
  if (ok > 0 || jobStates.includes('manual_required')) return 'partially_published';
  return 'failed';
}

// Deterministic key: the same content version can never be published twice to the same target.
export function idempotencyKey({ contentItemId, targetId, version = 1 }) {
  return `${contentItemId}:${targetId}:v${version}`;
}

// Retry delays (exponential): base, base*4, base*16 …
export function backoffDelays(baseMs, attempts) {
  return Array.from({ length: Math.max(0, attempts - 1) }, (_, i) => baseMs * 4 ** i);
}

// Convert an organization-local wall-clock time to a UTC Date (time-zone-aware scheduling).
export function zonedToUtc(dateStr, timeStr, timeZone) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const [h, mi] = timeStr.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(guess)).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
  const asZone = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return new Date(guess - (asZone - guess));
}

export const APPROVAL_FLOW = {
  draft: ['pending_approval', 'cancelled'],
  pending_approval: ['approved', 'draft'],
  approved: ['scheduled', 'draft', 'cancelled'],
  scheduled: ['publishing', 'cancelled', 'approved'],
  publishing: ['published', 'partially_published', 'failed'],
  failed: ['scheduled'],
  partially_published: ['scheduled'],
};
export const canTransition = (from, to) => (APPROVAL_FLOW[from] || []).includes(to);
