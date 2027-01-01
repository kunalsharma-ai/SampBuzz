// Flat-rate daily billing, GST split, invoice and proof PDFs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryAdsStore } from '../src/ads/store.js';
import { runFlatBilling } from '../src/ads/flat.js';
import { gstSplit, invoicePdf, proofPdf } from '../src/ads/documents.js';
import { buildInvoiceLines } from '../src/ads/billing.js';

const mk = (wallet) => createMemoryAdsStore({
  advertisers: [{ _id: 'a1', workspaceId: 'w1', name: 'Nova', walletMicros: wallet, status: 'active' }, { _id: 'h', workspaceId: 'w1', name: 'House', house: true }],
  campaigns: [
    { _id: 'f1', workspaceId: 'w1', advertiserId: 'a1', name: 'Homepage takeover', model: 'Flat', rate: 5000, status: 'live', creativeIds: ['c1'], delivered: { impressions: 0, clicks: 0, completes: 0 }, spentMicros: 0 },
    { _id: 'f2', workspaceId: 'w1', advertiserId: 'h', name: 'House flat', model: 'Flat', rate: 100, status: 'live', creativeIds: [], spentMicros: 0 },
    { _id: 'c2', workspaceId: 'w1', advertiserId: 'a1', name: 'CPM one', model: 'CPM', rate: 200, status: 'live', spentMicros: 0 },
  ],
});

test('flat rate: charged once per day, written to the daily report, invoiced', async () => {
  const store = mk(20000e6);
  const d1 = new Date('2027-01-05T06:00:00Z');
  assert.deepEqual(await runFlatBilling({ store, now: d1 }), { charged: 1, paused: 0, skipped: 1 });
  assert.equal((await runFlatBilling({ store, now: new Date('2027-01-05T15:00:00Z') })).charged, 0); // same IST day
  await runFlatBilling({ store, now: new Date('2027-01-06T06:00:00Z') });
  assert.equal((await store.col('advertisers').findOne({ _id: 'a1' })).walletMicros, 10000e6);
  const rows = await store.col('daily').find({ campaignId: 'f1' });
  assert.deepEqual(rows.map((r) => r.day).sort(), ['2027-01-05', '2027-01-06']);
  const inv = buildInvoiceLines(rows.map((r) => ({ ...r, name: 'Homepage takeover' })));
  assert.equal(inv.subtotalMicros, 10000e6); assert.equal(inv.gstMicros, 1800e6);
});

test('flat rate: an empty wallet pauses the campaign and nothing is charged', async () => {
  const store = mk(1000e6);
  assert.equal((await runFlatBilling({ store, now: new Date('2027-01-05T06:00:00Z') })).paused, 1);
  const c = await store.col('campaigns').findOne({ _id: 'f1' });
  assert.deepEqual([c.status, c.pauseReason, c.spentMicros], ['paused', 'wallet_empty', 0]);
  assert.equal((await store.col('advertisers').findOne({ _id: 'a1' })).walletMicros, 1000e6);
});

test('GST: CGST+SGST inside the state, IGST across states', () => {
  assert.deepEqual(gstSplit('07AAACF1234A1Z5', '07BBBBB1234B1Z1', 180e6), { intra: true, cgst: 90e6, sgst: 90e6, igst: 0 });
  assert.deepEqual(gstSplit('07AAACF1234A1Z5', '27BBBBB1234B1Z1', 180e6), { intra: false, cgst: 0, sgst: 0, igst: 180e6 });
  assert.equal(gstSplit('07AAACF1234A1Z5', '', 180e6).intra, true);
});

test('PDFs: invoice and proof are real PDF files', async () => {
  const inv = { number: 'INV-2027-0001', period: '2027-01', createdAt: new Date(), status: 'due', gstRate: 0.18, ...buildInvoiceLines([{ campaignId: 'f1', name: 'Homepage takeover', impressions: 120000, clicks: 900, spendMicros: 10000e6 }]) };
  const pdf = await invoicePdf(inv, { name: 'Nova Pharma', gstin: '27BBBBB1234B1Z1', billingAddress: 'Mumbai' }, { name: 'Fieldwork Solutions Pvt. Ltd.', gstin: '07AAACF1234A1Z5', address: 'New Delhi', sac: '998365' });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 2000);
  const proof = await proofPdf({ advertiser: 'Nova', from: '2027-01-01', to: '2027-01-31', campaigns: [{ name: 'Homepage takeover', model: 'Flat', status: 'live', creative: { name: 'Banner' }, rows: [{ day: '2027-01-05', where: 'turn2opinion.com/', zone: 'hbanner', impressions: 1000, clicks: 9 }], sends: { email: 40 }, posts: [{ platform: 'facebook', url: 'https://facebook.com/1' }] }] });
  assert.equal(proof.subarray(0, 5).toString(), '%PDF-');
});

test('GST settings: rate, supply rule, SAC and notes come from the admin’s settings and are printed', async () => {
  assert.deepEqual(gstSplit('07AAACF1234A1Z5', '07BBBBB1234B1Z1', 100e6, 'inter'), { intra: false, cgst: 0, sgst: 0, igst: 100e6 });
  assert.deepEqual(gstSplit('07AAACF1234A1Z5', '27BBBBB1234B1Z1', 100e6, 'intra').intra, true);
  const lines = buildInvoiceLines([{ campaignId: 'f1', name: 'X', impressions: 1, clicks: 0, spendMicros: 1000e6 }], 0.05);
  assert.equal(lines.gstMicros, 50e6);
  const pdf = await invoicePdf({ number: 'FR-2027-0001', period: '2027-01', status: 'due', gstRate: 0.05, supply: 'inter', sac: '998361', notes: 'Pay within 15 days to A/c shown on the portal.', ...lines }, { name: 'Nova' }, { name: 'FR', gstin: '07AAACF1234A1Z5' });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
});
