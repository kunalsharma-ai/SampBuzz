// In-memory repository with the same interface as repo/mongo.js. Used by automated tests
// and for local UI development without MongoDB. Never used in production (see server.js).
import crypto from 'node:crypto';
const oid = () => crypto.randomBytes(12).toString('hex');

export function createMemoryRepo(seed = {}) {
  const db = { orgs: [], links: [], events: [], websites: [], content: [], variants: [], jobs: [], audit: [], ...seed };
  const scoped = (arr, ws) => arr.filter((x) => String(x.workspaceId) === String(ws));
  return {
    db,
    async listOrgs(ws, ids) { return scoped(db.orgs, ws).filter((o) => !ids || ids.includes(String(o._id))); },
    async getOrg(ws, id) { return scoped(db.orgs, ws).find((o) => String(o._id) === String(id)) || null; },
    async createOrg(doc) { const o = { _id: oid(), createdAt: new Date(), ...doc }; db.orgs.push(o); return o; },
    async findLinkBySlug(slug) { return db.links.find((l) => l.slug === slug && l.active !== false) || null; },
    async createLink(doc) { if (db.links.some((l) => l.slug === doc.slug)) { const e = new Error('dup'); e.code = 11000; throw e; } const l = { _id: oid(), active: true, createdAt: new Date(), ...doc }; db.links.push(l); return l; },
    async listLinks(ws, orgIds) { return scoped(db.links, ws).filter((l) => !orgIds || orgIds.includes(String(l.organizationId))); },
    async getLink(ws, id) { return scoped(db.links, ws).find((l) => String(l._id) === String(id)) || null; },
    async linkStats(linkId) {
      const ev = db.events.filter((e) => String(e.linkId) === String(linkId) && e.type === 'click');
      const human = ev.filter((e) => e.traffic === 'human');
      const by = (k) => Object.entries(human.reduce((m, e) => ((m[e[k] || 'unknown'] = (m[e[k] || 'unknown'] || 0) + 1), m), {})).map(([key, count]) => ({ key, count }));
      return { clicks: human.length, unique: new Set(human.map((e) => e.visitor)).size, filtered: ev.length - human.length, byDevice: by('device'), byCountry: by('country') };
    },
    async recordEvent(e) { db.events.push({ _id: oid(), at: new Date(), ...e }); },
    async findWebsiteByTrackingKey(key) { return db.websites.find((w) => w.trackingKey === key) || null; },
    async createContent(item, variants) {
      const c = { _id: oid(), status: 'draft', createdAt: new Date(), approvals: [], ...item }; db.content.push(c);
      const vs = variants.map((v) => ({ _id: oid(), contentItemId: c._id, workspaceId: c.workspaceId, version: 1, ...v })); db.variants.push(...vs);
      return { item: c, variants: vs };
    },
    async getContent(ws, id) { return scoped(db.content, ws).find((c) => String(c._id) === String(id)) || null; },
    async getVariants(contentItemId) { return db.variants.filter((v) => String(v.contentItemId) === String(contentItemId)); },
    async updateContent(id, patch) { const c = db.content.find((x) => String(x._id) === String(id)); Object.assign(c, patch); return c; },
    async upsertJob(job) { const ex = db.jobs.find((j) => j.idempotencyKey === job.idempotencyKey); if (ex) return { job: ex, created: false }; const j = { _id: oid(), state: 'queued', attempts: 0, ...job }; db.jobs.push(j); return { job: j, created: true }; },
    async jobsFor(contentItemId) { return db.jobs.filter((j) => String(j.contentItemId) === String(contentItemId)); },
    async countSummary(ws) {
      const c = scoped(db.content, ws), l = scoped(db.links, ws);
      const clicks = db.events.filter((e) => String(e.workspaceId) === String(ws) && e.type === 'click' && e.traffic === 'human').length;
      return { organizations: scoped(db.orgs, ws).length, published: c.filter((x) => x.status === 'published').length, scheduled: c.filter((x) => x.status === 'scheduled').length, trackedLinks: l.length, trackedClicks: clicks, connectedAccounts: 0, connectedWebsites: scoped(db.websites, ws).length };
    },
    async audit(e) { db.audit.push({ at: new Date(), ...e }); },
  };
}
