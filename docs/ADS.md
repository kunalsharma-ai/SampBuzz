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
| **Phase 2 — React screens:** Ads Overview, Ad Campaigns (pricing, budget, pacing, priority, websites, positions, devices, day/hour grid, member audience, channels, creatives, approval flow), Placement Designer (page layout, desktop/mobile, max ads per page, per-position formats, devices, skip rule, delay, frequency, label, house fallback, embed code), Ad Creatives (upload, review with reasons), Advertisers & Billing (wallet credits, history, portal invites, trusted clients, GST invoices), Audience Builder, Partners & Affiliates, Self-serve Control, Ad Reports, and the Client Portal (overview, 5-step self-serve ad creation free/paid, audience check, proof, reports, wallet & invoices) | ✅ | `frontend/src/pages/Ads.tsx`, `Portal.tsx`, `ads/shared.tsx` |
| **Phase 3 — Design Editor** (`/design`): 17 original layouts × 12 colour styles × 7 font pairs, 58 sizes (social, ads, video, logos, email, print), drag/resize with centre snapping, layers, text/shape/photo/icon properties, undo/redo and shortcuts, brand kits, resize-for-all with PNG downloads, bulk designs from CSV, live data blocks, animation and WebM video, client-editable parts and client view, comments, approval and the last 10 versions, autosave, PNG/JPG/SVG export, use as ad creative, AI tools off unless a super-workspace admin switches them on, AI-free background removal and headline formulas | ✅ | `frontend/src/pages/Designer.tsx`, `frontend/src/design/engine.ts`, `backend/src/routes/designs.js` |
| Audience catalog generated from the real Turn2Opinion, MyFrequentRewards and MyHealthOpinions question banks, with short labels | ✅ | `backend/scripts/build-audience-catalog.js`, `src/ads/catalog/` |

Verified: 15 automated ads tests (engine, billing, audience, security, and the full HTTP flow), plus a
browser run of the demo page (banner, native, sticky, popup video with "Skip in 5 → Skip ad", CPM and
CPC charges, skip/close/quartile events, mobile layout, Esc ignored while an ad is not yet skippable).

### Not built yet (next phases)

| Phase | What |
|---|---|
| 4 | Delivery to channels beyond websites: email and WhatsApp to opted-in members; client social pages (organic posts) and paid social campaigns through Meta, LinkedIn and Google Ads APIs — restricted until platform app review and admin approval |
| 4 | Online wallet top-ups (Razorpay account needed), invoice PDFs, Flat-rate daily billing in the worker, screenshot-style proof images, server-side PDF/MP4 renders for designs, direct hand-off from designs to the publisher, installing the self-hosted AI models after approval |

## Audience attributes (from the panels' question banks)

The catalog is generated from the "attributes and options" workbooks:

```bash
cd backend
node scripts/build-audience-catalog.js --t2o Turn2Opinion_attributes_and_options.xlsx \
  --mfr MyFrequentRewards_attributes_and_options.xlsx --mho MyHealthOpinions_attributes_and_options.xlsx
```

Current build: **12 common filters** (used across panels: age, gender, country, state, city,
PIN code, marital status, area type, personal and household income, children, employment) and
**1134 panel filters** — Turn2Opinion 637, MyFrequentRewards 1, MHO healthcare
professionals 40, MHO patients 218, MHO caregivers 238; 269 of them are sensitive.
Each filter shows a **short label** (for example "Streaming services", "Years practicing"); the full
question is shown as a tooltip and under the rule. Long lists (states, job titles, income bands, degrees)
are searched instead of listed. Every question left out is listed with its reason in
`src/ads/catalog/excluded.json`:

| Left out | Questions | Why |
|---|---|---|
| Teen panels | 551 | Targeted advertising to children is not allowed (DPDP Act) |
| Personal and free-text data | 79 | Names, e-mail, phone, address, documents — never used; date of birth becomes an age range |
| Ethnicity, religion, disability | 19 | Protected characteristics — never used for ad targeting |
| Research participation, consent, product-testing willingness, rewards | 258 | Keeps research separate from marketing (ESOMAR) |
| No options in the export | 25 | Nothing to filter on |
| Other number answers | 1 | Not a profile filter |

Notes:
- **Common filters use MADP's suggested mapping.** They show "Approve in MADP" until the mapping is
  approved there; member profiles must be synced with the same attribute ids (`c.gender`, `t2o.<key>`, …).
- **MyFrequentRewards adults are incomplete** in the export (33 questions). Download the full bank from
  MADP (Question bank → MFR → Import and export → Download bank) and re-run the script.
- **SampConnect** has no export yet; it uses 5 provisional B2B filters until its bank is added.
- Sensitive filters (health, tobacco/alcohol, patient and caregiver health answers) and the patient and
  caregiver panels themselves are agency-only, need explicit health consent and a 500-member minimum.

## Testing the screens locally

```bash
cd backend && node scripts/dev-stack.js      # real API, in-memory sample data, local sign-in key
cd frontend && VITE_OIDC_AUTHORITY=http://localhost:4000/dev VITE_OIDC_CLIENT_ID=dev npm run dev
```
`dev-stack` writes sign-in tokens for a manager and a client to `backend/.dev-tokens.json` (git-ignored)
and refuses to run when `NODE_ENV=production`.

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
