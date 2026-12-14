// Analytics maths. Platform metrics are kept per platform and never added across platforms
// unless the metric is explicitly comparable (followers is shown as a "sum of platform counts").

// snapshots: [{ date:'YYYY-MM-DD', platform, socialAccountId, metrics:{followers, impressions, ...} }]
export function followerGrowth(snapshots, { today }) {
  const byAcc = groupBy(snapshots, (s) => String(s.socialAccountId));
  const at = (arr, d) => [...arr].filter((s) => s.date <= d).sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.metrics?.followers;
  const shift = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10); };
  const rows = Object.entries(byAcc).map(([id, arr]) => {
    const t = at(arr, today), y = at(arr, shift(today, 1)), w = at(arr, shift(today, 7)), m = at(arr, shift(today, 30)), pm = at(arr, shift(today, 60));
    const d = (a, b) => (a != null && b != null ? a - b : null);
    return { socialAccountId: id, platform: arr[0].platform, today: t ?? null, yesterday: y ?? null, weekly: d(t, w), monthly: d(t, m), prevMonthly: d(m, pm), monthlyPct: pct(d(t, m), m) };
  });
  return { rows, totalFollowers: sum(rows.map((r) => r.today)) };
}

// Sum a metric per platform over a date range. Missing metrics stay null ("not exposed"), never 0.
export function periodTotals(snapshots, from, to) {
  const out = {};
  for (const s of snapshots) {
    if (s.date < from || s.date > to) continue;
    const p = (out[s.platform] ||= {});
    for (const [k, v] of Object.entries(s.metrics || {})) {
      if (k === 'followers' || typeof v !== 'number') continue;
      p[k] = (p[k] ?? 0) + v;
    }
  }
  return out;
}

export function comparePeriods(snapshots, a, b) {
  const A = periodTotals(snapshots, a.from, a.to), B = periodTotals(snapshots, b.from, b.to);
  const platforms = [...new Set([...Object.keys(A), ...Object.keys(B)])];
  return platforms.map((p) => {
    const keys = [...new Set([...Object.keys(A[p] || {}), ...Object.keys(B[p] || {})])];
    return { platform: p, metrics: keys.map((k) => ({ metric: k, current: A[p]?.[k] ?? null, previous: B[p]?.[k] ?? null, changePct: pct((A[p]?.[k] ?? 0) - (B[p]?.[k] ?? 0), B[p]?.[k]) })) };
  });
}

export function engagementRate(m) {
  const eng = m.engagement ?? sumMaybe([m.likes, m.comments, m.shares, m.saves]);
  const base = m.impressions ?? m.reach;
  return eng != null && base ? eng / base : null;
}

export const pct = (delta, base) => (delta == null || !base ? null : Math.round((delta / base) * 1000) / 10);
const sum = (a) => a.filter((x) => typeof x === 'number').reduce((x, y) => x + y, 0);
const sumMaybe = (a) => (a.some((x) => typeof x === 'number') ? sum(a) : null);
function groupBy(a, f) { return a.reduce((m, x) => ((m[f(x)] ||= []).push(x), m), {}); }
