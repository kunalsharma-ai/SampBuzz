// Charging rules. All amounts are integer micro-rupees (₹1 = 1,000,000 µ₹).
export const MICRO = 1_000_000;
export const toMicros = (rupees) => Math.round(Number(rupees || 0) * MICRO);
export const toRupees = (micros) => Math.round(Number(micros || 0) / 10_000) / 100;

// Which event is billable for each pricing model, and how much it costs.
//  CPM  → every counted impression costs rate / 1000
//  CPC  → every valid click costs rate
//  CPV  → a video view that completes (or is watched to the end of a skippable ad) costs rate
//  Flat → billed once per day by the worker, not per event
//  House → free
export function chargeFor(campaign, event) {
  if (!campaign || campaign.model === 'House' || campaign.priority === 'house') return 0;
  const r = Number(campaign.rate || 0);
  if (campaign.model === 'CPM' && event === 'imp') return Math.round((r * MICRO) / 1000);
  if (campaign.model === 'CPC' && event === 'click') return toMicros(r);
  if (campaign.model === 'CPV' && event === 'complete') return toMicros(r);
  return 0;
}

// Self-serve price shown to a client: base rate plus the agency margin.
export const clientCpm = (baseCpm, marginPct) => Math.round(Number(baseCpm) * (1 + Number(marginPct || 0) / 100));

// Monthly invoice with GST (18% by default).
export function buildInvoiceLines(rows, gstRate = 0.18) {
  const by = new Map();
  for (const r of rows) {
    const k = String(r.campaignId);
    const x = by.get(k) || { campaignId: r.campaignId, name: r.name, impressions: 0, clicks: 0, amountMicros: 0 };
    x.impressions += r.impressions || 0; x.clicks += r.clicks || 0; x.amountMicros += r.spendMicros || 0;
    by.set(k, x);
  }
  const lines = [...by.values()].filter((l) => l.amountMicros > 0);
  const subtotalMicros = lines.reduce((a, l) => a + l.amountMicros, 0);
  const gstMicros = Math.round(subtotalMicros * gstRate);
  return { lines, subtotalMicros, gstRate, gstMicros, totalMicros: subtotalMicros + gstMicros };
}
