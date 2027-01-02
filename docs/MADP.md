# MADP → SampBuzz member sync

For the MADP team. MADP pushes panel members (Turn2Opinion, MyFrequentRewards, MyHealthOpinions) and
their consent to SampBuzz. SampBuzz uses them only to **count and target** consented members.
Clients never see member data, and they never see panel names either.

## Setup

1. In SampBuzz, open **Connect apps (setup)** and set **This workspace** to **Panel network**.
2. Open **Connect apps → MADP**, press **Generate**, then **Save**.
3. Give MADP the key and the URL `https://<sampbuzz-host>/api/v1/madp/members`.

## `POST /api/v1/madp/members`

```http
POST /api/v1/madp/members
Authorization: Bearer <MADP key>
Content-Type: application/json

{ "members": [
  { "source": "t2o", "memberRef": "T2O-000123",
    "attrs": { "c.gender": "Female", "c.age": 34, "c.country": "IN", "c.state": "IN-DL", "c.city": "Delhi",
               "c.pin": "110001", "t2o.industry": "Service", "t2o.jobrole": "Marketing Manager" },
    "consent": { "offers": true, "email": true, "whatsapp": false, "health": false, "sc": true },
    "reach": { "web": true },
    "email": "member@example.com" },
  { "source": "mfr", "memberRef": "MFR-000456", "attrs": { "t2o.industry": "Manufacturing" },
    "consent": { "offers": true, "whatsapp": true }, "phone": "+919800000000" },
  { "source": "t2o", "memberRef": "T2O-000999", "deleted": true, "consent": { "offers": false } }
] }
```

| Field | Rule |
|---|---|
| `source` | `t2o`, `mfr`, `mhoh` (HCPs), `mhop` (patients) or `mhoc` (caregivers). |
| `memberRef` | MADP's opaque member id (4–80 characters). Use the same id for the member's SampConnect account. **Never** a name, email or phone number. |
| `attrs` | Answers keyed by catalog id (`GET /api/v1/ads/audiences/catalog`). **MFR adults answer the Turn2Opinion bank, so send their answers as `t2o.<key>`.** Common fields use `c.*`. Anything not in the catalog is rejected. |
| `consent.offers` | If false, the member is never counted or targeted. |
| `consent.email` / `consent.whatsapp` | Send `email` or `phone` only when this is true. SampBuzz stores them encrypted, never shows them, and erases them when consent is withdrawn. |
| `consent.health` | Required before any health answer can be used (agency-only, minimum 500 members). |
| `consent.sc` | Allows sponsored messages inside SampConnect. |
| `deleted: true` | Removes the member from SampBuzz. |

- Up to 5,000 members per call.
- Send a member whenever they join, change their profile or change consent, and run a full sync every night.
- Always send the member's current email and phone when consent is on. A member sent without them loses the stored contact details.
- Teens are never sent: targeted advertising to children is not allowed.
- Protected characteristics (religion, ethnicity, caste, disability) and research answers are not part of the catalog, so they are rejected.

Response: `{ "imported": 2, "removed": 1 }`. Audience Builder shows the time of the last sync and the number of members.
