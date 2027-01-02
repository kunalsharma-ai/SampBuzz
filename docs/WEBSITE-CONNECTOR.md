# SampBuzz Website Content API (for Frequent Research custom websites)

Use this spec when a website is not WordPress (for example the Frequent Research, Turn2Opinion, MyHealthOpinions and MyFrequentRewards Node.js backends). The website exposes these endpoints and SampBuzz calls them. SampBuzz never edits a site's database directly.

## Authentication
- `Authorization: Bearer <SITE_API_KEY>`: a random 32+ byte key created on the website and entered in the SampBuzz website wizard, where it is stored encrypted.
- HTTPS only. Rate-limit these endpoints and accept the key only from the SampBuzz server's IP if you can.

## Endpoints (base: the API base entered in the wizard, e.g. `https://frequentresearch.com/api`)

### `GET /sampbuzz/v1/capabilities`
Response: `{ "modules": ["announcement", "blog", "banner", "seo"] }`. Used by "Test connection".

### `POST /sampbuzz/v1/content`
Headers: `Idempotency-Key: <key>`. If the same key arrives again, return the existing item instead of creating a duplicate.
```json
{ "type": "announcement | blog | banner",
  "title": "string", "html": "sanitised HTML", "link": "https://… (optional CTA)",
  "media": [{ "url": "https://buzz…/m/ab/abcd.jpg", "type": "image", "alt": "…" }],
  "publishAt": "2026-12-20T12:30:00Z (optional, schedule on the site)",
  "seo": { "metaTitle": "…", "metaDescription": "…", "canonical": "…", "ogImage": "…" } }
```
Response `201`: `{ "id": "123", "url": "https://frequentresearch.com/news/…" }`.

Website responsibilities:
- Sanitise `html` (allow-list tags).
- Download media to your own storage instead of hot-linking.
- Add the new URL to `sitemap.xml`.
- Give every page a unique title, meta description and canonical.

### `PUT /sampbuzz/v1/content/:id` · `DELETE /sampbuzz/v1/content/:id`
Update or unpublish. Unpublishing should return `410 Gone` for the URL, or 301-redirect it to a relevant page.

## Errors
Use standard status codes. SampBuzz retries `429` and `5xx` with exponential backoff. It does not retry `4xx`, and shows the response message to the marketer.

## Tracking (all websites, including static ones)
Add this before `</body>`:
```html
<script defer src="https://buzz.sampledge.com/sb.js" data-key="SITE_TRACKING_KEY"></script>
```
- Forms: `<form data-sb-form="Contact Form Submitted">`
- Custom events: `window.sampbuzz('Panel Registration Completed')`

The tracker sets no cookies, stores no personal data and respects DNT/GPC. Existing analytics tags stay as they are.
