// Rule-based creative evaluation (no AI). Thresholds are configurable per organization.
// It ranks by the chosen objective and explains with measured numbers — it never judges visual taste.
export const DEFAULT_THRESHOLDS = {
  minImpressions: 500, lowCtr: 0.01, highEngagementRate: 0.05, lowConversionFromClicks: 0.03,
  highConversionFromClicks: 0.15, lowRegistrationCompletion: 0.3, countryShareForExpansion: 0.4,
};

export function evaluateCreative(m, t = DEFAULT_THRESHOLDS) {
  const s = [];
  const ctr = m.impressions ? (m.clicks ?? 0) / m.impressions : null;
  const er = m.impressions && m.engagement != null ? m.engagement / m.impressions : null;
  const cv = m.clicks ? (m.conversions ?? 0) / m.clicks : null;
  if (m.impressions != null && m.impressions < t.minImpressions) s.push({ code: 'low_impressions', text: 'Low impressions: review publishing consistency, timing and distribution.' });
  if (ctr != null && m.impressions >= t.minImpressions && ctr < t.lowCtr) s.push({ code: 'low_ctr', text: 'High impressions but low clicks: review the call-to-action and link placement.' });
  if (er != null && er >= t.highEngagementRate && cv != null && cv < t.lowConversionFromClicks) s.push({ code: 'engagement_no_conversion', text: 'High engagement but low conversions: review the landing page experience.' });
  if (m.registrationsStarted && m.registrationsCompleted != null && m.registrationsCompleted / m.registrationsStarted < t.lowRegistrationCompletion) s.push({ code: 'registration_dropoff', text: 'High clicks but low registration completion: review the registration process.' });
  if (cv != null && cv >= t.highConversionFromClicks) s.push({ code: 'strong_conversion', text: 'Strong conversion from clicks: consider repeating this format for similar audiences.' });
  const top = Object.entries(m.countries || {}).sort((a, b) => b[1] - a[1])[0];
  const totalC = Object.values(m.countries || {}).reduce((a, b) => a + b, 0);
  if (top && totalC && top[1] / totalC >= t.countryShareForExpansion) s.push({ code: 'country_strength', text: `Strong performance in ${top[0]}: consider additional campaigns for that audience.` });
  return { ctr, engagementRate: er, conversionRate: cv, suggestions: s };
}

const OBJECTIVE_METRIC = { awareness: 'impressions', engagement: 'engagementRate', traffic: 'ctr', conversions: 'conversionRate', clicks: 'clicks' };

export function compareCreatives(a, b, objective = 'traffic', t) {
  const ea = { ...a, ...evaluateCreative(a, t) }, eb = { ...b, ...evaluateCreative(b, t) };
  const k = OBJECTIVE_METRIC[objective] || 'ctr';
  const va = ea[k] ?? -1, vb = eb[k] ?? -1;
  return { objective, metric: k, winner: va === vb ? 'tie' : va > vb ? 'A' : 'B', a: ea, b: eb };
}
