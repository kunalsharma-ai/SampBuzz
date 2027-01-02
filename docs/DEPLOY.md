# Deploying SampBuzz on your VPS

This is the full path from an empty server to a running SampBuzz. Follow it once; after that, updates are one command (`./scripts/deploy.sh`).

## 0. What you need

| Item | Why | Mandatory? |
|---|---|---|
| A Linux VPS (yours: 16 GB) with Docker Engine 24+ and Docker Compose v2 | Everything runs in containers | Mandatory |
| A reverse proxy that handles HTTPS (Nginx Proxy Manager, Traefik, Caddy…) on the `publicweb` Docker network | SSL certificates and forwarding to SampBuzz | Mandatory |
| DNS access for your domain | `buzz.sampledge.com` and `go.sampledge.com` | Mandatory |
| SampGuard running, with a client for SampBuzz | Single sign-on. SampBuzz has its own sign-up, sign-in and forgot password, so this is optional | Optional |
| Git access to `kunalsharma-ai/SampBuzz` from the VPS (deploy key or token) | To pull updates | Mandatory |
| About 3.5 GB RAM free for the core app, plus about 7.5 GB for the optional AI models | See "Memory" below | AI is optional |

**Memory limits (from `buzz/compose.yml` and `ai/compose.yml`):**

| Service | Limit |
|---|---|
| api | 1 GB (PDF and MP4 export run here) |
| worker | 512 MB |
| mongo | about 1.5 GB (1 GB cache) |
| redis | 256 MB |
| ai-rembg (optional) | 1.5 GB |
| ai-llm (optional) | 4 GB |
| ai-translate (optional) | 2 GB |

If other sites already use most of the 16 GB, leave AI off, or run it on another machine and put its addresses in **Connect apps → AI tools**.

## 1. Get the code

```bash
sudo mkdir -p /opt/sampbuzz && sudo chown $USER /opt/sampbuzz
git clone git@github.com:kunalsharma-ai/SampBuzz.git /opt/sampbuzz
cd /opt/sampbuzz
git checkout main          # after PR #1 is merged; until then: feat/ads-phase1
```

## 2. Fill in `.env`

```bash
cp .env.example .env && chmod 600 .env
openssl rand -base64 32    # → VAULT_KEY  (keep a copy offline: without it, saved keys can't be decrypted)
openssl rand -hex 32       # → TRACKING_SECRET
nano .env
./scripts/check-env.sh     # must say "✓ .env looks ready"
```

Social, Razorpay, WhatsApp, email and ad-account keys do **not** need to go in `.env`. Add them later inside the app (**Connect apps**), with no developer needed.

## 3. DNS and HTTPS

1. Add DNS A (or AAAA) records pointing to the VPS for:
   - `buzz.sampledge.com`
   - `go.sampledge.com` (short links)
2. In your reverse proxy, forward both hostnames to the container `sampbuzz` on port 80 (it is on the `publicweb` network), and issue Let's Encrypt certificates.
3. Force HTTPS and enable HTTP/2. SampBuzz publishes no ports of its own.

## 4. SampGuard (optional)

Skip this step if people will use SampBuzz's built-in accounts. You can add SampGuard later.


1. Register a public client `sampbuzz-web` with PKCE.
2. Set the redirect URI to `https://buzz.sampledge.com/auth/callback` and the post-logout URI to `https://buzz.sampledge.com`.
3. Access tokens must be JWTs with `aud=sampbuzz`.
4. Put the issuer, JWKS URL and client ID in `.env`.

## 5. First start

SampBuzz runs as two independent stacks: **buzz** (the app) and the optional **ai**. See README.md › "Deploying to the VPS — two independent stacks" for the layout, networks and data folders. **Already running the old single-file deployment? Follow "Migrating an existing deployment" in README.md instead of this step.**

```bash
docker network create ai-stack                 # once (publicweb already exists for your reverse proxy)
cp buzz/.env.example buzz/.env                 # BUZZ_DATA_DIR=/opt/sampbuzz/data/buzz
cp ai/.env.example ai/.env                     # AI_DATA_DIR=/opt/sampbuzz/data/ai   (only with AI)
./scripts/deploy-ai.sh --model                 # optional: AI models + the Ollama model
./scripts/deploy-buzz.sh --fresh               # brand-new server: creates data folders, builds, starts, health-checks
```

Create the first administrator:

```bash
docker compose --env-file .env --env-file buzz/.env -f buzz/compose.yml exec api node scripts/create-admin.js \
  --email kunal@frequentresearch.com --name "Kunal Sharma" --workspace "Frequent Research"
```

It prints a one-time link. Open it within 24 hours, choose your password, and sign in at `https://buzz.sampledge.com`. If you use SampGuard instead, add `--sub "<your SampGuard sub>"`; no link is printed then.

## 6. Connect everything (in the app, no developer)

0. **Sign-up & login.** Choose the 2-step verification rule (we recommend **Required for admins**). Optionally add Google and Microsoft sign-in keys in Connect apps and switch them on. Choose who can sign up, add your company email domains for auto-approval, and copy the sign-up links for your website and WhatsApp. Set up **Email** in Connect apps first, so confirmation, reset and invite emails go out. Without Email, people still sign up; you approve them and share reset or invite links yourself.

1. **Connect apps.** For each app, follow the steps, paste the keys and press **Test connection**:
   - Facebook & Instagram, LinkedIn, Google/YouTube
   - Email, WhatsApp, Razorpay
   - MADP, SampConnect
   - Ads accounts

   Every card lists the exact redirect/webhook URLs to copy into that platform. Paid apps stay off until you approve them.
2. **Connect apps → This workspace.** Check that it says *Panel network (Frequent Research)*.
3. **Organizations, Team, Websites.** Add your brands, your team, and the tracking code on each site.
4. **Advertisers & Billing → GST details.** Enter your legal name, GSTIN, address, SAC and GST rate as confirmed by your CA.
5. **Design Editor → AI** (optional). A super-workspace admin switches AI on after the models are running.

## 7. Backups

```bash
./scripts/backup.sh          # MongoDB + media → backups/<date>/ (keeps the last 14)
crontab -e                   # add:  30 2 * * * cd /opt/sampbuzz && ./scripts/backup.sh >> backups/backup.log 2>&1
./scripts/restore.sh backups/2027-01-05_0230     # asks you to type RESTORE first
```

Copy `backups/` to a second place every week, for example with your existing Backup Manager or rclone. A backup that lives only on the same server doesn't protect you if that server fails. Keep `VAULT_KEY` with the backups, stored separately and safely.

## 8. Updating

```bash
cd /opt/sampbuzz && ./scripts/deploy.sh     # backs up, pulls, rebuilds, health-checks
./scripts/deploy.sh v1.2.0                  # deploy a specific tag
```

If the new version fails its health check, `deploy.sh` rolls back to the previous commit on its own.

## 9. Rolling back by hand

```bash
./scripts/rollback.sh            # the previous commit
./scripts/rollback.sh v1.1.0     # a specific version
```

Rollback changes only the code. Schema changes are additive, so the data stays and works with the older version. To undo a data change, use `restore.sh`.

## 10. Checks after every deploy

- `https://buzz.sampledge.com/healthz` returns `{"ok":true}`.
- `./scripts/stack.sh buzz health` shows everything running, `/healthz` ok and (with AI) api/worker reaching all three AI services. `./scripts/stack.sh buzz logs worker` shows no repeating errors.
- Sign in, open the Dashboard, the Design Editor (export a PNG) and Connect apps (press Test on one app).
- Publish one test post to a test page and check that it appears.
- Create a short link and open it: it should redirect.

## Troubleshooting

| What you see | What to do |
|---|---|
| 502 from the proxy | `./scripts/stack.sh buzz ps`. Is the `sampbuzz` gateway on `publicweb`? Run `docker network inspect publicweb`. |
| Someone forgot their password | They use “Forgot password?” on the sign-in page. If Email is not set up: **Sign-up & login → All accounts → Reset password link**, then send it on WhatsApp. |
| Lost phone (2-step) | The person uses a recovery code. If those are gone too: **Sign-up & login → All accounts → Reset 2-step**. They set it up again at their next sign-in. |
| Google/Microsoft button missing | The keys must be saved in Connect apps, and the switch turned on in Sign-up & login. The redirect URI must match exactly what Connect apps shows. |
| “Too many wrong passwords” | The account unlocks by itself after 15 minutes, or press **Unlock** in Sign-up & login. |
| Sign-in loop / 401 | `OIDC_ISSUER`, `OIDC_JWKS_URI` and the SampGuard redirect URIs must match exactly (https, no trailing slash). |
| "No SampBuzz access yet" | Run `create-admin.js` for that user, or add them under Team. |
| Posts/jobs not running | `./scripts/stack.sh buzz logs worker`. Check `REDIS_URL`. |
| MP4 export fails | `./scripts/stack.sh buzz logs api`. It needs the memory limit of 1 GB or more. |
| AI panel says "not running" | `./scripts/stack.sh ai health`, then `./scripts/stack.sh buzz ai-check`. |
| Saved keys stopped working after a restore | `VAULT_KEY` differs from the one used when the keys were saved. Put the original key back. |
