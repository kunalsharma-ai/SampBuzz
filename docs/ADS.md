# SampBuzz Ads — ad server, client portal, audiences and partners

SampBuzz can sell and serve ads on your own websites and tools (Frequent Research, Turn2Opinion,
MyHealthOpinions, MyFrequentRewards, SampForce…), run your own house ads in unsold space, give
advertisers a self-serve portal, target consented panel members by profile, and buy traffic from
partners. This document covers what is built (Phase 1), how to set it up, and what comes next.

## What is built (Phase 1 — backend + site script)

| Area | Built | Where |
|---|---|---|
| Ad decision engine: page matching, zones, max ads per page, priority tiers (sponsorship → standard → house), pacing, frequency caps, dayparts, devices, advertiser separation, one modal per page, brand-safety blocks, house fallback | ✅ | `backend/src/ads/engine.js` |
| Billing: CPM / CPC / CPV charges in integer micro-rupees, prepaid wallets, auto-pause at ₹0 and auto-resume on top-up, budget and daily caps, GST invoices | ✅ | `backend/src/ads/billing.js`, `routes/ads.js` |
| Site script: in-page slots, sticky bar, floating corner, popup and full-screen overlays, video with the four skip modes, viewability-based impressions, click tracking, accessible close/skip buttons | ✅ | `backend/public/sb-ads.js` |
| Signed ad tokens (no forged impressions/clicks), each event counted once, bot/scanner filtering, no ads served to bots | ✅ | `backend/src/ads/security.js` |
| Audience engine on panel attributes (50+ attributes, 10 groups), ALL / OR / EXCLUDE rules, consent-only counting, health attributes agency-only with explicit consent and a 500 minimum, clients see rounded counts only (minimum 100) | ✅ | `backend/src/ads/audience.js` |
| Member audience campaigns on your sites for signed-in members (site signs an opaque member reference; no personal data reaches the browser script) | ✅ | `security.js`, `/ads/serve?m=` |
| Agency admin API: advertisers, wallet credits, portal invites, creatives review, campaigns with approval flow, placements, reports, audiences, member import, partners, self-serve settings, approval queue, invoices | ✅ | `routes/ads.js` (`admin`) |
| Client portal API: own data only, summary, reports, proof of delivery, invoices, wallet, audience counts, creative upload, self-serve free and paid ads | ✅ | `routes/ads.js` (`portal`) |
| Partners: affiliate/vendor tracking links, repeat-click filter, conversion pixel, CPA/CPL payouts, revenue share for publisher sites, postbacks, auto-pause at 40% invalid traffic | ✅ | `routes/ads.js` (`pub`, `admin`) |
| Local demo with no database (`npm run ads:demo`) | ✅ | `backend/scripts/ads-demo.js` |

Verified: 15 automated ads tests (engine, billing, audience, security, and the full HTTP flow), plus a
browser run of the demo page (banner, native, sticky, popup video with "Skip in 5 → Skip ad", CPM and
CPC charges, skip/close/quartile events, mobile layout, Esc ignored while an ad is not yet skippable).

### Not built yet (next phases)

| Phase | What |
|---|---|
| 2 | React screens: Ads Manager, Placement Designer with page preview, Campaign wizard, Creatives review, Advertisers & Billing, Reports, Audience Builder, Partners, Self-serve Control, Client Portal |
| 3 | Design Editor in the React app (templates, all sizes, resize-for-all, bulk CSV, live data, animation/video, client lock, exports) and "use design as ad creative" |
| 4 | Delivery to channels beyond websites: email and WhatsApp to opted-in members; client social pages (organic posts) and paid social campaigns through Meta, LinkedIn and Google Ads APIs — restricted until platform app review and admin approval |
| 4 | Online wallet top-ups (Razorpay account needed), invoice PDFs, Flat-rate daily billing in the worker, screenshot-style proof images |

## Set up ads on a website

1. **Enable ads** (manager): `POST /api/v1/ads/websites/:websiteId/enable`. The response holds the
   embed code and, the first time only, a `memberSecret` — keep it on that website's server.
2. **Add the script once** to the site's layout:
   ```html
   <script async src="https://buzz.frequentresearch.com/api/v1/ads/sb-ads.js" data-key="trk_..."></script>
   ```
3. **Add slots** where in-page ads may appear:
   ```html
   <div data-sampbuzz-zone="hbanner"></div>   <!-- topbar, hbanner, hero, inline1, inline2, sideL, sideR, footer -->
   ```
   Sticky bar, floating corner, popup and full-screen ads need no slot; the script adds them when the
   page's placement uses them. A page can opt out with `<html data-sampbuzz-off>`.
4. **Create a placement** for the page: `PUT /api/v1/ads/placements` with `page` (`/`, `/blog/*` or
   `*`), `maxAds` (1–8) and per-zone rules:

   | Field | Meaning |
   |---|---|
   | `formats` | image, banner, video, native, html5 (limited to what the zone allows) |
   | `devices` | all / desktop / mobile / tablet (sidebars never show on mobile) |
   | `skip.mode` | `none` — cannot be skipped, closes itself; `after` — Skip button after `skip.sec` (2–30) seconds; `full` — can be closed only at the end; `any` — can be closed at once |
   | `delaySec` | popup appears after N seconds |
   | `durationSec` | how long an image popup stays (for `none` / `full`) |
   | `freqPerDay` | how often one visitor sees this zone per day (e.g. popup once a day) |
   | `label` | show the "Ad · Advertiser" label (keep on — required for transparency) |
   | `fallbackCreativeIds` | house creatives that fill the zone when no campaign fits |

### Member audiences on your own sites

Your site's server signs the logged-in member's opaque id with the site's `memberSecret`
(`signMemberRef` in `backend/src/ads/security.js` shows the exact format) and puts it on the script
tag as `data-member="..."`. SampBuzz checks the signature and whether that member is in the
campaign's audience. Names, emails and phone numbers never go to SampBuzz or the browser.

### Syncing panel profiles (MADP, SampConnect)

`POST /api/v1/ads/audiences/members/import` with up to 5,000 members per call:
`{ source, memberRef, attrs, consent: { offers, email, whatsapp, health }, reach: { web, email, wa } }`.
Only attribute ids from the catalog are accepted (`GET /api/v1/ads/audiences/catalog`). Members
without `consent.offers` are never counted or targeted; health attributes also need `consent.health`.
**Action needed:** map MADP's and SampConnect's real profile questions to the catalog ids.

## Money

All amounts are stored as integer micro-rupees (₹1 = 1,000,000). CPM charges rate/1000 per counted
impression, CPC charges per valid click, CPV charges when a video completes; house campaigns are free.
Wallets are prepaid; when a charge cannot be covered the campaign pauses (`wallet_empty`) and resumes
automatically after a top-up. Invoices add GST at 18%.

## Privacy and trust

- An impression counts only when at least half the ad is visible for one second; each event counts
  once per served ad; bots, link scanners and headless browsers are never served ads.
- Visitors are identified only by the existing daily-salted hash (no cookies, no stored IPs).
- Advertisers see counts and results only, never member data. Audiences under 100 (500 for health)
  are hidden. Survey answers are never used for targeting.
- Other websites cannot request your ads (origin check); the script and media are served with
  `Cross-Origin-Resource-Policy: cross-origin` so your own sites on other domains can load them.

Legal: using panel members' data for third-party ads needs a separate, clear opt-in and an updated
privacy policy (DPDP Act and Rules), and research data must stay separate from marketing (ESOMAR).
Have your legal team review the consent wording before going live.

## API summary

Public (`/api/v1/ads`): `GET sb-ads.js`, `GET serve`, `POST e`, `GET c`, `GET go/:code`, `GET conv`.
Agency (`/api/v1/ads`, header `X-Workspace-Id`, manager or `manageAds` permission): `meta`,
`advertisers` (+ `/:id/funds`, `/:id/wallet`, `/:id/invite`), `creatives` (+ `/:id/review`),
`campaigns` (+ `/:id/status`), `websites/:id/enable|disable`, `placements`, `reports`,
`audiences` (+ `catalog`, `count`, `members/import`), `partners` (+ `/:id/status`, `/:id/links`,
`/:id/clicks`), `selfserve/settings`, `selfserve/queue`, `invoices` (+ `generate`, `/:id/status`).
Client portal (`/api/v1/portal`, signed in with SampGuard after an invite): `me`, `catalog`,
`/:advId/settings|summary|reports|proof|invoices|wallet`, `/:advId/audiences/count`,
`/:advId/audiences`, `/:advId/creatives`, `/:advId/campaigns`.
