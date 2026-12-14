// WordPress REST API connector (wp-json/wp/v2). Auth: Application Password over HTTPS.
import { BaseConnector, classifyHttpError, ConnectorError } from './base.js';

export class WordPressConnector extends BaseConnector {
  constructor({ baseUrl, username, appPassword, fetchImpl = fetch }) {
    super('wordpress');
    this.base = baseUrl.replace(/\/$/, '');
    this.auth = 'Basic ' + Buffer.from(`${username}:${appPassword}`).toString('base64');
    this.fetch = fetchImpl;
  }
  async #call(path, init = {}) {
    let res;
    try {
      res = await this.fetch(this.base + '/wp-json/wp/v2' + path, { ...init, headers: { Authorization: this.auth, 'Content-Type': 'application/json', ...(init.headers || {}) } });
    } catch (e) { throw new ConnectorError(`Network error: ${e.message}`, { retryable: true, code: 'network' }); }
    if (!res.ok) throw classifyHttpError(res.status, await res.text());
    return res.json();
  }
  async testConnection() {
    const me = await this.#call('/users/me?context=edit');
    return { ok: true, user: me.name, capabilities: Object.keys(me.capabilities || {}).filter((c) => /publish_posts|edit_posts/.test(c)) };
  }
  // idempotencyKey is stored in post meta-free form: SampBuzz checks its own publishing_results first,
  // and we also tag the slug so a retried request cannot create a duplicate post.
  async publish({ title, html, status = 'publish', excerpt, idempotencyKey, scheduledAt }) {
    const slug = idempotencyKey ? 'sb-' + idempotencyKey.replace(/[^a-z0-9]/gi, '').slice(-12).toLowerCase() : undefined;
    if (slug) {
      const existing = await this.#call(`/posts?slug=${slug}&status=any&context=edit`);
      if (existing.length) return { externalId: String(existing[0].id), url: existing[0].link, deduplicated: true };
    }
    const body = { title, content: html, excerpt, status: scheduledAt ? 'future' : status, slug };
    if (scheduledAt) body.date_gmt = new Date(scheduledAt).toISOString().slice(0, 19);
    const post = await this.#call('/posts', { method: 'POST', body: JSON.stringify(body) });
    return { externalId: String(post.id), url: post.link, deduplicated: false };
  }
  async getPublishingStatus({ externalId }) {
    const p = await this.#call(`/posts/${externalId}?context=edit`);
    return { status: p.status, url: p.link };
  }
}
