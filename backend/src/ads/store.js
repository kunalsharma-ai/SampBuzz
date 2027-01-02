// Ads storage. createMongoAdsStore() is used in production; createMemoryAdsStore() has the same
// interface and backs the automated tests and the local demo (npm run ads:demo).
import crypto from 'node:crypto';
import { memberMatches, compileQuery } from './audience.js';

export const COLLECTIONS = ['websites', 'advertisers', 'advUsers', 'walletTx', 'creatives', 'campaigns', 'placements', 'daily', 'invoices', 'members', 'audiences', 'partners', 'links', 'clicks', 'settings', 'designs', 'designPrefs', 'appKeys', 'sends', 'payments', 'wsProfiles', 'socialPosts', 'clientSocial', 'oauthStates', 'accounts', 'authTokens', 'authSettings', 'users', 'orgMembers'];

// ── Memory ────────────────────────────────────────────────────────────────────
const get = (o, k) => k.split('.').reduce((x, p) => (x == null ? x : x[p]), o);
const eq = (a, b) => String(a) === String(b);
function matches(doc, f = {}) {
  return Object.entries(f).every(([k, v]) => {
    const x = get(doc, k);
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      if ('$in' in v) return [].concat(x ?? []).some((y) => v.$in.some((z) => eq(y, z)));
      if ('$ne' in v) return !eq(x, v.$ne);
      if ('$gte' in v || '$lte' in v) return (!('$gte' in v) || x >= v.$gte) && (!('$lte' in v) || x <= v.$lte);
      if ('$exists' in v) return (x !== undefined) === v.$exists;
    }
    return Array.isArray(x) ? x.some((y) => eq(y, v)) : eq(x, v);
  });
}
const oid = () => crypto.randomBytes(12).toString('hex');
const clone = (x) => (x == null ? x : structuredClone(x));

export function createMemoryAdsStore(seed = {}) {
  const db = Object.fromEntries(COLLECTIONS.map((c) => [c, [...(seed[c] || [])]]));
  const once = new Set(), freq = new Map();
  const col = (name) => ({
    find: async (f, { sort, limit } = {}) => { let r = db[name].filter((d) => matches(d, f)); if (sort) { const [k, dir] = Object.entries(sort)[0]; r = r.sort((a, b) => (get(a, k) > get(b, k) ? dir : -dir)); } return clone(limit ? r.slice(0, limit) : r); },
    findOne: async (f) => clone(db[name].find((d) => matches(d, f)) || null),
    count: async (f) => db[name].filter((d) => matches(d, f)).length,
    create: async (doc) => { const d = { _id: oid(), createdAt: new Date(), updatedAt: new Date(), ...doc }; db[name].push(d); return clone(d); },
    update: async (f, patch) => { const d = db[name].find((x) => matches(x, f)); if (!d) return null; Object.assign(d, patch, { updatedAt: new Date() }); return clone(d); },
    remove: async (f) => { const i = db[name].findIndex((x) => matches(x, f)); if (i >= 0) db[name].splice(i, 1); return i >= 0; },
  });
  return {
    db, col,
    async once(key) { if (once.has(key)) return false; once.add(key); return true; },
    async freqGet(keys) { return Object.fromEntries(keys.map((k) => [k, freq.get(k) || 0])); },
    async freqInc(keys) { for (const k of keys) freq.set(k, (freq.get(k) || 0) + 1); },
    async charge(advertiserId, micros) { const a = db.advertisers.find((x) => eq(x._id, advertiserId)); if (!a || (a.walletMicros || 0) < micros) return false; a.walletMicros -= micros; a.lifetimeSpendMicros = (a.lifetimeSpendMicros || 0) + micros; return true; },
    async credit(advertiserId, micros) { const a = db.advertisers.find((x) => eq(x._id, advertiserId)); if (!a) return null; a.walletMicros = (a.walletMicros || 0) + micros; return clone(a); },
    async incCampaign(id, inc, day) {
      const c = db.campaigns.find((x) => eq(x._id, id)); if (!c) return null;
      c.delivered = c.delivered || { impressions: 0, clicks: 0, completes: 0 };
      for (const k of ['impressions', 'clicks', 'completes']) c.delivered[k] += inc[k] || 0;
      c.spentMicros = (c.spentMicros || 0) + (inc.spentMicros || 0);
      if (!c.today || c.today.day !== day) c.today = { day, spentMicros: 0 };
      c.today.spentMicros += inc.spentMicros || 0;
      return clone(c);
    },
    async incDaily(key, inc, set) {
      let d = db.daily.find((x) => ['day', 'campaignId', 'creativeId', 'websiteId', 'zone'].every((k) => eq(x[k], key[k])));
      if (!d) { d = { _id: oid(), ...key }; db.daily.push(d); }
      for (const [k, v] of Object.entries(inc)) d[k] = (d[k] || 0) + v;
      Object.assign(d, set);
    },
    async incPartner(id, inc) { const p = db.partners.find((x) => eq(x._id, id)); if (!p) return null; p.stats = p.stats || {}; for (const [k, v] of Object.entries(inc)) p.stats[k] = (p.stats[k] || 0) + v; return clone(p); },
    async countAudience(ws, q) {
      const m = db.members.filter((x) => eq(x.workspaceId, ws) && memberMatches(x, q));
      return { total: m.length, web: m.filter((x) => x.reach?.web).length, email: m.filter((x) => x.reach?.email && x.consent?.email).length, wa: m.filter((x) => x.reach?.wa && x.consent?.whatsapp).length };
    },
    async membersFor(ws, q, { channel, exclude = [], limit = 500 }) { const ex = new Set(exclude); const k = { wa: 'whatsapp', sc: 'sc' }[channel] || 'email'; const c = channel === 'wa' ? 'phone' : 'email'; return clone(db.members.filter((x) => eq(x.workspaceId, ws) && x.consent?.[k] && (channel === 'sc' ? x.reach?.sc : x.contact?.[c]) && !ex.has(x.memberRef) && memberMatches(x, q)).slice(0, limit)); },
    async memberIn(ws, q, memberRef) { return db.members.some((x) => eq(x.workspaceId, ws) && x.memberRef === memberRef && memberMatches(x, q)); },
    async upsertMembers(ws, rows) { let n = 0; for (const r of rows) { const i = db.members.findIndex((x) => eq(x.workspaceId, ws) && x.source === r.source && x.memberRef === r.memberRef); const doc = { ...r, workspaceId: ws }; if (i >= 0) db.members[i] = { ...db.members[i], ...doc }; else db.members.push({ _id: oid(), ...doc }); n++; } return n; },
  };
}

// ── MongoDB ───────────────────────────────────────────────────────────────────
export async function createMongoAdsStore() {
  const M = await import('../models/ads.js');
  const { Website, User, OrganizationMember } = await import('../models/index.js');
  const Au = await import('../models/auth.js');
  const MAP = { websites: Website, advertisers: M.Advertiser, advUsers: M.AdvertiserUser, walletTx: M.WalletTx, creatives: M.AdCreative, campaigns: M.AdCampaign, placements: M.AdPlacement, daily: M.AdDaily, invoices: M.AdInvoice, members: M.MemberProfile, audiences: M.Audience, partners: M.Partner, links: M.PartnerLink, clicks: M.PartnerClick, settings: M.SelfServeSettings, designs: M.Design, designPrefs: M.DesignPref, appKeys: M.AppKey, sends: M.MessageSend, payments: M.Payment, wsProfiles: M.WorkspaceProfile, socialPosts: M.SocialPost, clientSocial: M.ClientSocial, oauthStates: M.OAuthState, accounts: Au.LocalAccount, authTokens: Au.AuthToken, authSettings: Au.AuthSettings, users: User, orgMembers: OrganizationMember };
  const col = (name) => { const Md = MAP[name]; return {
    find: (f, { sort, limit } = {}) => { let q = Md.find(f); if (sort) q = q.sort(sort); if (limit) q = q.limit(limit); return q.lean(); },
    findOne: (f) => Md.findOne(f).lean(),
    count: (f) => Md.countDocuments(f),
    create: (doc) => Md.create(doc).then((d) => d.toObject()),
    update: (f, patch) => Md.findOneAndUpdate(f, { $set: patch }, { new: true }).lean(),
    remove: (f) => Md.deleteOne(f).then((r) => r.deletedCount > 0),
  }; };
  return {
    col,
    async once(key) { try { await M.AdOnce.create({ key }); return true; } catch (e) { if (e.code === 11000) return false; throw e; } },
    async freqGet(keys) { const r = await M.AdFreq.find({ key: { $in: keys } }).lean(); const m = Object.fromEntries(r.map((x) => [x.key, x.n])); return Object.fromEntries(keys.map((k) => [k, m[k] || 0])); },
    async freqInc(keys) { if (keys.length) await M.AdFreq.bulkWrite(keys.map((key) => ({ updateOne: { filter: { key }, update: { $inc: { n: 1 }, $setOnInsert: { at: new Date() } }, upsert: true } }))); },
    async charge(advertiserId, micros) { const r = await M.Advertiser.updateOne({ _id: advertiserId, walletMicros: { $gte: micros } }, { $inc: { walletMicros: -micros, lifetimeSpendMicros: micros } }); return r.modifiedCount === 1; },
    credit: (advertiserId, micros) => M.Advertiser.findByIdAndUpdate(advertiserId, { $inc: { walletMicros: micros } }, { new: true }).lean(),
    async incCampaign(id, inc, day) {
      const $inc = { 'delivered.impressions': inc.impressions || 0, 'delivered.clicks': inc.clicks || 0, 'delivered.completes': inc.completes || 0, spentMicros: inc.spentMicros || 0 };
      const r = await M.AdCampaign.findOneAndUpdate({ _id: id, 'today.day': day }, { $inc: { ...$inc, 'today.spentMicros': inc.spentMicros || 0 } }, { new: true }).lean();
      return r || M.AdCampaign.findByIdAndUpdate(id, { $inc, $set: { today: { day, spentMicros: inc.spentMicros || 0 } } }, { new: true }).lean();
    },
    incDaily: (key, inc, set) => M.AdDaily.updateOne(key, { $inc: inc, $set: set }, { upsert: true }),
    incPartner: (id, inc) => M.Partner.findByIdAndUpdate(id, { $inc: Object.fromEntries(Object.entries(inc).map(([k, v]) => [`stats.${k}`, v])) }, { new: true }).lean(),
    async countAudience(ws, q) {
      const mongoose = (await import('mongoose')).default;
      const f = compileQuery(new mongoose.Types.ObjectId(String(ws)), q); // aggregate() does not cast ids
      const [r] = await M.MemberProfile.aggregate([{ $match: f }, { $group: { _id: null, total: { $sum: 1 }, web: { $sum: { $cond: ['$reach.web', 1, 0] } }, email: { $sum: { $cond: [{ $and: ['$reach.email', '$consent.email'] }, 1, 0] } }, wa: { $sum: { $cond: [{ $and: ['$reach.wa', '$consent.whatsapp'] }, 1, 0] } } } }]);
      return r || { total: 0, web: 0, email: 0, wa: 0 };
    },
    async membersFor(ws, q, { channel, exclude = [], limit = 500 }) { const k = { wa: 'whatsapp', sc: 'sc' }[channel] || 'email'; const c = channel === 'wa' ? 'phone' : 'email'; return M.MemberProfile.find({ ...compileQuery(ws, q), [`consent.${k}`]: true, ...(channel === 'sc' ? { 'reach.sc': true } : { [`contact.${c}`]: { $exists: true, $ne: '' } }), ...(exclude.length ? { memberRef: { $nin: exclude } } : {}) }).sort({ _id: 1 }).limit(limit).lean(); },
    async memberIn(ws, q, memberRef) { return !!(await M.MemberProfile.exists({ ...compileQuery(ws, q), memberRef })); },
    async upsertMembers(ws, rows) { if (!rows.length) return 0; const r = await M.MemberProfile.bulkWrite(rows.map((x) => ({ updateOne: { filter: { workspaceId: ws, source: x.source, memberRef: x.memberRef }, update: { $set: { ...x, workspaceId: ws } }, upsert: true } }))); return r.upsertedCount + r.modifiedCount + r.matchedCount - r.modifiedCount; },
  };
}
