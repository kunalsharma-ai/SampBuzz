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

React 18, Vite 6, TypeScript, React Router, oidc-client-ts · Node.js 24, Express 4, Mongoose 8, BullMQ 5, jose, zod, helmet, exceljs, pdfkit, image-size, ffprobe · MongoDB 7 · Redis 7 · nginx · Docker Compose (two stacks: `buzz` and the optional `ai`).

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

## Deploying to the VPS — two independent stacks

SampBuzz runs as **two Docker Compose projects** that are deployed, updated and stopped independently:

| Stack | File | Compose project | Services |
|---|---|---|---|
| **buzz** (the app) | `buzz/compose.yml` | `buzz` | `sampbuzz` (nginx gateway), `api`, `worker`, `web`, `mongo`, `redis` |
| **ai** (optional) | `ai/compose.yml` | `ai` | `ai-rembg` (background removal), `ai-llm` (Ollama), `ai-translate` (LibreTranslate) |

The step-by-step first-time guide (DNS, SampGuard, Connect apps) is **[docs/DEPLOY.md](docs/DEPLOY.md)**. This section covers the stacks themselves.

### Directory structure

```
.env / .env.example            application settings (api, worker, frontend build args) — used by the buzz stack
buzz/compose.yml               buzz stack
buzz/.env(.example)            BUZZ_DATA_DIR, BUILD_TARGET
ai/compose.yml                 ai stack
ai/.env(.example)              AI_DATA_DIR, AI_LLM_MODEL
gateway/                       nginx config mounted into the gateway (read-only)
scripts/deploy-buzz.sh         check → validate → data dirs → build → start → health check
scripts/deploy-ai.sh           check → validate → data dirs → pull → start
scripts/stack.sh               ps / logs / stop / start / restart / up / down / pull / health / model
scripts/migrate-volumes.sh     copies the old Docker volumes into the host data dirs (inspect first, then --apply)
scripts/deploy.sh              one-command update of both (backup, git pull, AI=1 → ai, buzz, auto-rollback)
scripts/backup.sh restore.sh rollback.sh check-env.sh lib.sh
legacy/docker-compose.yml      the old single-file deployment — reference only, do not start

/opt/sampbuzz/data/buzz/       (BUZZ_DATA_DIR)  mongo/ mongo-config/ redis/ media/
/opt/sampbuzz/data/ai/         (AI_DATA_DIR)    rembg/ ollama/ translate/
```

### Network topology

```
 Internet ─► reverse proxy (TLS) ─► publicweb ─► sampbuzz (nginx gateway)
                                                    │
                                         buzz_sampbuzz (private)
                                  ┌──────────┬──────┴───┬─────────┬────────┐
                                 web        api      worker     mongo    redis
                                             │          │
                                          ai-stack (external) ─┬─ ai-rembg:7000
                                                               ├─ ai-llm:11434
                                                               └─ ai-translate:5000
```

- **No container publishes a port.** Only the gateway joins `publicweb`; only `api` and `worker` join `ai-stack`.
- `publicweb` and `ai-stack` are **external** networks: created once by the server admin, never by these projects.
- The AI services are reachable only by containers on `ai-stack`, by service name. `mongo`, `redis`, `web` and the gateway cannot reach them, and the AI containers cannot reach the database.
- `ai-stack` must allow outbound internet while models are downloaded (first start, `ollama pull`, LibreTranslate language packs). After that you may recreate it with `--internal` if you want no egress at all.

Internal AI endpoints (checked against the upstream images: rembg 2.0.59 server, Ollama 0.5.4, LibreTranslate 1.6.2):

| Variable (in `.env`, optional) | Default | API used by SampBuzz |
|---|---|---|
| `AI_REMBG_URL` (or `REMBG_URL`) | `http://ai-rembg:7000` | `POST /api/remove` (multipart `file`), `GET /api` = status |
| `AI_LLM_URL` (or `OLLAMA_URL`) | `http://ai-llm:11434` | `GET /api/tags`, `POST /api/generate` |
| `AI_TRANSLATE_URL` (or `TRANSLATE_URL`) | `http://ai-translate:5000` | `GET /languages`, `POST /translate` |

These can also be set in the app under **Connect apps → AI tools**. They are never exposed outside Docker.

### Environment variables

| File | Variable | Example | Meaning |
|---|---|---|---|
| `buzz/.env` | `BUZZ_DATA_DIR` | `/opt/sampbuzz/data/buzz` | host folder for MongoDB, Redis and media (required, absolute) |
| `buzz/.env` | `BUILD_TARGET` | `production` | Dockerfile stage (`production` or `development`) |
| `ai/.env` | `AI_DATA_DIR` | `/opt/sampbuzz/data/ai` | host folder for model files (required, absolute) |
| `ai/.env` | `AI_LLM_MODEL` | `qwen2.5:3b` | model pulled by `./scripts/stack.sh ai model` (keep equal to `AI_LLM_MODEL` in `.env`) |
| `.env` | all application settings | see `.env.example` | unchanged; also supplies the `VITE_*` frontend build arguments |
| shell | `BUZZ_COMPOSE_OVERRIDE`, `AI_COMPOSE_OVERRIDE` | `/opt/sampbuzz/override.yml` | optional extra compose file for server-specific tweaks |

### Persistent data (host bind mounts — no Docker volumes)

| Service | Host directory | In the container | Owner (uid:gid) |
|---|---|---|---|
| mongo | `$BUZZ_DATA_DIR/mongo` | `/data/db` | 999:999 (mongodb) |
| mongo | `$BUZZ_DATA_DIR/mongo-config` | `/data/configdb` | 999:999 — bound so the image's `VOLUME` creates no anonymous volume |
| redis | `$BUZZ_DATA_DIR/redis` | `/data` | 999:1000 (redis) |
| api, worker | `$BUZZ_DATA_DIR/media` | `/data` | 1000:1000 (node) |
| ai-rembg | `$AI_DATA_DIR/rembg` | `/root/.u2net` | 0:0 |
| ai-llm | `$AI_DATA_DIR/ollama` | `/root/.ollama` | 0:0 |
| ai-translate | `$AI_DATA_DIR/translate` | `/home/libretranslate/.local` | 1032:1032 (libretranslate) |

The deploy scripts create missing folders with these owners. They read the uid from the image when it is available, and otherwise use the values above. They never re-own or empty an existing folder: they warn instead, and `FIX_PERMS=1` re-owns deliberately. Compose is told not to create missing host folders (`create_host_path: false`), so a typo fails loudly instead of starting on an empty root-owned folder. A named volume used to be pre-filled from the image; a bind mount is not. So `deploy-ai.sh` copies rembg's bundled models from the image into an empty `rembg/` folder, and does the same for LibreTranslate.

### Initial deployment (new server)

```bash
# once, as the server admin
docker network create publicweb           # if your reverse proxy does not already use it
docker network create ai-stack

# configuration
cp .env.example .env && chmod 600 .env && nano .env
cp buzz/.env.example buzz/.env            # BUZZ_DATA_DIR
cp ai/.env.example ai/.env                # AI_DATA_DIR (only if you use AI)

./scripts/deploy-ai.sh --model            # optional: AI models (about 7.5 GB RAM, several GB of disk)
./scripts/deploy-buzz.sh --fresh          # --fresh only on a brand-new server (no old Docker volumes)
docker compose --env-file .env --env-file buzz/.env -f buzz/compose.yml exec api node scripts/create-admin.js --email you@example.com --name "Your Name"
```

### Migrating an existing deployment (old `docker-compose.yml`, project `sampbuzz`)

The old deployment keeps MongoDB, Redis, media and AI models in Docker named volumes (`sampbuzz_mongo-data`, `sampbuzz_redis-data`, `sampbuzz_media-data`, `sampbuzz_ai-rembg`, `sampbuzz_ai-ollama`, `sampbuzz_ai-translate`). **Assume they hold production data.** The procedure copies them. It never moves, deletes or prunes anything, so you can go back at any point.

1. **Update the code** (this does not touch the running containers): `git pull`. Then create `buzz/.env` and `ai/.env` from the examples, and create the `ai-stack` network.
2. **Take a backup while the old stack is still running.** The new `backup.sh` talks to the new stack, so use the old project directly:
   ```bash
   mkdir -p backups/pre-split
   docker exec sampbuzz-mongo-1 mongodump --archive --gzip > backups/pre-split/mongo.archive.gz
   docker exec sampbuzz-api-1 tar -C /data -czf - . > backups/pre-split/media.tgz
   ```
3. **Inspect.** This only reads; downtime has not started yet:
   ```bash
   ./scripts/migrate-volumes.sh
   ```
   It lists the old containers and every volume actually mounted, named or anonymous, with its mountpoint, file count and size, and where each one will be copied. If the old project had another name: `OLD_PROJECT=<name> ./scripts/migrate-volumes.sh`.
4. **Copy.** Downtime starts here.
   ```bash
   ./scripts/migrate-volumes.sh --apply
   ```
   What it does:
   - Stops the old containers with `docker stop` (not `rm`): first the app, then MongoDB and Redis with a long grace period, so both flush to disk cleanly.
   - Copies each volume with `cp -a`, keeping owners, modes and timestamps. The copy runs in a short-lived container from the old service's own image, with the old volume mounted read-only.
   - Checks that the file count matches.
   - Refuses to copy into any target folder that is not empty.
5. **Start the new stacks:** `./scripts/deploy-ai.sh` (if you used AI), then `./scripts/deploy-buzz.sh`.
   - `deploy-buzz.sh` refuses to start while any old `sampbuzz` container is running (its gateway would share the `sampbuzz` name on `publicweb`).
   - It also refuses if `$BUZZ_DATA_DIR/mongo` is empty while the old volume still exists.
6. **Check:** sign in, open the Dashboard and a media file, and run `./scripts/stack.sh buzz health`.
7. **Go back if needed:**
   ```bash
   ./scripts/stack.sh buzz down; ./scripts/stack.sh ai down
   docker start $(docker ps -aq --filter label=com.docker.compose.project=sampbuzz)
   ```
   The old volumes were never changed.
8. **Later**, once you are sure: the old stopped containers and volumes can be removed by hand. No script does this.

### Independent operation

| Task | buzz | ai |
|---|---|---|
| Deploy / update | `./scripts/deploy-buzz.sh` | `./scripts/deploy-ai.sh` |
| Status | `./scripts/stack.sh buzz ps` | `./scripts/stack.sh ai ps` |
| Health | `./scripts/stack.sh buzz health` — `/healthz` plus api/worker → AI checks | `./scripts/stack.sh ai health` |
| Logs | `./scripts/stack.sh buzz logs [api]` | `./scripts/stack.sh ai logs [ai-llm]` |
| Stop / start | `./scripts/stack.sh buzz stop` · `start` | `./scripts/stack.sh ai stop` · `start` |
| Restart | `./scripts/stack.sh buzz restart [svc]` | `./scripts/stack.sh ai restart [svc]` |
| Pull new images | `./scripts/stack.sh buzz pull` (nginx, mongo, redis + rebuild), then `up` | `./scripts/stack.sh ai pull`, then `up` |
| Remove containers (data stays) | `./scripts/stack.sh buzz down` | `./scripts/stack.sh ai down` |
| Update the Ollama model | — | `./scripts/stack.sh ai model [qwen2.5:7b]` |
| Check that api/worker reach AI | `./scripts/stack.sh buzz ai-check` | — |

Plain Compose works too:
- buzz: `docker compose --env-file .env --env-file buzz/.env -f buzz/compose.yml <cmd>`
- ai: `docker compose --env-file ai/.env -f ai/compose.yml <cmd>`

Stopping the ai stack does not affect buzz: the Design Editor's AI panel then reports "not running". Stopping buzz does not affect ai.

### Backups

- **Database and media:** `./scripts/backup.sh` writes `backups/<date>/` with MongoDB (`mongodump`) and media, and keeps the last 14. Add it to cron, for example `30 2 * * *`. Restore with `./scripts/restore.sh backups/<date>`.
- **Host folders (alternative):** back up `$BUZZ_DATA_DIR` with your existing server backup. For a consistent MongoDB copy, either stop `mongo` first or rely on `backup.sh`.
- **AI models:** not backed up; they can be downloaded again.
- **Off-server copy:** keep one, and store `VAULT_KEY` separately.

### Troubleshooting

| Symptom | Fix |
|---|---|
| `External Docker network 'ai-stack' does not exist` | `docker network create ai-stack` (the same for `publicweb`) |
| `bind source path does not exist` | The data folder is missing or `BUZZ_DATA_DIR`/`AI_DATA_DIR` has a typo. Re-run the deploy script, which creates it. |
| MongoDB or Redis exits with "permission denied" | Check the owner table above, then `FIX_PERMS=1 ./scripts/deploy-buzz.sh` |
| AI panel "not running" | `./scripts/stack.sh ai health`, then `./scripts/stack.sh buzz ai-check`. LibreTranslate's first start downloads language packs and can take minutes. |
| `ai-check` shows `ENOTFOUND` | The ai stack is stopped, or `api`/`worker` are not on `ai-stack`: `docker network inspect ai-stack` |
| Reverse proxy 502 | `./scripts/stack.sh buzz ps`. Is `buzz-sampbuzz-1` on `publicweb`? Is an old `sampbuzz-sampbuzz-1` still running? |
| `Compose project 'ai' already exists … from another file` | Another application on this server uses that project name. Rename one of them; the scripts refuse to touch it. |

### Other scripts

| Script | What it does |
|---|---|
| `scripts/check-env.sh` | Validates `.env` and `buzz/.env` (required values, secret lengths, no placeholders, no secrets in `VITE_*`) |
| `scripts/deploy.sh [ref]` | Backup → pull code → (`AI=1`: ai stack) → buzz stack → `/healthz`; rolls back by itself if unhealthy |
| `scripts/backup.sh` / `restore.sh` | MongoDB + media backups (keeps 14) and a confirmed restore |
| `scripts/rollback.sh [ref]` | Code-only rollback of the buzz stack to a previous version |
| `backend/scripts/create-admin.js` | First Console Administrator + workspace, with no mongo shell needed. Prints a one-time link to choose the password (or use `--sub` for SampGuard) |

Your reverse proxy terminates HTTPS and forwards `buzz.sampledge.com` and `go.sampledge.com` to the `sampbuzz` gateway on `publicweb`. Social, payment, messaging and ad keys are added in the app under **Connect apps**, not in `.env`.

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

The Design Editor works fully without AI. Three optional open-source models run on your own server in the separate **ai stack** (`./scripts/deploy-ai.sh`, see above):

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
- **Jobs not running:** check that the `worker` container is up (`./scripts/stack.sh buzz ps`) and `REDIS_URL` is correct.
- **Deployment / containers / data folders:** see the troubleshooting table under "Deploying to the VPS".

## Rollback

Run `./scripts/rollback.sh [tag|sha]` to roll back the code. Schema changes are additive, so no migration is needed. Use `./scripts/restore.sh backups/<date>` to restore data. See docs/DEPLOY.md.
