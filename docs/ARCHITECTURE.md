# SampBuzz — Architecture & Build Plan (Phases 1–2)

Status (5 Dec 2026): **all 13 phases are coded.** README.md separates what passes automated tests from what still needs live verification: MongoDB, platform-approved developer apps and website staging. Phase 13 (live load, security and mobile testing on your VPS) can only finish after deployment.

## 1. What SampBuzz is

SampBuzz is the marketing operations platform of the SAMP ecosystem. A marketer uploads content once, SampBuzz adapts it to each platform, routes it through approval, publishes it through official APIs or a manual export, and measures what happened using platform analytics plus SampBuzz's own first-party link and website tracking.

## 2. Stack decisions

| Area | Choice | Reason |
|---|---|---|
| Frontend | React 18 + Vite + TypeScript, React Router (browser routing) | Your standard React + Vite stack. SampBuzz sits behind a login, so Next.js server rendering adds nothing for SEO here. The pages are `noindex`. |
| Backend | Node.js (24 in Docker), Express, modular folders (auth, connectors, publishing, repo, models) | Matches SampGuard conventions (Express + Mongoose), so one team can maintain both. NestJS was optional in the brief. |
| Database | MongoDB 7 (Mongoose 8) | As specified. All 20 collections are below. |
| Jobs | Redis 7 + BullMQ | Queue-based, delayed and retried publishing with duplicate prevention. |
| Auth | SampGuard OIDC: the SPA uses Authorization Code + PKCE (`oidc-client-ts`); the API verifies JWTs against the SampGuard JWKS (`jose`) | One login across SAMP apps. Users are keyed by OIDC `sub`, so no duplicate accounts are created. |
| Secrets | AES-256-GCM vault with a key id for rotation | Platform tokens are encrypted at rest. Passwords are never stored. |
| Deploy | Docker Compose: an `sampbuzz` nginx gateway on the external `publicweb` network; everything else on the internal `sampbuzz` network | Your standard: no published ports, no `container_name`, multi-stage builds with the target set from `.env`. |

There is no monorepo tooling: `backend/` and `frontend/` are independent npm projects.

## 3. Module map

```
frontend (SPA) ──► gateway (nginx) ──► api (Express) ──► MongoDB
                        │                  │
   go.frequentresearch.com/r/* ──────► redirect + click logging
   websites' sb.js ──────────────────► /api/v1/collect
                                           └──► Redis/BullMQ ──► worker ──► platform connectors
```

- **auth/** handles OIDC token verification and RBAC (workspace level, organization scope and permissions).
- **connectors/** holds the capability and cost register, the platform rules, the compatibility engine, the common connector interface, the WordPress connector and the manual-export connector.
- **publishing/** covers status aggregation, idempotency keys, backoff, time-zone conversion, the approval state machine and the BullMQ queue.
- **lib/** contains the vault, UTM building, bot filtering and privacy-safe visitor hashing.
- **repo/** has a MongoDB implementation for production and an in-memory implementation for tests. Both share one interface.

## 4. Hierarchy & permissions

| Workspace level | Can do |
|---|---|
| Console Administrator (`users.isConsoleAdmin`) | Application settings, workspaces, platform API credentials, approving paid APIs, security |
| Super Workspace | Organizations, website and social connections, team, approval policies |
| Organization Workspace | Organization-level settings and content |
| Marketing Manager | Content, campaigns, approvals, schedules, assignments |
| Marketing Executive | Only the organizations, accounts and permissions assigned to them |

Job titles (`users.jobTitle`) are stored separately from workspace levels (`organization_members.level`). Every query is scoped by `workspaceId`, and organization access is checked on every route. Both rules are covered by tests.

## 5. Collections (MongoDB)

`users`, `workspaces`, `organizations`, `organization_members`, `social_accounts`, `encrypted_credentials`, `websites`, `content_media` (deduplicated by sha256), `content_items`, `content_variants`, `publishing_jobs` (unique `idempotencyKey`), `publishing_results`, `campaigns`, `campaign_links` (unique `slug`), `tracking_events`, `analytics_snapshots` (one per account per day: incremental sync), `audit_logs`, `notifications`, `api_usage_logs`, `automation_workflows`.

Also added: `oauth_sessions` (TTL-expiring), `content_templates`, `automation_executions`, `report_runs`. These live inside other collections instead: brand settings on `organizations.branding`; approvals on `content_items.approvals`; conversions as `tracking_events` of type `conversion`; integration logs in `publishing_results` and `api_usage_logs`.

## 6. Integration cost & permission check (verified December 2026)

| Platform | API cost | Developer registration | Business verification / review | Publishing | Analytics | Limits |
|---|---|---|---|---|---|---|
| LinkedIn | Free | Yes | Community Management API access request, Development tier then Standard tier (screen recording, verified website and Page) | Text, image, multi-image, video, document carousel | Follower and page statistics, post analytics | Daily per-app and per-member limits |
| Facebook Pages | Free | Yes (Meta app) | App Review for `pages_manage_posts` and related permissions, plus Business Verification | Text, link, photo, video, multi-photo | Page and post insights | Usage-based throttling |
| Instagram | Free | Yes (Meta app) | App Review for content publishing; professional account required | Image, video/Reels, carousel | Media and account insights | Meta's docs say 50 in one place and 100 in another per 24 hours. SampBuzz reads `content_publishing_limit` before publishing |
| Threads | Free | Yes (Meta app) | App Review for `threads_content_publish` to post beyond testers | Text, image, video, carousel | Post insights | 250 posts per profile per 24 hours |
| YouTube | Free | Yes (Google Cloud) | OAuth consent verification; a compliance audit for more quota | Video, Shorts | YouTube Analytics API | 10,000 units/day by default; uploads are the most expensive call |
| Pinterest | Free | Yes | Trial access (Pins visible only to you); Standard access needs a demo video | Image and video Pins | Pin analytics | Trial: 1,000 requests/day |
| **X / Twitter** | **PAID**, pay-per-use credits | Yes | Prepaid credits | Posts and media | Post metrics | About $0.015 per post, $0.20 per post with a URL. **Restricted until a Console Administrator approves spend** |
| **WhatsApp Business** | **PAID** per delivered template message | Yes (Meta) | Business verification; approved templates; opted-in users only | Template and session messages | Delivery and read status | Rates vary by country and category. Service messages have also been charged since 1 Oct 2026. **Restricted** |
| WordPress sites | Free | — | Application password | Posts, pages | SampBuzz tracker | Host limits |
| Custom FR websites | Free (own infrastructure) | — | Endpoints must be added to each site's backend | Announcements, blogs, banners | SampBuzz tracker | Own |

When an integration is restricted, SampBuzz shows the reason, keeps every other integration working, and offers a manual export (caption, media and tracked link packaged for manual posting). It never switches silently to a paid third-party service.

## 7. Phase plan

| Phase | Scope | Collections | APIs | Needs approval | Known limitations | How it is tested |
|---|---|---|---|---|---|---|
| 1 ✅ | Architecture, cost check | — | — | — | — | Review of this document |
| 2 ✅ (documented) | Infrastructure and SampGuard OIDC | users, organization_members | `/me` | Register `sampbuzz-web` as a public PKCE client in SampGuard; JWKS URL | SampGuard must issue JWT access tokens with `aud=sampbuzz` | API tests with signed JWTs (done); live SampGuard test pending |
| 3 ✅ (foundation) | Models, core APIs, tracking, compatibility, queue | all listed in §5 | organizations, links, content, compatibility, collect, `/r` | — | MongoDB repository not yet run against a live DB (tests use the in-memory repository) | 17 automated tests (done) |
| 4 🔶 | Workspace and member admin UI, approval policies per organization | workspaces, organization_members, audit_logs | `/members`, `/workspaces` | — | — | RBAC matrix tests, UI |
| 5 🔶 | Integration Center: add, test, enable, logs, usage | social_accounts, encrypted_credentials, api_usage_logs | `/integrations/*` | Console Admin approval for paid APIs | — | Connection tests per provider |
| 6 🔶 | OAuth connectors: LinkedIn, Meta (Facebook/Instagram/Threads), YouTube, Pinterest | social_accounts | OAuth callback and account discovery | **All four platform reviews (§6)** | Pinterest is sandbox-only until Standard access | Sandbox and test accounts, then real pages |
| 7 🔶 | Media Library (upload, dedupe, validation, ffprobe and sharp processing) and Brand Kit | content_media, brand_settings, content_templates | `/media`, `/brand` | — | Large videos need disk space on the VPS | Upload fixtures |
| 8 🔶 | Publishing worker for each platform, calendar with drag-reschedule, retries | publishing_jobs, publishing_results | `/calendar`, `/content/:id/reschedule` | Phase 6 approvals | Platform quotas | Live test posts on test pages |
| 9 🔶 | Website connectors and the custom-site endpoint spec for FR, T2O, MHO, MFR | websites | `/websites/*` | Backend changes on each site | Sites without an API need those endpoints | WordPress staging plus FR site staging |
| 10 🔶 | Analytics sync (incremental daily snapshots), creative performance, growth comparison | analytics_snapshots | `/analytics/*` | Analytics scopes | Metrics differ by platform and are never summed across platforms | Snapshot fixtures plus live accounts |
| 11 🔶 | Campaigns, automation builder (trigger, condition, action, delay, approval) | campaigns, automation_workflows, automation_executions | `/campaigns`, `/automations` | — | — | Workflow engine tests |
| 12 🔶 | Reports (PDF, Excel, CSV, scheduled) and notification center | notifications | `/reports`, `/notifications` | — | — | Generated file checks |
| 13 ⏳ | Load, resource and security testing; mobile QA | — | — | — | — | Full checklist in the brief, §28 |

## 8. Resource budget (16 GB VPS)

The API and worker are each limited to 512 MB. Mongo's WiredTiger cache is capped at 1 GB and Redis at 256 MB. Worker concurrency is 4, with a limiter of 20 jobs/second. Analytics sync is incremental (one snapshot per account per day), and there is no real-time polling. Click logging is fire-and-forget, so redirects never wait on the database.

## 9. Privacy

The redirect and tracker store no raw IP addresses or user agents. Unique visitors are counted with an HMAC hash whose salt rotates daily, so the same visitor can't be linked across days. The tracker sets no cookies and skips collection when the browser sends DNT or GPC. Country is recorded only when the edge proxy supplies a header for it. Tracked links can only point to an organization's verified domains, which blocks open redirects.
