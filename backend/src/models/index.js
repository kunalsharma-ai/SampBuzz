// MongoDB data model (Mongoose). Every tenant-owned record carries workspaceId and, where relevant,
// organizationId; all queries go through scope() so records never leak across workspaces.
import mongoose from 'mongoose';
const { Schema, model, models } = mongoose;
const id = Schema.Types.ObjectId;
const opts = { timestamps: true };
const tenant = { workspaceId: { type: id, ref: 'Workspace', required: true, index: true } };
const mk = (name, schema, collection) => models[name] || model(name, schema, collection);

// ── Identity & hierarchy ─────────────────────────────────────────────────────
export const LEVELS = ['console_admin', 'super_workspace', 'organization', 'manager', 'executive'];

export const User = mk('User', new Schema({
  sub: { type: String, required: true, unique: true }, // SampGuard OIDC subject — no duplicate accounts
  email: { type: String, index: true }, name: String,
  isConsoleAdmin: { type: Boolean, default: false },
  jobTitle: String, // designation — deliberately separate from workspace level
  notificationPrefs: { type: Map, of: Boolean, default: {} }, // kind → in-app on/off
  lastLoginAt: Date,
}, opts), 'users');

export const Workspace = mk('Workspace', new Schema({
  name: { type: String, required: true }, slug: { type: String, unique: true },
  features: { type: Map, of: Boolean, default: {} }, // e.g. 'paid:x' → spend approved by Console Admin
  status: { type: String, enum: ['active', 'suspended'], default: 'active' },
}, opts), 'workspaces');

export const Organization = mk('Organization', new Schema({
  ...tenant, name: { type: String, required: true }, slug: { type: String, required: true },
  websiteUrl: String, verifiedDomains: [String], timezone: { type: String, default: 'Asia/Kolkata' },
  branding: { logoMediaId: id, colors: [String], fonts: [String], description: String, contact: { email: String, phone: String }, socialUrls: { type: Map, of: String }, hashtags: [String], guidelines: String },
  creativeThresholds: Schema.Types.Mixed, // rule-based creative evaluation overrides
  approvalPolicy: { required: { type: Boolean, default: true }, approverLevels: { type: [String], default: ['manager', 'super_workspace'] } },
  archived: { type: Boolean, default: false },
}, opts).index({ workspaceId: 1, slug: 1 }, { unique: true }), 'organizations');

export const OrganizationMember = mk('OrganizationMember', new Schema({
  ...tenant, userId: { type: id, ref: 'User', required: true }, organizationIds: [{ type: id, ref: 'Organization' }], // empty = all orgs in workspace
  level: { type: String, enum: LEVELS.slice(1), required: true },
  permissions: { publish: Boolean, approve: Boolean, manageCampaigns: Boolean, manageIntegrations: Boolean },
  socialAccountIds: [{ type: id, ref: 'SocialAccount' }],
}, opts).index({ workspaceId: 1, userId: 1 }, { unique: true }), 'organization_members');

// ── Channels ────────────────────────────────────────────────────────────────
export const SocialAccount = mk('SocialAccount', new Schema({
  ...tenant, organizationId: { type: id, ref: 'Organization', required: true, index: true },
  platform: { type: String, required: true }, externalId: { type: String, required: true }, name: String, url: String,
  status: { type: String, enum: ['connected', 'needs_reauth', 'restricted', 'disconnected', 'error'], default: 'connected' },
  restrictionReason: String, grantedScopes: [String], tokenExpiresAt: Date, credentialId: { type: id, ref: 'EncryptedCredential' },
  connectedBy: { type: id, ref: 'User' }, lastSyncAt: Date, lastError: String, mode: { type: String, enum: ['api', 'manual'], default: 'api' },
}, opts).index({ workspaceId: 1, platform: 1, externalId: 1 }, { unique: true }), 'social_accounts');

export const EncryptedCredential = mk('EncryptedCredential', new Schema({
  ...tenant, kind: { type: String, enum: ['oauth', 'app_password', 'api_key'] }, ciphertext: { type: String, required: true }, keyId: String,
}, opts), 'encrypted_credentials');

export const Website = mk('Website', new Schema({
  ...tenant, organizationId: { type: id, ref: 'Organization', required: true, index: true },
  name: String, url: String, technology: { type: String, enum: ['wordpress', 'custom_site', 'static', 'app'] },
  apiBase: String, credentialId: { type: id, ref: 'EncryptedCredential' }, modules: [String],
  trackingKey: { type: String, unique: true, sparse: true }, status: String, lastCheckedAt: Date, lastError: String,
  // Ads: serve ads on this site; adsSecret signs logged-in member references (never sent to browsers); partnerId marks a publisher partner's site
  adsEnabled: { type: Boolean, default: false }, adsSecret: String, partnerId: { type: id }, category: String,
  kind: { type: String, enum: ['site', 'app'], default: 'site' }, // 'app' = an in-app ad property such as SampConnect
}, opts), 'websites');

// ── Content & publishing ────────────────────────────────────────────────────
export const MediaAsset = mk('MediaAsset', new Schema({
  ...tenant, organizationIds: [id], folder: String, name: String, type: { type: String, enum: ['image', 'video', 'document'] },
  storageKey: String, sha256: { type: String, index: true }, // dedupe identical uploads
  format: String, bytes: Number, width: Number, height: Number, durationSec: Number, uploadedBy: id, archived: Boolean,
}, opts).index({ workspaceId: 1, sha256: 1 }, { unique: true }), 'content_media');

export const ContentItem = mk('ContentItem', new Schema({
  ...tenant, organizationIds: [{ type: id, required: true }], campaignId: id, type: String,
  title: String, caption: String, link: String, mediaIds: [id],
  status: { type: String, enum: ['draft', 'pending_approval', 'approved', 'scheduled', 'publishing', 'published', 'partially_published', 'failed', 'cancelled'], default: 'draft', index: true },
  scheduledAt: { type: Date, index: true }, createdBy: id, approvals: [{ by: id, decision: String, note: String, at: Date }],
}, opts), 'content_items');

export const ContentVariant = mk('ContentVariant', new Schema({
  ...tenant, contentItemId: { type: id, required: true, index: true }, socialAccountId: id, websiteId: id, platform: String,
  caption: String, title: String, link: String, boardId: String, trackedLinkId: id, mediaIds: [id], media: Schema.Types.Mixed, extra: Schema.Types.Mixed, version: { type: Number, default: 1 },
  compatibility: Schema.Types.Mixed,
}, opts), 'content_variants');

export const PublishingJob = mk('PublishingJob', new Schema({
  ...tenant, contentItemId: { type: id, index: true }, variantId: id, platform: String,
  idempotencyKey: { type: String, required: true, unique: true }, // prevents duplicate publishing
  runAt: Date, state: { type: String, enum: ['queued', 'running', 'succeeded', 'failed', 'manual_required', 'cancelled'], default: 'queued' },
  attempts: { type: Number, default: 0 }, lastError: String,
}, opts), 'publishing_jobs');

export const PublishingResult = mk('PublishingResult', new Schema({
  ...tenant, jobId: id, contentItemId: { type: id, index: true }, platform: String, ok: Boolean,
  externalId: String, url: String, manual: Boolean, exportPackage: Schema.Types.Mixed, error: String, at: Date,
  metrics: Schema.Types.Mixed, metricsAt: Date, // per-post platform metrics (Phase 10 sync)
}, opts), 'publishing_results');

// ── Campaigns & tracking ────────────────────────────────────────────────────
export const Campaign = mk('Campaign', new Schema({
  ...tenant, organizationId: { type: id, required: true, index: true }, name: String,
  objective: { type: String, enum: ['brand_awareness', 'lead_generation', 'website_traffic', 'panel_recruitment', 'research_participation', 'healthcare_recruitment', 'b2b_acquisition', 'b2c_acquisition', 'product_promotion', 'service_promotion', 'recruitment', 'company_announcement'] },
  audience: String, countries: [String], regions: [String], startAt: Date, endAt: Date, budget: Number, currency: String,
  description: String, landingPage: String, platforms: [String], assignees: [id],
  status: { type: String, enum: ['planning', 'draft', 'approval', 'active', 'paused', 'completed', 'cancelled'], default: 'planning' },
}, opts), 'campaigns');

export const CampaignLink = mk('CampaignLink', new Schema({
  ...tenant, organizationId: { type: id, required: true }, campaignId: id, contentItemId: id,
  slug: { type: String, required: true, unique: true }, destination: { type: String, required: true },
  utm: { utm_source: String, utm_medium: String, utm_campaign: String, utm_content: String, utm_term: String },
  sourcePlatform: String, active: { type: Boolean, default: true }, createdBy: id,
}, opts), 'campaign_links');

export const TrackingEvent = mk('TrackingEvent', new Schema({
  workspaceId: { type: id, required: true }, organizationId: id, linkId: { type: id, index: true }, websiteId: id, campaignId: id, contentItemId: id,
  type: { type: String, required: true }, // click | page_view | form_submit | conversion | custom
  name: String, visitor: String, // daily-rotating hash, never raw IP
  traffic: { type: String, enum: ['human', 'bot', 'scanner', 'prefetch'] }, sourcePlatform: String,
  country: String, device: String, referrerHost: String, path: String, utm: Schema.Types.Mixed, at: { type: Date, default: Date.now },
}).index({ workspaceId: 1, at: -1 }).index({ linkId: 1, at: -1 }), 'tracking_events');

export const AnalyticsSnapshot = mk('AnalyticsSnapshot', new Schema({
  ...tenant, organizationId: id, socialAccountId: id, platform: String, date: { type: String, required: true }, // YYYY-MM-DD
  metrics: Schema.Types.Mixed, // only metrics the platform actually returned; definitions kept per platform
  source: { type: String, default: 'platform_api' },
}).index({ socialAccountId: 1, date: 1 }, { unique: true }), 'analytics_snapshots');

// ── Operations ──────────────────────────────────────────────────────────────
export const AuditLog = mk('AuditLog', new Schema({
  workspaceId: { type: id, index: true }, userId: id, action: String, target: String, targetId: String, meta: Schema.Types.Mixed, at: { type: Date, default: Date.now },
}), 'audit_logs');

export const Notification = mk('Notification', new Schema({
  ...tenant, userId: { type: id, index: true }, kind: String, title: String, body: String, link: String, readAt: Date,
}, opts), 'notifications');

export const ApiUsageLog = mk('ApiUsageLog', new Schema({
  ...tenant, platform: String, socialAccountId: id, endpoint: String, units: Number, costUsd: Number, at: { type: Date, default: Date.now },
}), 'api_usage_logs');

export const AutomationWorkflow = mk('AutomationWorkflow', new Schema({
  ...tenant, organizationId: id, name: String, enabled: Boolean,
  trigger: { event: String, params: Schema.Types.Mixed }, steps: [{ kind: { type: String, enum: ['condition', 'action', 'delay', 'approval', 'complete'] }, params: Schema.Types.Mixed }],
}, opts), 'automation_workflows');

export const OAuthSession = mk('OAuthSession', new Schema({
  ...tenant, organizationId: id, userId: id, provider: String, state: { type: String, unique: true }, codeVerifier: String,
  credentialCipher: String, discovered: Schema.Types.Mixed, // accounts found after consent, awaiting explicit selection
  expiresAt: { type: Date, index: { expires: 0 } },
}, opts), 'oauth_sessions');

export const ContentTemplate = mk('ContentTemplate', new Schema({
  ...tenant, organizationId: { type: id, index: true }, platform: String, name: String, body: String, // {{caption}} {{link}} {{hashtags}} {{org}}
  width: Number, height: Number,
}, opts), 'content_templates');

export const AutomationExecution = mk('AutomationExecution', new Schema({
  ...tenant, workflowId: { type: id, index: true }, event: Schema.Types.Mixed, status: String, resumeAt: Number, context: Schema.Types.Mixed, log: Schema.Types.Mixed,
}, opts), 'automation_executions');

export const ReportRun = mk('ReportRun', new Schema({
  ...tenant, organizationId: id, type: String, period: { from: String, to: String }, format: String, storageKey: String, status: String, requestedBy: id,
  schedule: String, // cron for scheduled reports
}, opts), 'report_runs');

// WhatsApp recipients: only people who opted in (with when/where recorded) can be messaged.
export const WhatsAppContact = mk('WhatsAppContact', new Schema({
  ...tenant, organizationId: { type: id, required: true, index: true }, phone: { type: String, required: true }, name: String, tags: [String],
  optInAt: { type: Date, required: true }, optInSource: { type: String, required: true }, optedOutAt: Date,
}, opts).index({ organizationId: 1, phone: 1 }, { unique: true }), 'whatsapp_contacts');

export async function connectDb(uri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { maxPoolSize: 10 });
  return mongoose.connection;
}
