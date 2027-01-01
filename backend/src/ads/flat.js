// Flat-rate campaigns: the day's fee (campaign.rate, in ₹ per day) is charged once per IST day while the
// campaign is live and inside its dates. The charge is written to the daily report so it is invoiced.
import { dayKey } from './engine.js';

export async function runFlatBilling({ store, now = new Date() }) {
  const C = (n) => store.col(n);
  const day = dayKey(now);
  const out = { charged: 0, paused: 0, skipped: 0 };
  for (const c of await C('campaigns').find({ status: 'live', model: 'Flat' })) {
    if ((c.startAt && new Date(c.startAt) > now) || (c.endAt && new Date(c.endAt) < now) || !(c.rate > 0)) { out.skipped++; continue; }
    const adv = await C('advertisers').findOne({ _id: c.advertiserId });
    if (!adv || adv.house) { out.skipped++; continue; }
    // Claim today first (atomic), so two workers never charge the same day twice.
    const claimed = await C('campaigns').update({ _id: c._id, status: 'live', lastFlatDay: { $ne: day } }, { lastFlatDay: day });
    if (!claimed) { out.skipped++; continue; }
    const micros = Math.round(c.rate * 1e6);
    if (c.budgetMicros && (c.spentMicros || 0) + micros > c.budgetMicros) { await C('campaigns').update({ _id: c._id }, { status: 'ended', lastFlatDay: c.lastFlatDay || null }); out.skipped++; continue; }
    if (!(await store.charge(adv._id, micros))) { await C('campaigns').update({ _id: c._id }, { status: 'paused', pauseReason: 'wallet_empty', lastFlatDay: c.lastFlatDay || null }); out.paused++; continue; }
    await store.incCampaign(c._id, { spentMicros: micros }, day);
    await store.incDaily({ workspaceId: c.workspaceId, day, campaignId: c._id, creativeId: c.creativeIds?.[0] || null, websiteId: null, zone: 'flat' }, { spendMicros: micros }, { advertiserId: adv._id, lastAt: now });
    out.charged++;
  }
  return out;
}
