# SampBuzz — by Sampledge

SampBuzz is a centralized marketing automation, social media, website and growth analytics platform for Frequent Research, Turn2Opinion, MyHealthOpinions, MyFrequentRewards, Samplej and the rest of the SAMP products.

- **Design preview:** `preview/preview.html` is a clickable, fully designed walk-through of every module, including Ads Manager, Client Portal, Audience Builder and the Design Editor. It uses sample data. Its source parts are in `preview/parts/`.
- **Architecture, cost check and phase plan:** `docs/ARCHITECTURE.md`
- **Website connector spec (for your own site backends):** `docs/WEBSITE-CONNECTOR.md`
- **Ads (ad server, client portal, audiences, partners):** `docs/ADS.md` — try it locally with `cd backend && npm run ads:demo`, then open http://localhost:4600/demo

## Build status (all 13 phases coded)

Legend:
- ✅ Tested: covered by automated tests that pass.
- 🔶 Built, not yet run live: the code is complete, but it needs a live MongoDB, real platform approvals or a live website before it can be verified.

| Module | Status |
|---|---|
| SampGuard OIDC sign-in, workspaces, RBAC, org isolation, audit log | ✅ Tested (signed JWTs, isolation tests) |
| Members, workspace levels vs job titles, per-org approval policies | 🔶 Built (Mongo routes) |
| Integration Center: accounts health, disconnect, manual mode, paid-API approval, API usage and cost log | 🔶 Built |
| OAuth connect for LinkedIn, Meta (Facebook + Instagram), Threads, YouTube, Pinterest, X with explicit account selection | ✅ URL/PKCE/exchange tested; 🔶 live consent needs approved apps |
| Publishing connectors: LinkedIn (image/video/document/multi-image), Facebook, Instagram (image/Reels/carousel, quota check), Threads, YouTube (resumable upload), Pinterest, X (spend-gated), WordPress, custom websites | ✅ Request formats tested against the official endpoints with recorded HTTP; 🔶 not yet posted to live accounts |
| Compatibility engine, Content Studio, approval flow, time-zone scheduling, idempotent queue | ✅ Tested (including real Redis) |
| Calendar with drag-reschedule and cancel; per-platform partial results; retries with backoff; token refresh | 🔶 Built |
| Media Library: streaming upload, SHA-256 dedupe, image size, ffprobe video, folders, archive. Brand Kit and templates | ✅ Template logic tested; 🔶 routes built |
| Websites: wizard, encrypted credentials, test connection, tracking key, Website Content API spec | ✅ Connectors tested; 🔶 routes built |
| Tracked links, bot filtering, privacy-safe uniques, website tracker | ✅ Tested |
| Analytics: daily incremental sync, follower growth, period comparison, website traffic | ✅ Maths tested; 🔶 sync needs live accounts |
| Creative performance: rule-based suggestions, A/B by objective, configurable thresholds | ✅ Tested |
| Campaigns: CRUD, per-platform tracked links, performance, cost per lead | 🔶 Built |
| Automation builder and engine: trigger, condition, action, delay, approval; enable/duplicate | ✅ Engine tested; 🔶 worker wiring built |
| Reports: PDF, Excel and CSV, scheduled reports | ✅ Renderers tested; 🔶 data queries built |
| Notifications with per-user preferences; daily token-expiry reminders and auto-flag of expired accounts | ✅ Alert rules tested; 🔶 routes built |
| Publish now (respects each organization's approval policy) | ✅ Tested |
| WhatsApp Business: number connection (encrypted), opted-in contact list with consent source, template broadcasts (spend-gated, opt-in only) | ✅ Connector tested; 🔶 routes built |
| Global search; employee activity and performance; organization edit/archive; Console Admin page | ✅ Performance rules tested; 🔶 routes built |
| Ads Phase 1: ad decision engine, site ad script (banner, native, video with skip rules, sticky, corner, popup, full-screen), signed events, wallets and billing, GST invoices, placements, audience engine (consent, counts only), client portal API (self-serve free/paid), partners and fraud checks | ✅ 15 ads tests + browser run of the demo; ✅ Phase 2 React screens (9 agency screens + client portal) built, type-checked and clicked through in a browser against the real API; ✅ Phase 3 Design Editor built and clicked through against the real API; ✅ Phase 4: Connect apps (admins enter all app keys themselves), Razorpay top-ups, email/WhatsApp ads to opted-in members; ✅ SampConnect: in-app ads, sponsored messages, client workspaces (API spec for the SampConnect team in `docs/SAMPCONNECT.md`); ✅ client social pages, paid social (Meta/LinkedIn/Google), GST invoice & proof PDFs, Flat-rate billing, MADP sync, design PDF/MP4 and Studio hand-off; ✅ optional self-hosted AI tools (rembg, Ollama, LibreTranslate — off by default, no paid API) and the deploy kit (`docs/DEPLOY.md`); 🔶 what remains is on your side: deploy, real-account tests, MADP/SampConnect endpoints — see `docs/ADS.md` |
| Frontend: all 20 screens wired to the API | ✅ Type-checked, built, rendered in a browser with mocked API (no errors) |

## Stack

React 18, Vite 6, TypeScript, React Router, oidc-client-ts · Node.js 24, Express 4, Mongoose 8, BullMQ 5, jose, zod, helmet, exceljs, pdfkit, image-size, ffprobe · MongoDB 7 · Redis 7 · nginx · Docker Compose.

## Prerequisites

Node.js 22 or later (the Docker images use 24), npm 10, MongoDB 7, Redis 7, and a SampGuard OIDC client registered for SampBuzz.

## Install & run locally

```bash
cp .env.example .env              # fill in the secrets (see "Environment variables")
cd backend  && npm install && npm run dev       # API on :4000 (needs MONGO_URI, REDIS_URL)
cd backend  && npm run worker                   # publishing worker
cd frontend && cp .env.example .env && npm install && npm run dev   # SPA on :5173, proxies /api
```

Tests: `cd backend && npm test`. Set `REDIS_URL=redis://127.0.0.1:6379` to include the BullMQ test.

**Live MongoDB end-to-end suite (run this once on staging or the VPS before go-live):**
```bash
cd backend && MONGO_URI_TEST=mongodb://localhost:27017/sampbuzz_e2e npm run test:live
```
It creates and drops its own database. It exercises organizations, members, approval policies, media upload and dedupe, the brand kit, content with publish now, the calendar, cancel, audit, search, websites, campaigns with links and performance, analytics, automations, all three report formats, notifications, WhatsApp contacts and number, and paid-API approval. This suite was written without a MongoDB available, so **its first run is the verification**. Send me any failures and I'll fix them.
Build: `cd frontend && npm run build` writes `dist/`. Preview the build with `npm run preview`.

## Environment variables

See `.env.example`. Generate secrets with `openssl rand -base64 32` (`VAULT_KEY`) and `openssl rand -hex 32` (`TRACKING_SECRET`). Values starting with `VITE_` are public build arguments; never put secrets in them.

## Deploying to the VPS

The full step-by-step guide is **[docs/DEPLOY.md](docs/DEPLOY.md)**. In short:

```bash
cp .env.example .env && chmod 600 .env && nano .env   # then: ./scripts/check-env.sh
./scripts/deploy.sh                                   # check → back up → build → start → health check (auto-rollback)
docker compose exec api node scripts/create-admin.js --email you@frequentresearch.com --name "Kunal Sharma"   # prints a link to choose your password
```

| Script | What it does |
|---|---|
| `scripts/check-env.sh` | Validates `.env` (required values, secret lengths, no placeholders, no secrets in `VITE_*`) |
| `scripts/deploy.sh [ref]` | Backup → pull → build → start → `/healthz`; rolls back by itself if unhealthy. `AI=1` also starts the AI models |
| `scripts/backup.sh` / `restore.sh` | MongoDB + media backups (keeps 14) and a confirmed restore |
| `scripts/rollback.sh [ref]` | Code-only rollback to a previous version |
| `backend/scripts/create-admin.js` | First Console Administrator + workspace, with no mongo shell needed. Prints a one-time link to choose the password (or use `--sub` for SampGuard) |

Only the `sampbuzz` gateway joins `publicweb`. Your reverse proxy terminates HTTPS and forwards `buzz.sampledge.com` and `go.sampledge.com` to it. Social, payment, messaging and ad keys are added in the app under **Connect apps**, not in `.env`.

## Sign-up, sign-in and forgot password (built in)

SampBuzz has its own accounts, so no developer is needed to add people. Admins run everything from the **Sign-up & login** page.

**Who can sign up.** Admins pick one of three rules:
- an admin approves every sign-up
- advertisers join instantly after confirming their email
- invite only

**Auto-approval.** Staff with your company email domains can join automatically as Executive or Manager.

**What people do themselves:**
- confirm their email
- reset a forgotten password with a link that works once for 30 minutes
- change their password from the avatar menu

**What admins can do:**
- approve or reject sign-ups, giving team access or advertiser access
- send invite links (7 days, one use)
- create password-reset links to share on WhatsApp when Email isn't set up
- unlock an account (it locks for 15 minutes after 5 wrong passwords)
- switch an account off, which ends all its sessions at once

**Security:**
- Passwords are hashed with scrypt.
- Sessions are signed tokens; a password reset or switching an account off signs out every device.
- Only hashes of one-time links are stored.
- Answers never reveal whether an email has an account.
- Attempts are rate-limited.

**2-step verification.** Each person can turn it on under **My security** (click the avatar; in the client portal, **Security**):
- an authenticator app: Google Authenticator, Microsoft Authenticator or Authy (TOTP, scan a QR code)
- or a 6-digit code by email
- plus 10 one-time recovery codes

Admins choose whether it is optional, required for admins, or required for everyone; a required rule takes effect at the person's next sign-in. If someone loses their phone, an admin can reset their 2-step verification. It costs nothing: no SMS, no outside service.

**Sign in with Google and Microsoft.** Add the keys in **Connect apps → Sign in with Google / Microsoft**, then switch them on in Sign-up & login.
- How it works: OpenID Connect with PKCE. The `id_token` signature, issuer, audience and nonce are all checked.
- 2-step verification still applies to these sign-ins.
- People can connect or disconnect Google and Microsoft under My security.
- A Microsoft work account from another company cannot take over an existing email address.

SampGuard single sign-on still works alongside this when configured. Code: `backend/src/auth/local.js`, `frontend/src/pages/Auth.tsx`, `frontend/src/pages/Access.tsx`. Tests: `backend/test/auth.test.js`.

## Feature guide and (i) help

Every screen title, every Design Editor tool, every client-portal tab and the key billing, message and paid-social panels have an **(i)** button. It opens a popover that explains what the feature is, why to use it, how to use it step by step, and where it's used. **Feature guide** in the sidebar (`/guide`) lists all features with search. The content lives in one file, `frontend/src/help.ts`, so update it when a feature changes.

## Optional AI tools (self-hosted)

The Design Editor works fully without AI. Three optional open-source models can run on your own server (`docker compose --profile ai up -d`):

- rembg: background removal
- Ollama with `qwen2.5:3b`: headline ideas
- LibreTranslate: translation

No paid AI API is ever called. The models stay unused until a super-workspace admin switches AI on in **Design Editor → AI**. Their status is shown in **Connect apps → AI tools**.

## Website tracking

Add this to each site with its own key, taken from Websites → Tracking code:

```html
<script defer src="https://buzz.sampledge.com/sb.js" data-key="SITE_TRACKING_KEY"></script>
```

Forms: add `data-sb-form="Contact Form Submitted"`. Custom conversions: `window.sampbuzz('Panel Registration Completed')`.

## Redirects, sitemap, robots

SampBuzz is a private app. `frontend/public/robots.txt` disallows all crawling and the SPA sends `noindex`, so there is no sitemap. No production URLs on your public websites change.

## Analytics

SampBuzz uses its own first-party tracking. Existing Google Analytics or other tags on your websites are untouched.

## Troubleshooting

- **401 on every request:** check that `OIDC_ISSUER`, `OIDC_AUDIENCE` and `OIDC_JWKS_URI` match SampGuard, and that the token's `aud` is `sampbuzz`.
- **"No SampBuzz access yet":** the user signed in but has no `organization_members` row. A Super Workspace admin must add them.
- **Link creation returns 422:** the destination host isn't in the organization's `verifiedDomains`.
- **Jobs not running:** check that the `worker` container is up and `REDIS_URL` is correct.

## Rollback

Run `./scripts/rollback.sh [tag|sha]` to roll back the code. Schema changes are additive, so no migration is needed. Use `./scripts/restore.sh backups/<date>` to restore data. See docs/DEPLOY.md.
