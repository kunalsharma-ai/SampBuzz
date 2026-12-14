// Meta Graph API: Facebook Pages, Instagram professional accounts, and the Threads API.
// Instagram/Threads fetch media from a public URL, so SampBuzz serves published media at MEDIA_PUBLIC_BASE.
import { BaseConnector, ConnectorError } from './base.js';
import { request, sleep } from './http.js';

const V = () => process.env.META_GRAPH_VERSION || 'v21.0';
const G = () => `https://graph.facebook.com/${V()}`;

// One Meta login discovers both Pages and their linked Instagram accounts.
export async function discoverMetaAccounts(userToken, fetchImpl = fetch) {
  const r = await request(fetchImpl, `${G()}/me/accounts?fields=id,name,link,access_token,followers_count,instagram_business_account{id,username,followers_count}&limit=100&access_token=${encodeURIComponent(userToken)}`);
  const out = [];
  for (const p of r.data || []) {
    out.push({ platform: 'facebook', externalId: p.id, name: p.name, url: p.link, pageToken: p.access_token });
    if (p.instagram_business_account) out.push({ platform: 'instagram', externalId: p.instagram_business_account.id, name: '@' + p.instagram_business_account.username, url: `https://instagram.com/${p.instagram_business_account.username}`, pageToken: p.access_token });
  }
  return out;
}

export class FacebookConnector extends BaseConnector {
  constructor({ pageToken, fetchImpl = fetch }) { super('facebook'); this.t = pageToken; this.fetch = fetchImpl; }
  async publish({ accountExternalId: page, caption, link, media = [] }) {
    const q = `access_token=${encodeURIComponent(this.t)}`;
    if (!media.length) {
      const r = await request(this.fetch, `${G()}/${page}/feed?${q}`, { method: 'POST', json: { message: caption, ...(link ? { link } : {}) } });
      return { externalId: r.id, url: `https://www.facebook.com/${r.id}` };
    }
    if (media.length === 1 && media[0].type === 'video') {
      const r = await request(this.fetch, `${G()}/${page}/videos?${q}`, { method: 'POST', json: { file_url: media[0].url, description: caption } });
      return { externalId: r.id, url: `https://www.facebook.com/${r.id}` };
    }
    if (media.length === 1) {
      const r = await request(this.fetch, `${G()}/${page}/photos?${q}`, { method: 'POST', json: { url: media[0].url, caption } });
      return { externalId: r.post_id || r.id, url: `https://www.facebook.com/${r.post_id || r.id}` };
    }
    const ids = [];
    for (const m of media) ids.push((await request(this.fetch, `${G()}/${page}/photos?${q}`, { method: 'POST', json: { url: m.url, published: false } })).id);
    const r = await request(this.fetch, `${G()}/${page}/feed?${q}`, { method: 'POST', json: { message: caption, attached_media: ids.map((media_fbid) => ({ media_fbid })) } });
    return { externalId: r.id, url: `https://www.facebook.com/${r.id}` };
  }
  async getAnalytics({ accountExternalId: page }) {
    const q = `access_token=${encodeURIComponent(this.t)}`;
    const p = await request(this.fetch, `${G()}/${page}?fields=followers_count,fan_count&${q}`);
    const ins = await request(this.fetch, `${G()}/${page}/insights?metric=page_impressions,page_post_engagements&period=day&${q}`).catch(() => ({ data: [] }));
    const last = (name) => ins.data?.find((d) => d.name === name)?.values?.at(-1)?.value;
    return { followers: p.followers_count ?? p.fan_count, impressions: last('page_impressions'), engagement: last('page_post_engagements') };
  }
}

export class InstagramConnector extends BaseConnector {
  constructor({ pageToken, fetchImpl = fetch, pollMs = 5000 }) { super('instagram'); this.t = pageToken; this.fetch = fetchImpl; this.pollMs = pollMs; }
  async #container(ig, params) {
    return (await request(this.fetch, `${G()}/${ig}/media?access_token=${encodeURIComponent(this.t)}`, { method: 'POST', json: params })).id;
  }
  async #waitReady(id) {
    for (let i = 0; i < 60; i++) {
      const s = await request(this.fetch, `${G()}/${id}?fields=status_code&access_token=${encodeURIComponent(this.t)}`);
      if (s.status_code === 'FINISHED') return;
      if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new ConnectorError(`Instagram container ${s.status_code}`, { retryable: false });
      await sleep(this.pollMs);
    }
    throw new ConnectorError('Instagram media processing timed out', { retryable: true });
  }
  async publish({ accountExternalId: ig, caption, media = [] }) {
    if (!media.length) throw new ConnectorError('Instagram requires media', { retryable: false });
    const lim = await request(this.fetch, `${G()}/${ig}/content_publishing_limit?fields=quota_usage,config&access_token=${encodeURIComponent(this.t)}`).catch(() => null);
    const q = lim?.data?.[0];
    if (q && q.config?.quota_total && q.quota_usage >= q.config.quota_total) throw new ConnectorError('Instagram 24-hour publishing limit reached', { retryable: true, code: 'quota' });
    const item = (m, child) => (m.type === 'video' ? { media_type: child ? 'VIDEO' : 'REELS', video_url: m.url } : { image_url: m.url });
    let id;
    if (media.length === 1) { id = await this.#container(ig, { ...item(media[0], false), caption }); await this.#waitReady(id); }
    else {
      const children = [];
      for (const m of media) { const c = await this.#container(ig, { ...item(m, true), is_carousel_item: true }); await this.#waitReady(c); children.push(c); }
      id = await this.#container(ig, { media_type: 'CAROUSEL', children: children.join(','), caption });
      await this.#waitReady(id);
    }
    const r = await request(this.fetch, `${G()}/${ig}/media_publish?access_token=${encodeURIComponent(this.t)}`, { method: 'POST', json: { creation_id: id } });
    return { externalId: r.id };
  }
  async getAnalytics({ accountExternalId: ig }) {
    const q = `access_token=${encodeURIComponent(this.t)}`;
    const a = await request(this.fetch, `${G()}/${ig}?fields=followers_count,media_count&${q}`);
    const ins = await request(this.fetch, `${G()}/${ig}/insights?metric=reach,profile_views&period=day&${q}`).catch(() => ({ data: [] }));
    const last = (n) => ins.data?.find((d) => d.name === n)?.values?.at(-1)?.value;
    return { followers: a.followers_count, reach: last('reach'), profile_visits: last('profile_views') };
  }
}

export class ThreadsConnector extends BaseConnector {
  constructor({ accessToken, fetchImpl = fetch, waitMs = 30000 }) { super('threads'); this.t = accessToken; this.fetch = fetchImpl; this.waitMs = waitMs; }
  async getAccounts() {
    const me = await request(this.fetch, `https://graph.threads.net/v1.0/me?fields=id,username&access_token=${encodeURIComponent(this.t)}`);
    return [{ externalId: me.id, name: '@' + me.username, url: `https://www.threads.net/@${me.username}` }];
  }
  async publish({ accountExternalId: u, caption, media = [] }) {
    const T = 'https://graph.threads.net/v1.0';
    const q = `access_token=${encodeURIComponent(this.t)}`;
    const mk = (p) => request(this.fetch, `${T}/${u}/threads?${q}`, { method: 'POST', json: p }).then((r) => r.id);
    const one = (m) => (m.type === 'video' ? { media_type: 'VIDEO', video_url: m.url } : { media_type: 'IMAGE', image_url: m.url });
    let id;
    if (!media.length) id = await mk({ media_type: 'TEXT', text: caption });
    else if (media.length === 1) id = await mk({ ...one(media[0]), text: caption });
    else { const kids = []; for (const m of media) kids.push(await mk({ ...one(m), is_carousel_item: true })); id = await mk({ media_type: 'CAROUSEL', children: kids.join(','), text: caption }); }
    await sleep(this.waitMs); // Meta recommends waiting ~30s before publishing a container
    const r = await request(this.fetch, `${T}/${u}/threads_publish?${q}`, { method: 'POST', json: { creation_id: id } });
    return { externalId: r.id };
  }
  async getAnalytics({ accountExternalId: u }) {
    const r = await request(this.fetch, `https://graph.threads.net/v1.0/${u}/threads_insights?metric=views,likes,replies,reposts,followers_count&access_token=${encodeURIComponent(this.t)}`);
    const v = (n) => { const d = r.data?.find((x) => x.name === n); return d?.total_value?.value ?? d?.values?.at(-1)?.value; };
    return { followers: v('followers_count'), views: v('views'), likes: v('likes'), comments: v('replies'), shares: v('reposts') };
  }
}
