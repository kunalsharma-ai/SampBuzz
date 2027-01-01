// Production entry point: MongoDB + Redis/BullMQ + SampGuard OIDC.
import { loadConfig } from './config.js';
import path from 'node:path';
import { connectDb, User, OrganizationMember, Workspace } from './models/index.js';
import { createVault } from './lib/vault.js';
import { adminRouter, consoleRouter } from './routes/admin.js';
import { oauthRouters } from './routes/oauth.js';
import { mediaRouter } from './routes/media.js';
import { operationsRouter } from './routes/operations.js';
import { createMongoRepo } from './repo/mongo.js';
import { createTokenVerifier } from './auth/oidc.js';
import { createConnection, createQueueApi } from './publishing/queue.js';
import { createApp } from './app.js';
import { adsRouters } from './routes/ads.js';
import { designsRouter } from './routes/designs.js';
import { createMongoAdsStore } from './ads/store.js';
import { AdvertiserUser } from './models/ads.js';
import { AuditLog } from './models/index.js';

const config = loadConfig();
if (!config.trackingSecret || config.trackingSecret.length < 32) throw new Error('TRACKING_SECRET must be at least 32 characters');
await connectDb(config.mongoUri);
const queueApi = createQueueApi(createConnection(config.redisUrl), config.publishing);
const vault = createVault(config.vault);
const oauth = oauthRouters({ config, vault });
const adsStore = await createMongoAdsStore();
adsStore.audit = (e) => AuditLog.create(e);
const ads = adsRouters({ config, store: adsStore, storageDir: config.storageDir, mediaPublicBase: config.mediaPublicBase });

// Map SampGuard subject → SampBuzz user (created on first sign-in; memberships granted by admins).
async function resolveUser(claims) {
  const user = await User.findOneAndUpdate({ sub: claims.sub }, { $set: { email: claims.email, name: claims.name, lastLoginAt: new Date() } }, { upsert: true, new: true }).lean();
  const memberships = await OrganizationMember.find({ userId: user._id }).lean();
  // Advertiser portal access: claim pending email invites on first sign-in, then match by user id.
  if (claims.email && claims.email_verified !== false) await AdvertiserUser.updateMany({ email: String(claims.email).toLowerCase(), userId: null }, { $set: { userId: user._id } });
  const advertisers = await AdvertiserUser.find({ userId: user._id }).lean();
  if (!user.isConsoleAdmin && !memberships.length && !advertisers.length) return null;
  return { id: String(user._id), name: user.name, email: user.email, isConsoleAdmin: user.isConsoleAdmin, advertisers: advertisers.map((a) => ({ workspaceId: String(a.workspaceId), advertiserId: String(a.advertiserId), role: a.role })), memberships: memberships.map((m) => ({ workspaceId: String(m.workspaceId), level: m.level, organizationIds: (m.organizationIds || []).map(String), permissions: m.permissions || {} })) };
}

const app = createApp({
  config, repo: createMongoRepo(), resolveUser, verifyToken: createTokenVerifier(config.oidc),
  enqueue: queueApi.enqueue,
  isPaidApproved: async (ws, platform) => !!(await Workspace.findById(ws, { features: 1 }).lean())?.features?.[`paid:${platform}`],
  staticMediaDir: path.join(config.storageDir, 'media'),
  extra: {
    public: [oauth.pub, ads.pub],
    authed: [consoleRouter(), ads.portal],
    workspace: [adminRouter({ vault, keyId: config.vault.keyId }), oauth.authed, mediaRouter({ storageDir: config.storageDir, queueApi }), operationsRouter({ config, vault, queueApi, storageDir: config.storageDir }), ads.admin, designsRouter({ store: adsStore })],
  },
});
app.listen(config.port, () => console.log(`SampBuzz API listening on :${config.port}`));
