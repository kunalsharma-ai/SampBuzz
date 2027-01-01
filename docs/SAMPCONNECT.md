# SampConnect ⇄ SampBuzz integration

For the SampConnect development team. SampBuzz sells and serves ads; SampConnect shows them and
delivers sponsored messages. Everything is server-to-server over HTTPS with bearer keys.
**No key ever goes into the phone or web app bundle.**

## How it fits together

| Who | What |
|---|---|
| Panel members (T2O, MFR, MHO) | Get a SampConnect account automatically. Their profile and consent come to SampBuzz from **MADP** (not from SampConnect). |
| Members of a client company's SampConnect workspace | SampConnect syncs them to SampBuzz (section 3). They land in that company's SampBuzz workspace (`own`) and are also part of the **SampConnect network** (`scnet`, basic profile only) unless they opt out. |
| Frequent Research (network workspace) | Sells ad space in the SampConnect app and sponsored messages to the network. |
| A company that bought a SampConnect workspace | Gets its own SampBuzz workspace and can only reach its own members. |

## Keys

| Key | Where it is created | Who sends it | Used for |
|---|---|---|---|
| **App key** + app id (`k`) | SampBuzz → Ads Manager → Placement Designer → **+ Add app** (shown once) | SampConnect server → SampBuzz | In-app ads and ad events (sections 1–2) |
| **Inbound key** | SampBuzz → Connect apps → SampConnect → *Key for SampConnect → SampBuzz* → Generate | SampConnect server → SampBuzz | Member sync and the delivery webhook (sections 3, 5) |
| **SampConnect API key** | Created by SampConnect, pasted into SampBuzz → Connect apps → SampConnect | SampBuzz → SampConnect | Ping and sponsored messages (section 4) |

Base URL of SampBuzz below: `https://buzz.frequentresearch.com` (use your deployed host).

---

## 1. In-app ads — `POST /api/v1/ads/app/serve`

Call from the **SampConnect server** when a screen with ad positions opens.

```http
POST /api/v1/ads/app/serve
Authorization: Bearer <app key>
Content-Type: application/json

{ "k": "app_xxxxxxxxxxxxxxxxxxxx", "screen": "feed", "zones": ["app_feed", "app_story"],
  "device": "mobile", "memberRef": "mem-12345" }
```

- `screen` — any name; must match a screen set up in the Placement Designer (`/feed`, `/chats`, `*` = all screens).
- `zones` — positions on this screen: `app_feed` (card between posts), `app_chat` (banner at the top of the chat list), `app_story` (full-screen between stories), `app_open` (full-screen when the app opens).
- `memberRef` — the member's id (for panel members: the same opaque id MADP uses). Needed for audience targeting and frequency caps. For signed-out users send `deviceId` instead.

Response:

```json
{ "max": 2, "ads": [ { "zone": "app_feed", "overlay": false, "token": "…", "type": "native",
  "src": "https://…/m/…png", "width": 1080, "height": 1080, "duration": null,
  "headline": "Save 20%", "body": "…", "cta": "Shop now", "advertiser": "Nova",
  "click": "https://…/api/v1/ads/c?t=…", "skip": { "mode": "after", "sec": 5 },
  "delay": 0, "hold": 8, "label": true } ] }
```

Rendering rules:
- If `label` is true, show **"Sponsored · <advertiser>"** on the ad.
- `skip.mode`: `any` = close at once · `after` = show a countdown, close button after `sec` · `full` = video plays to the end, then closes · `none` = closes by itself after `hold` seconds (images) or at the end (video).
- `app_open`: wait `delay` seconds after launch. Show at most one full-screen ad at a time.
- Open `click` in the in-app browser when the ad is tapped. It counts the click and redirects.
- Pass the `token` to the phone, but never the app key.

## 2. Ad events — `POST /api/v1/ads/app/e`

```http
POST /api/v1/ads/app/e
Authorization: Bearer <app key>

{ "k": "app_xxxxxxxxxxxxxxxxxxxx", "t": "<token from the ad>", "e": "imp" }
```

Events: `imp` (at least 50% of the ad visible for 1 second — this is what advertisers pay for), `view`,
`q25` `q50` `q75` `complete` (video), `skip`, `close`, `click` (only if you did not open the `click` URL).
Each event counts once per served ad, so retries are safe.

## 3. Member sync — `POST /api/v1/sc/members`

Send members of **client company workspaces** when they join, change their profile or consent, or leave.
Also send a full nightly sync. Up to 5,000 members per call. Panel members do not need this: they come from MADP.

```http
POST /api/v1/sc/members
Authorization: Bearer <inbound key>

{ "scWorkspaceId": "scw-acme",
  "members": [
    { "memberRef": "acme-001",
      "attrs": { "c.gender": "Female", "c.age": 31, "c.country": "IN", "c.state": "IN-DL", "c.city": "Delhi", "c.pin": "110001" },
      "consent": { "offers": true, "sc": true } },
    { "memberRef": "acme-002", "attrs": {}, "consent": { "offers": true, "sc": true, "network": false } },
    { "memberRef": "acme-003", "deleted": true, "consent": { "offers": false } }
  ] }
```

- `consent.offers` — the member accepts offers or ads. If false, they are never counted or targeted.
- `consent.sc` — the member accepts sponsored messages inside SampConnect.
- `consent.network` — leave it out, or send true, for the default, which is that the member is part of the SampConnect network. Send `false` if the member opted out of network offers.
- `deleted: true` — removes the member everywhere.
- Attribute ids are from `GET /api/v1/ads/audiences/catalog`. For client members only the common ids above are used.
- Response: `{ "own": 2, "network": 1, "removed": 1, "linked": true }`. `linked: false` means no SampBuzz workspace is linked to this `scWorkspaceId` yet (see section 6).

## 4. What SampConnect must build

### `GET /sampbuzz/ping`
Check `Authorization: Bearer <SampConnect API key>` and reply `200 {"ok": true, "name": "SampConnect"}`.
SampBuzz's "Test connection" button calls this.

### `POST /sampbuzz/messages`
SampBuzz calls this once per member for a sponsored message:

```json
{ "messageRef": "66f…", "memberRef": "acme-001", "source": "own", "campaignId": "66e…",
  "sponsor": true, "title": "Town hall Friday", "text": "Join us at 4 PM",
  "image": "https://…/m/t.png", "cta": "Open", "link": "https://acme.test/townhall?utm_source=sampbuzz&utm_medium=sampconnect&utm_campaign=66e…" }
```

- Reply `200 {"id": "<your message id>"}`. SampBuzz uses this id for delivery updates. On any non-2xx reply the send is marked failed and the advertiser is refunded.
- Show the message as a card marked **"Sponsored"**, in a separate "Offers" thread, not inside personal chats. Add "Stop these messages" on the card.
- If the member has turned sponsored messages off, reply `200` with an id and later report `failed` (section 5). Or simply report them in `optOuts`.
- Rate limit: SampBuzz sends at most 200 messages per campaign every 5 minutes.

## 5. Delivery updates and opt-outs — `POST /api/v1/webhooks/sampconnect`

```http
POST /api/v1/webhooks/sampconnect
Authorization: Bearer <inbound key>

{ "statuses": [ { "id": "<your message id>", "status": "delivered" }, { "id": "…", "status": "read" },
                { "id": "…", "status": "failed", "error": "account deleted" } ],
  "optOuts": ["acme-001"] }
```

`status` is one of `sent`, `delivered`, `read` or `failed`. A failed message is refunded to the advertiser.
`optOuts` turns off sponsored messages for those members.

## 6. Selling a workspace to a company

1. Create the company's SampConnect workspace (in SampConnect) and note its id.
2. In SampBuzz Console Admin, create a workspace for the company and add its users.
3. In that workspace go to **Connect apps (setup) → This workspace**, choose **SampConnect client company**, and enter the SampConnect workspace id and company name.
4. SampConnect starts sending that workspace's members through section 3. The company can then build audiences from its own members only, and send SampConnect messages, email or WhatsApp to them.

## 7. Consent wording (needs legal review)

All SampConnect users are part of the SampConnect network, so the sign-up terms must say so clearly. Suggested wording:

> "SampConnect is a network. By joining you agree to receive relevant offers and sponsored messages
> from SampConnect and its partners. You can turn this off any time in Settings → Privacy."

Settings must have two switches, **Offers from the SampConnect network** (`consent.offers` / `network`) and
**Sponsored messages** (`consent.sc`). Every change must be synced through section 3.
