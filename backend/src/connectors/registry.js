// Integration capability & cost register. Values checked against official developer docs in Dec 2026.
// Editable data, not logic: update here when a platform changes terms. `paid: true` integrations stay
// disabled until a Console Administrator approves spend (see integration.approvedSpend).
export const PLATFORMS = {
  linkedin: {
    name: 'LinkedIn', kind: 'social', paid: false, status: 'requires_approval',
    approval: 'Community Management API access request (Development tier, then Standard tier with screencast). Verified org website & LinkedIn Page.',
    scopes: ['w_organization_social', 'r_organization_social', 'rw_organization_admin', 'r_organization_followers'],
    publishing: ['text', 'image', 'multi_image', 'video', 'document'], analytics: ['followers', 'page_views', 'post_impressions', 'reactions', 'comments', 'shares', 'clicks'],
    limits: 'Per-app and per-member daily request limits (shown in developer portal).',
  },
  facebook: {
    name: 'Facebook Pages', kind: 'social', paid: false, status: 'requires_approval',
    approval: 'Meta App Review (pages_manage_posts, pages_read_engagement) and Business Verification.',
    publishing: ['text', 'link', 'image', 'multi_image', 'video'], analytics: ['page_followers', 'post_impressions', 'reach', 'engagement', 'video_views'],
    limits: 'Graph API usage-based throttling (X-App-Usage headers).',
  },
  instagram: {
    name: 'Instagram', kind: 'social', paid: false, status: 'requires_approval',
    approval: 'Meta App Review for content publishing; Instagram professional (business/creator) account.',
    publishing: ['image', 'video', 'reel', 'carousel'], analytics: ['impressions', 'reach', 'likes', 'comments', 'saves', 'shares', 'profile_visits'],
    limits: 'Docs state 50 and 100 API posts per rolling 24h in different sections — SampBuzz reads the live value from content_publishing_limit before publishing.',
  },
  threads: {
    name: 'Threads', kind: 'social', paid: false, status: 'requires_approval',
    approval: 'App Review for threads_content_publish to post beyond app testers.',
    publishing: ['text', 'image', 'video', 'carousel'], analytics: ['views', 'likes', 'replies', 'reposts', 'quotes'],
    limits: '250 API-published posts per profile per 24h (carousel = 1).',
  },
  youtube: {
    name: 'YouTube', kind: 'social', paid: false, status: 'available',
    approval: 'Google OAuth consent screen verification; quota above default requires a compliance audit.',
    publishing: ['video', 'short'], analytics: ['subscribers', 'views', 'watch_time', 'likes', 'comments'],
    limits: '10,000 quota units/day by default; video uploads are the most expensive operation.',
  },
  pinterest: {
    name: 'Pinterest', kind: 'social', paid: false, status: 'requires_approval',
    approval: 'Trial access on approval (Pins are sandbox-only); Standard access needs a demo video.',
    publishing: ['image', 'video'], analytics: ['impressions', 'saves', 'pin_clicks', 'outbound_clicks'],
    limits: 'Trial: 1,000 requests/day. Standard: per-user-per-app rate limits.',
  },
  x: {
    name: 'X / Twitter', kind: 'social', paid: true, status: 'restricted_paid',
    approval: 'Developer account + prepaid credits. Pay-per-use: about $0.015 per post, $0.20 per post containing a URL (Dec 2026).',
    publishing: ['text', 'image', 'video'], analytics: ['impressions', 'likes', 'reposts', 'replies'],
    limits: 'Per-request billing; per-user posting rate limits.',
  },
  whatsapp: {
    name: 'WhatsApp Business', kind: 'messaging', paid: true, status: 'restricted_paid',
    approval: 'Meta Business verification, approved message templates, opted-in recipients only.',
    publishing: ['template_message'], analytics: ['sent', 'delivered', 'read'],
    limits: 'Charged per delivered template message by country and category; service messages also charged since 1 Oct 2026.',
  },
  wordpress: {
    name: 'WordPress site', kind: 'website', paid: false, status: 'available',
    approval: 'Application password for a dedicated editor user on the site.',
    publishing: ['blog', 'announcement', 'page'], analytics: ['via_sampbuzz_tracker'], limits: 'Host-dependent.',
  },
  custom_site: {
    name: 'Custom website API', kind: 'website', paid: false, status: 'available',
    approval: 'Add the SampBuzz content endpoints to the site backend (endpoint spec delivered in Phase 9 — see docs/ARCHITECTURE.md).',
    publishing: ['blog', 'announcement', 'banner'], analytics: ['via_sampbuzz_tracker'], limits: 'Own infrastructure.',
  },
};

// Platform-specific content rules used by the compatibility engine. Values are defaults and
// can be overridden per organization (brand_settings.platformRules).
export const RULES = {
  linkedin: { text: 3000, media: { min: 0, max: 20, types: ['image', 'video', 'document'] }, mixImageVideo: false, videoMaxSec: 900 },
  facebook: { text: 63206, media: { min: 0, max: 10, types: ['image', 'video'] }, mixImageVideo: false, videoMaxSec: 14400 },
  instagram: { text: 2200, hashtags: 30, media: { min: 1, max: 10, types: ['image', 'video'] }, mixImageVideo: true, videoMaxSec: 900, linksClickable: false, imageFormats: ['jpeg'] },
  threads: { text: 500, media: { min: 0, max: 20, types: ['image', 'video'] }, mixImageVideo: true, videoMaxSec: 300 },
  youtube: { title: 100, text: 5000, media: { min: 1, max: 1, types: ['video'] }, needsTitle: true, shortMaxSec: 180 },
  pinterest: { title: 100, text: 500, media: { min: 1, max: 1, types: ['image', 'video'] }, needsBoard: true, needsLink: true },
  x: { text: 280, urlLength: 23, media: { min: 0, max: 4, types: ['image', 'video'] }, mixImageVideo: false },
  whatsapp: { templateOnly: true, media: { min: 0, max: 1, types: ['image', 'video', 'document'] } },
  wordpress: { needsTitle: true, media: { min: 0, max: 50, types: ['image', 'video', 'document'] } },
  custom_site: { needsTitle: true, media: { min: 0, max: 50, types: ['image', 'video', 'document'] } },
};
