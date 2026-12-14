// MongoDB repository (production). Same interface as repo/memory.js.
import mongoose from 'mongoose';
import { Organization, CampaignLink, TrackingEvent, Website, ContentItem, ContentVariant, PublishingJob, AuditLog, SocialAccount } from '../models/index.js';

const oid = (v) => new mongoose.Types.ObjectId(String(v));

export function createMongoRepo() {
  return {
    listOrgs: (ws, ids) => Organization.find({ workspaceId: ws, archived: { $ne: true }, ...(ids ? { _id: { $in: ids } } : {}) }).sort({ name: 1 }).lean(),
    getOrg: (ws, id) => Organization.findOne({ _id: id, workspaceId: ws }).lean(),
    createOrg: (doc) => Organization.create(doc).then((d) => d.toObject()),
    findLinkBySlug: (slug) => CampaignLink.findOne({ slug, active: true }).lean(),
    createLink: (doc) => CampaignLink.create(doc).then((d) => d.toObject()),
    listLinks: (ws, orgIds) => CampaignLink.find({ workspaceId: ws, ...(orgIds ? { organizationId: { $in: orgIds } } : {}) }).sort({ createdAt: -1 }).limit(500).lean(),
    getLink: (ws, id) => CampaignLink.findOne({ _id: id, workspaceId: ws }).lean(),
    async linkStats(linkId) {
      const id = oid(linkId);
      const [r] = await TrackingEvent.aggregate([
        { $match: { linkId: id, type: 'click' } },
        { $facet: {
          human: [{ $match: { traffic: 'human' } }, { $group: { _id: null, clicks: { $sum: 1 }, visitors: { $addToSet: '$visitor' } } }],
          filtered: [{ $match: { traffic: { $ne: 'human' } } }, { $count: 'n' }],
          byDevice: [{ $match: { traffic: 'human' } }, { $group: { _id: '$device', count: { $sum: 1 } } }],
          byCountry: [{ $match: { traffic: 'human' } }, { $group: { _id: '$country', count: { $sum: 1 } } }],
        } },
      ]);
      const h = r.human[0];
      const map = (a) => a.map((x) => ({ key: x._id || 'unknown', count: x.count }));
      return { clicks: h?.clicks || 0, unique: h?.visitors.length || 0, filtered: r.filtered[0]?.n || 0, byDevice: map(r.byDevice), byCountry: map(r.byCountry) };
    },
    recordEvent: (e) => TrackingEvent.create(e),
    findWebsiteByTrackingKey: (key) => Website.findOne({ trackingKey: key }).lean(),
    async createContent(item, variants) {
      const c = await ContentItem.create(item);
      const vs = await ContentVariant.insertMany(variants.map((v) => ({ ...v, contentItemId: c._id, workspaceId: c.workspaceId })));
      return { item: c.toObject(), variants: vs.map((v) => v.toObject()) };
    },
    getContent: (ws, id) => ContentItem.findOne({ _id: id, workspaceId: ws }).lean(),
    getVariants: (contentItemId) => ContentVariant.find({ contentItemId }).lean(),
    updateContent: (id, patch) => ContentItem.findByIdAndUpdate(id, patch, { new: true }).lean(),
    async upsertJob(job) {
      const r = await PublishingJob.findOneAndUpdate({ idempotencyKey: job.idempotencyKey }, { $setOnInsert: job }, { upsert: true, new: true, includeResultMetadata: true }).lean();
      return { job: r.value, created: !r.lastErrorObject?.updatedExisting };
    },
    jobsFor: (contentItemId) => PublishingJob.find({ contentItemId }).lean(),
    async countSummary(ws) {
      const [organizations, published, scheduled, trackedLinks, connectedAccounts, connectedWebsites, trackedClicks] = await Promise.all([
        Organization.countDocuments({ workspaceId: ws }), ContentItem.countDocuments({ workspaceId: ws, status: 'published' }),
        ContentItem.countDocuments({ workspaceId: ws, status: 'scheduled' }), CampaignLink.countDocuments({ workspaceId: ws }),
        SocialAccount.countDocuments({ workspaceId: ws, status: 'connected' }), Website.countDocuments({ workspaceId: ws }),
        TrackingEvent.countDocuments({ workspaceId: ws, type: 'click', traffic: 'human' }),
      ]);
      return { organizations, published, scheduled, trackedLinks, trackedClicks, connectedAccounts, connectedWebsites };
    },
    audit: (e) => AuditLog.create(e),
  };
}
