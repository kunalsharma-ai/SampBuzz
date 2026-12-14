// YouTube Data API v3, Pinterest API v5, X API v2 and the custom website connector.
import { BaseConnector, ConnectorError } from './base.js';
import { request } from './http.js';

export class YouTubeConnector extends BaseConnector {
  constructor({ accessToken, fetchImpl = fetch, loadMedia }) { super('youtube'); this.h = { Authorization: `Bearer ${accessToken}` }; this.fetch = fetchImpl; this.loadMedia = loadMedia; }
  async getAccounts() {
    const r = await request(this.fetch, 'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true', { headers: this.h });
    return (r.items || []).map((c) => ({ externalId: c.id, name: c.snippet.title, url: `https://www.youtube.com/channel/${c.id}` }));
  }
  // Resumable upload: one quota-heavy videos.insert call per video.
  async publish({ title, caption, media = [], privacyStatus = 'public', tags = [] }) {
    const v = media.find((m) => m.type === 'video');
    if (!v) throw new ConnectorError('YouTube requires a video', { retryable: false });
    const bytes = await this.loadMedia(v);
    const meta = { snippet: { title: (title || '').slice(0, 100), description: caption || '', tags, categoryId: '22' }, status: { privacyStatus, selfDeclaredMadeForKids: false } };
    const init = await request(this.fetch, 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', { method: 'POST', headers: { ...this.h, 'X-Upload-Content-Length': String(bytes.length), 'X-Upload-Content-Type': v.mime || 'video/mp4' }, json: meta, raw: true });
    const loc = init.headers.get('location');
    const r = await request(this.fetch, loc, { method: 'PUT', headers: { ...this.h, 'Content-Type': v.mime || 'video/mp4' }, body: bytes });
    return { externalId: r.id, url: `https://www.youtube.com/watch?v=${r.id}` };
  }
  async getAnalytics({ accountExternalId }) {
    const r = await request(this.fetch, `https://www.googleapis.com/youtube/v3/channels?part=statistics&id=${accountExternalId}`, { headers: this.h });
    const s = r.items?.[0]?.statistics || {};
    return { followers: s.hiddenSubscriberCount ? undefined : Number(s.subscriberCount), views: Number(s.viewCount), videos: Number(s.videoCount) };
  }
}

export class PinterestConnector extends BaseConnector {
  constructor({ accessToken, fetchImpl = fetch, sandbox = false }) { super('pinterest'); this.h = { Authorization: `Bearer ${accessToken}` }; this.fetch = fetchImpl; this.base = sandbox ? 'https://api-sandbox.pinterest.com/v5' : 'https://api.pinterest.com/v5'; }
  async getAccounts() {
    const me = await request(this.fetch, `${this.base}/user_account`, { headers: this.h });
    return [{ externalId: me.username, name: me.business_name || me.username, url: `https://www.pinterest.com/${me.username}` }];
  }
  async getBoards() { return (await request(this.fetch, `${this.base}/boards?page_size=100`, { headers: this.h })).items || []; }
  async publish({ boardId, title, caption, link, media = [] }) {
    const img = media.find((m) => m.type === 'image');
    if (!boardId || !img) throw new ConnectorError('Pinterest needs a board and an image', { retryable: false });
    const r = await request(this.fetch, `${this.base}/pins`, { method: 'POST', headers: this.h, json: { board_id: boardId, title: (title || '').slice(0, 100), description: (caption || '').slice(0, 500), link, media_source: { source_type: 'image_url', url: img.url } } });
    return { externalId: r.id, url: `https://www.pinterest.com/pin/${r.id}` };
  }
  async getAnalytics() {
    const me = await request(this.fetch, `${this.base}/user_account`, { headers: this.h });
    return { followers: me.follower_count, monthly_views: me.monthly_views };
  }
}

// X is pay-per-use: the worker only builds this connector when spend has been approved.
export class XConnector extends BaseConnector {
  constructor({ accessToken, fetchImpl = fetch, approvedSpend = false }) { super('x'); this.h = { Authorization: `Bearer ${accessToken}` }; this.fetch = fetchImpl; this.ok = approvedSpend; }
  async getAccounts() { const r = await request(this.fetch, 'https://api.x.com/2/users/me?user.fields=public_metrics', { headers: this.h }); return [{ externalId: r.data.id, name: '@' + r.data.username, url: `https://x.com/${r.data.username}` }]; }
  async publish({ caption }) {
    if (!this.ok) throw new ConnectorError('X API spend not approved by a Console Administrator', { retryable: false, code: 'paid_not_approved' });
    const r = await request(this.fetch, 'https://api.x.com/2/tweets', { method: 'POST', headers: this.h, json: { text: caption } });
    return { externalId: r.data.id, url: `https://x.com/i/web/status/${r.data.id}`, billable: true };
  }
  async getAnalytics({ accountExternalId }) {
    const r = await request(this.fetch, `https://api.x.com/2/users/${accountExternalId}?user.fields=public_metrics`, { headers: this.h });
    return { followers: r.data.public_metrics?.followers_count };
  }
}

// Custom website connector: implements the SampBuzz Website Content API (docs/WEBSITE-CONNECTOR.md).
export class CustomSiteConnector extends BaseConnector {
  constructor({ apiBase, apiKey, fetchImpl = fetch }) { super('custom_site'); this.base = apiBase.replace(/\/$/, ''); this.h = { Authorization: `Bearer ${apiKey}` }; this.fetch = fetchImpl; }
  async testConnection() { const r = await request(this.fetch, `${this.base}/sampbuzz/v1/capabilities`, { headers: this.h }); return { ok: true, modules: r.modules || [] }; }
  async publish({ type = 'announcement', title, html, caption, link, media = [], idempotencyKey, scheduledAt, seo }) {
    const r = await request(this.fetch, `${this.base}/sampbuzz/v1/content`, { method: 'POST', headers: { ...this.h, 'Idempotency-Key': idempotencyKey || '' }, json: { type, title, html: html || caption, link, media: media.map((m) => ({ url: m.url, type: m.type, alt: m.alt })), publishAt: scheduledAt, seo } });
    return { externalId: String(r.id), url: r.url };
  }
}
