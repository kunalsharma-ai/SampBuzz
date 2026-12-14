// Gathers report data from our own collections. Platform metrics stay per platform; "n/a" where a
// platform does not expose a metric. Suggestions come from the rule-based creative evaluator.
import mongoose from 'mongoose';
import { Organization, AnalyticsSnapshot, TrackingEvent, ContentItem, Campaign, PublishingResult } from '../models/index.js';
import { periodTotals, followerGrowth } from '../analytics/metrics.js';
import { evaluateCreative } from '../analytics/creative.js';

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const TITLES = { daily: 'Daily Marketing Report', weekly: 'Weekly Marketing Report', monthly: 'Monthly Marketing Report', quarterly: 'Quarterly Marketing Report', annual: 'Annual Marketing Report', campaign: 'Campaign Performance Report', organization: 'Organization Performance Report', social: 'Social Media Performance Report', website: 'Website Traffic Report', creative: 'Creative Performance Report' };

export async function buildReport({ workspaceId, organizationId, type, period, campaignId }) {
  const org = await Organization.findById(organizationId).lean();
  const from = new Date(period.from + 'T00:00:00Z'), to = new Date(period.to + 'T23:59:59Z');
  const snaps = await AnalyticsSnapshot.find({ workspaceId, organizationId, date: { $gte: shift(period.from, -61), $lte: period.to } }).lean();
  const totals = periodTotals(snaps, period.from, period.to);
  const growth = followerGrowth(snaps, { today: period.to });
  const ev = await TrackingEvent.aggregate([{ $match: { workspaceId: oid(workspaceId), organizationId: oid(organizationId), traffic: 'human', at: { $gte: from, $lte: to }, ...(campaignId ? { campaignId: oid(campaignId) } : {}) } }, { $group: { _id: { t: '$type', s: '$sourcePlatform' }, n: { $sum: 1 } } }]);
  const sumT = (t) => ev.filter((e) => e._id.t === t).reduce((a, b) => a + b.n, 0);
  const items = await ContentItem.find({ workspaceId, organizationIds: organizationId, scheduledAt: { $gte: from, $lte: to }, ...(campaignId ? { campaignId } : {}) }).lean();
  const res = await PublishingResult.aggregate([{ $match: { contentItemId: { $in: items.map((i) => i._id) }, ok: true } }, { $group: { _id: '$contentItemId', impressions: { $sum: '$metrics.impressions' }, engagement: { $sum: '$metrics.engagement' } } }]);
  const clicksBy = await TrackingEvent.aggregate([{ $match: { contentItemId: { $in: items.map((i) => i._id) }, type: 'click', traffic: 'human' } }, { $group: { _id: '$contentItemId', n: { $sum: 1 } } }]);
  const rows = items.map((i) => { const m = res.find((x) => String(x._id) === String(i._id)) || {}; const c = clicksBy.find((x) => String(x._id) === String(i._id))?.n || 0; return { title: i.title || (i.caption || '').slice(0, 50), impressions: m.impressions || null, engagement: m.engagement || null, clicks: c }; })
    .sort((a, b) => b.clicks - a.clicks);
  const suggestions = [...new Set(rows.flatMap((r) => evaluateCreative(r).suggestions.map((s) => s.text)))].slice(0, 8);
  const campaigns = await Campaign.find({ workspaceId, organizationId, ...(campaignId ? { _id: campaignId } : {}) }).lean();

  const sections = [
    { title: 'Platform performance', columns: ['Platform', 'Impressions', 'Reach', 'Engagement', 'Video views', 'Link clicks (platform)'], rows: Object.entries(totals).map(([p, m]) => [p, m.impressions, m.reach, m.engagement, m.views, m.clicks]), note: 'Platform-reported metrics. Definitions differ by platform; values are never summed across platforms.' },
    { title: 'Follower growth', columns: ['Platform', 'Followers', 'Weekly change', 'Monthly change', 'Monthly %'], rows: growth.rows.map((r) => [r.platform, r.today, r.weekly, r.monthly, r.monthlyPct]) },
    { title: 'Tracked traffic & conversions', columns: ['Metric', 'Value'], rows: [['Tracked link clicks (humans)', sumT('click')], ['Website page views', sumT('page_view')], ['Form submissions', sumT('form_submit')], ['Conversions', sumT('conversion')]] },
    { title: 'Campaign comparison', columns: ['Campaign', 'Status', 'Objective', 'Start', 'End'], rows: campaigns.map((c) => [c.name, c.status, c.objective, c.startAt && c.startAt.toISOString().slice(0, 10), c.endAt && c.endAt.toISOString().slice(0, 10)]) },
    { title: 'Best-performing content', columns: ['Content', 'Impressions', 'Engagement', 'Tracked clicks'], rows: rows.slice(0, 5).map((r) => [r.title, r.impressions, r.engagement, r.clicks]) },
    { title: 'Underperforming content', columns: ['Content', 'Impressions', 'Engagement', 'Tracked clicks'], rows: rows.slice(-5).reverse().filter((r) => !rows.slice(0, 5).includes(r)).map((r) => [r.title, r.impressions, r.engagement, r.clicks]) },
  ];
  return { title: TITLES[type], organization: org?.name || '', period, sections, suggestions };
}
const shift = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
