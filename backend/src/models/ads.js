// Ads module data model: advertisers, wallets, creatives, campaigns, placements, delivery,
// audiences (consented panel profiles), partners and self-serve. Money is stored as integer
// micro-rupees (1 ₹ = 1,000,000) so fractional CPM charges never lose precision.
import mongoose from 'mongoose';
const { Schema, model, models } = mongoose;
const id = Schema.Types.ObjectId;
const opts = { timestamps: true };
const tenant = { workspaceId: { type: id, ref: 'Workspace', required: true, index: true } };
const mk = (name, schema, collection) => models[name] || model(name, schema, collection);

export const Advertiser = mk('Advertiser', new Schema({
  ...tenant, name: { type: String, required: true }, industry: String, category: String, // category drives brand-safety blocks
  house: { type: Boolean, default: false }, // own brands: free, fills unsold space
  billingEmail: String, gstin: String, billingAddress: String, defaultModel: { type: String, enum: ['CPM', 'CPC', 'CPV', 'Flat'], default: 'CPM' },
  walletMicros: { type: Number, default: 0 }, lifetimeSpendMicros: { type: Number, default: 0 },
  plan: { type: String, enum: ['free', 'basic', 'pro'], default: 'free' }, trusted: { type: Boolean, default: false },
  freeTrialLeft: { type: Number, default: 0 }, status: { type: String, enum: ['onboarding', 'active', 'suspended'], default: 'onboarding' },
}, opts), 'ad_advertisers');

// Client portal access: a SampGuard user linked to one advertiser (invite by email, claimed on first sign-in).
export const AdvertiserUser = mk('AdvertiserUser', new Schema({
  ...tenant, advertiserId: { type: id, required: true, index: true }, email: { type: String, required: true, lowercase: true }, userId: { type: id, index: true },
  role: { type: String, enum: ['owner', 'viewer'], default: 'owner' },
}, opts).index({ advertiserId: 1, email: 1 }, { unique: true }), 'ad_advertiser_users');

export const WalletTx = mk('WalletTx', new Schema({
  ...tenant, advertiserId: { type: id, required: true, index: true }, kind: { type: String, enum: ['credit', 'refund', 'adjust'], required: true },
  amountMicros: { type: Number, required: true }, note: String, reference: String, createdBy: String,
}, opts), 'ad_wallet_tx');

export const AdCreative = mk('AdCreative', new Schema({
  ...tenant, advertiserId: { type: id, required: true, index: true }, name: String,
  type: { type: String, enum: ['image', 'banner', 'video', 'native', 'html5'], required: true },
  assetUrl: String, width: Number, height: Number, durationSec: Number,
  headline: String, body: String, cta: String, clickUrl: String,
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true }, rejectReason: String,
  reviewedBy: String, reviewedAt: Date, source: { type: String, enum: ['agency', 'self_serve', 'design_editor'], default: 'agency' },
}, opts), 'ad_creatives');

export const AdCampaign = mk('AdCampaign', new Schema({
  ...tenant, advertiserId: { type: id, required: true, index: true }, name: { type: String, required: true },
  goal: String, model: { type: String, enum: ['CPM', 'CPC', 'CPV', 'Flat', 'House'], required: true }, rate: { type: Number, default: 0 }, // ₹ per unit
  budgetMicros: { type: Number, default: 0 }, dailyCapMicros: { type: Number, default: 0 }, goalImpressions: { type: Number, default: 0 },
  startAt: Date, endAt: Date, pacing: { type: String, enum: ['even', 'asap', 'front'], default: 'even' },
  priority: { type: String, enum: ['sponsorship', 'standard', 'house'], default: 'standard' },
  targeting: {
    websiteIds: [id], zones: [String], devices: [String], daypart: [String], // daypart entries "dow-hour", e.g. "1-09" (Mon 9am IST)
    audienceId: { type: id }, freqCapPerDay: { type: Number, default: 3 },
  },
  social: { accountIds: [id], caption: String },
  paidSocial: Schema.Types.Mixed, // { platform, dailyBudget, countries, cities, ageMin, ageMax, genders, placements, interests, objective, cta, primaryText, marginPct, ext:{platform ids}, state, charged, syncedAt, error } // own_social: which client pages to post to (empty = all) and the caption
  lastFlatDay: String, // Flat-rate campaigns: last IST day already charged
  message: Schema.Types.Mixed, // email subject/text, WhatsApp template name, language and parameters
  channels: [String], // site, email, wa, own_social, paid_social
  creativeIds: [id],
  status: { type: String, enum: ['draft', 'pending_review', 'live', 'paused', 'ended', 'rejected'], default: 'draft', index: true },
  pauseReason: String, rejectReason: String, source: { type: String, enum: ['agency', 'self_serve'], default: 'agency' },
  delivered: { impressions: { type: Number, default: 0 }, clicks: { type: Number, default: 0 }, completes: { type: Number, default: 0 } },
  spentMicros: { type: Number, default: 0 }, today: { day: String, spentMicros: { type: Number, default: 0 } },
  createdBy: String, approvedBy: String,
}, opts), 'ad_campaigns');

const zoneSchema = new Schema({
  enabled: { type: Boolean, default: true }, formats: [String], devices: { type: [String], default: ['all'] },
  skip: { mode: { type: String, enum: ['none', 'after', 'full', 'any'], default: 'any' }, sec: { type: Number, default: 5 } },
  delaySec: { type: Number, default: 0 }, durationSec: { type: Number, default: 8 }, freqPerDay: { type: Number, default: 0 },
  label: { type: Boolean, default: true }, fallbackCreativeIds: [id],
}, { _id: false });

export const AdPlacement = mk('AdPlacement', new Schema({
  ...tenant, websiteId: { type: id, required: true, index: true },
  page: { type: String, required: true }, // exact path "/", prefix "/blog/*" or "*" for every page
  name: String, maxAds: { type: Number, min: 1, max: 8, default: 3 }, zones: { type: Map, of: zoneSchema, default: {} },
  blockedCategories: [String], active: { type: Boolean, default: true },
}, opts).index({ websiteId: 1, page: 1 }, { unique: true }), 'ad_placements');

// Daily delivery aggregates per campaign × site × zone (reports, invoices, proof).
export const AdDaily = mk('AdDaily', new Schema({
  ...tenant, day: { type: String, required: true }, campaignId: id, advertiserId: id, creativeId: id, websiteId: id, zone: String,
  impressions: { type: Number, default: 0 }, views: { type: Number, default: 0 }, clicks: { type: Number, default: 0 },
  q25: Number, q50: Number, q75: Number, completes: { type: Number, default: 0 }, skips: { type: Number, default: 0 }, closes: { type: Number, default: 0 },
  spendMicros: { type: Number, default: 0 }, lastPath: String, lastAt: Date,
}).index({ day: 1, campaignId: 1, creativeId: 1, websiteId: 1, zone: 1 }, { unique: true }), 'ad_daily');

// One-time markers: each (token, event) counts once; frequency counters per visitor per day. Both expire.
export const AdOnce = mk('AdOnce', new Schema({ key: { type: String, unique: true }, at: { type: Date, default: Date.now, expires: 60 * 60 * 6 } }), 'ad_once');
export const AdFreq = mk('AdFreq', new Schema({ key: { type: String, unique: true }, n: { type: Number, default: 0 }, at: { type: Date, default: Date.now, expires: 60 * 60 * 48 } }), 'ad_freq');

export const AdInvoice = mk('AdInvoice', new Schema({
  ...tenant, advertiserId: { type: id, required: true, index: true }, number: { type: String, unique: true }, period: String,
  subtotalMicros: Number, gstRate: { type: Number, default: 0.18 }, gstMicros: Number, totalMicros: Number,
  lines: [{ campaignId: id, name: String, impressions: Number, clicks: Number, amountMicros: Number }],
  status: { type: String, enum: ['due', 'paid', 'void'], default: 'due' },
  seller: Schema.Types.Mixed, sac: String, supply: { type: String, enum: ['auto', 'intra', 'inter'], default: 'auto' }, notes: String, // GST settings as they were when issued
}, opts), 'ad_invoices');

// ── Audiences: consented panel member profiles synced from MADP (SampConnect profiles mirror these) ──
// Only opaque member references are stored here; names, phone numbers and emails stay in the
// source systems. Advertisers only ever receive counts.
export const MemberProfile = mk('MemberProfile', new Schema({
  ...tenant, source: { type: String, enum: ['t2o', 'mfr', 'mhoh', 'mhop', 'mhoc', 'scnet', 'own'], required: true, index: true },
  memberRef: { type: String, required: true }, attrs: { type: Schema.Types.Mixed, default: {} },
  consent: { offers: { type: Boolean, default: false }, email: Boolean, whatsapp: Boolean, health: Boolean, sc: Boolean }, // sc = sponsored messages inside SampConnect
  reach: { web: Boolean, email: Boolean, wa: Boolean, sc: Boolean },
  contact: { email: String, phone: String }, // vault-encrypted; decrypted only by the sender, never returned by the API
}, opts).index({ workspaceId: 1, source: 1, memberRef: 1 }, { unique: true }), 'ad_member_profiles');

export const Audience = mk('Audience', new Schema({
  ...tenant, name: { type: String, required: true }, query: { type: Schema.Types.Mixed, required: true },
  sensitive: { type: Boolean, default: false }, ownerAdvertiserId: id, size: Number, reach: Schema.Types.Mixed, countedAt: Date, createdBy: String,
}, opts), 'ad_audiences');

// ── Partners: publishers (extra inventory), affiliates and traffic vendors ──────────
export const Partner = mk('Partner', new Schema({
  ...tenant, name: { type: String, required: true }, type: { type: String, enum: ['publisher', 'affiliate', 'vendor'], required: true },
  payout: { model: { type: String, enum: ['rev_share', 'CPA', 'CPL', 'CPC'], required: true }, rate: Number }, // rate: share 0–1 or ₹ per action
  website: String, postbackUrl: String, contactEmail: String,
  showToClients: { type: Boolean, default: false }, // clients see a neutral 'Partner site' label unless this is on
  status: { type: String, enum: ['pending', 'active', 'paused', 'auto_paused'], default: 'pending' },
  stats: { clicks: { type: Number, default: 0 }, invalid: { type: Number, default: 0 }, conversions: { type: Number, default: 0 }, earnedMicros: { type: Number, default: 0 } },
}, opts), 'ad_partners');

export const PartnerLink = mk('PartnerLink', new Schema({
  ...tenant, code: { type: String, unique: true }, partnerId: { type: id, required: true, index: true }, campaignId: id, destination: { type: String, required: true }, sub: String,
}, opts), 'ad_partner_links');

export const PartnerClick = mk('PartnerClick', new Schema({
  ...tenant, clickId: { type: String, unique: true }, partnerId: { type: id, index: true }, linkId: id, campaignId: id, sub: String,
  visitor: String, valid: Boolean, reason: String, convertedAt: Date, payoutMicros: Number,
}, opts), 'ad_partner_clicks');

// ── Self-serve ────────────────────────────────────────────────────────────────
export const SelfServeSettings = mk('SelfServeSettings', new Schema({
  ...tenant, approvalMode: { type: String, enum: ['manual', 'trusted', 'auto'], default: 'manual' },
  channels: { type: Map, of: Boolean, default: { site: true, trial: true, own_social: true, paid_social: true, member: true, wa: true } },
  zonesOpen: { type: [String], default: ['topbar', 'hbanner', 'hero', 'inline1', 'inline2', 'sideL', 'sideR', 'footer', 'sticky'] },
  madpSync: Schema.Types.Mixed, // last automatic member sync from MADP
  audienceNames: Schema.Types.Mixed, // client-facing names for audience sources (panel brands are never shown to clients)
  seller: Schema.Types.Mixed, // invoice issuer: name, gstin, address, email, sac
  emailRate: { type: Number, default: 0.3 }, waRate: { type: Number, default: 1.2 }, scRate: { type: Number, default: 0.1 }, // ₹ per message sent
  marginPct: { type: Number, default: 25 }, freeTrialImpressions: { type: Number, default: 10000 }, dailyCapMicros: { type: Number, default: 25_000_000_000 },
  blockedCategories: { type: [String], default: ['alcohol', 'gambling', 'tobacco', 'competitor_panels', 'unapproved_medicine', 'crypto_schemes'] },
  baseCpm: { type: Number, default: 180 },
}, opts), 'ad_selfserve_settings');

// ── Design Editor ────────────────────────────────────────────────────────────
export const Design = mk('Design', new Schema({
  ...tenant, name: { type: String, required: true }, sz: String, W: Number, H: Number, doc: { type: Schema.Types.Mixed, required: true },
  status: { type: String, enum: ['draft', 'in_review', 'approved', 'published'], default: 'draft' }, version: { type: Number, default: 1 },
  history: [{ at: Date, by: String, doc: Schema.Types.Mixed }], comments: [{ by: String, name: String, text: String, at: Date }],
  clientTemplate: { type: Boolean, default: false }, createdBy: String, updatedBy: String,
}, opts), 'designs');
export const DesignPref = mk('DesignPref', new Schema({ ...tenant, aiEnabled: { type: Boolean, default: false }, aiApprovedBy: String, aiApprovedAt: Date }, opts), 'design_prefs');

// App keys entered in Setup → Connect apps (instance-wide, encrypted with the vault; never returned in clear).
export const AppKey = mk('AppKey', new Schema({ provider: { type: String, required: true, unique: true }, cipher: String, updatedBy: String, lastTest: Schema.Types.Mixed }, opts), 'app_keys');
// One row per email / WhatsApp message sent for an ad campaign (dedupe, delivery status, billing).
const messageSendSchema = new Schema({ ...tenant, campaignId: { type: Schema.Types.ObjectId, index: true }, advertiserId: Schema.Types.ObjectId, memberRef: String, channel: { type: String, enum: ['email', 'wa', 'sc'] }, status: { type: String, enum: ['queued', 'sent', 'delivered', 'read', 'failed', 'skipped'], default: 'queued' }, providerId: { type: String, index: true }, error: String, costMicros: { type: Number, default: 0 }, day: String }, opts);
messageSendSchema.index({ campaignId: 1, memberRef: 1, channel: 1 }, { unique: true });
export const MessageSend = mk('MessageSend', messageSendSchema, 'message_sends');
// Online wallet top-ups (Razorpay). status moves created → paid exactly once; the wallet is credited on that move.
export const Payment = mk('Payment', new Schema({ ...tenant, advertiserId: { type: id, ref: 'Advertiser', index: true }, provider: { type: String, default: 'razorpay' }, orderId: { type: String, unique: true }, paymentId: String, amountMicros: Number, status: { type: String, enum: ['created', 'paid', 'failed'], default: 'created' }, paidVia: String, createdBy: String }, opts), 'payments');
// What a workspace is: the panel network (Frequent Research) or a company that bought a SampConnect workspace.
export const WorkspaceProfile = mk('WorkspaceProfile', new Schema({ ...tenant, kind: { type: String, enum: ['network', 'sc_client'], default: 'network' }, scWorkspaceId: { type: String, index: true, sparse: true }, company: String }, opts), 'workspace_profiles');
// Clients' own social pages, connected by the client through the official OAuth flow (tokens vault-encrypted).
export const ClientSocial = mk('ClientSocial', new Schema({ ...tenant, advertiserId: { type: id, index: true }, platform: { type: String, enum: ['facebook', 'instagram', 'linkedin'] }, externalId: String, name: String, url: String, cipher: String, status: { type: String, enum: ['connected', 'disconnected', 'needs_reauth'], default: 'connected' }, tokenExpiresAt: Date, connectedBy: String, lastError: String }, opts), 'client_social_accounts');
// One row per post made on a client's page for a campaign.
export const SocialPost = mk('SocialPost', new Schema({ ...tenant, campaignId: { type: id, index: true }, advertiserId: id, accountId: id, platform: String, status: { type: String, enum: ['queued', 'posted', 'failed'], default: 'queued' }, externalId: String, url: String, error: String, postedAt: Date, attempts: { type: Number, default: 0 } }, opts), 'client_social_posts');
// Short-lived OAuth state for the client portal (expires after 15 minutes).
export const OAuthState = mk('OAuthState', new Schema({ state: { type: String, unique: true }, workspaceId: id, advertiserId: id, userId: String, provider: String, codeVerifier: String, cipher: String, discovered: Schema.Types.Mixed, expiresAt: { type: Date, expires: 0 } }), 'client_oauth_states');
