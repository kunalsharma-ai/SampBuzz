// LinkedIn Community Management API (versioned /rest endpoints). Requires approved access.
import { BaseConnector, ConnectorError } from './base.js';
import { request } from './http.js';

const API = 'https://api.linkedin.com/rest';

export class LinkedInConnector extends BaseConnector {
  constructor({ accessToken, version = process.env.LINKEDIN_API_VERSION || '202411', fetchImpl = fetch, loadMedia }) {
    super('linkedin');
    this.h = { Authorization: `Bearer ${accessToken}`, 'LinkedIn-Version': version, 'X-Restli-Protocol-Version': '2.0.0' };
    this.fetch = fetchImpl; this.loadMedia = loadMedia; // loadMedia(media) → Buffer
  }
  // Discover organization pages the member administers; the user then chooses which to connect.
  async getAccounts() {
    const r = await request(this.fetch, `${API}/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=100`, { headers: this.h });
    const ids = (r.elements || []).map((e) => e.organization.split(':').pop());
    const out = [];
    for (const id of ids) {
      const o = await request(this.fetch, `${API}/organizations/${id}`, { headers: this.h }).catch(() => ({}));
      out.push({ externalId: id, name: o.localizedName || `Organization ${id}`, url: o.vanityName ? `https://www.linkedin.com/company/${o.vanityName}` : undefined });
    }
    return out;
  }
  async #upload(owner, media) {
    const kind = media.type === 'video' ? 'videos' : media.type === 'document' ? 'documents' : 'images';
    const bytes = await this.loadMedia(media);
    const init = await request(this.fetch, `${API}/${kind}?action=initializeUpload`, { method: 'POST', headers: this.h, json: { initializeUploadRequest: kind === 'videos' ? { owner, fileSizeBytes: bytes.length, uploadCaptions: false, uploadThumbnail: false } : { owner } } });
    const v = init.value;
    if (kind === 'videos') {
      const etags = [];
      for (const ins of v.uploadInstructions) {
        const res = await request(this.fetch, ins.uploadUrl, { method: 'PUT', body: bytes.subarray(ins.firstByte, ins.lastByte + 1), headers: { 'Content-Type': 'application/octet-stream' }, raw: true });
        etags.push(res.headers.get('etag'));
      }
      await request(this.fetch, `${API}/videos?action=finalizeUpload`, { method: 'POST', headers: this.h, json: { finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken || '', uploadedPartIds: etags } } });
      return v.video;
    }
    await request(this.fetch, v.uploadUrl, { method: 'PUT', body: bytes, headers: { Authorization: this.h.Authorization }, raw: true });
    return v.image || v.document;
  }
  async publish({ accountExternalId, caption, media = [], title }) {
    const author = `urn:li:organization:${accountExternalId}`;
    const post = { author, commentary: escapeLi(caption || ''), visibility: 'PUBLIC', distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false };
    if (media.length === 1) post.content = { media: { id: await this.#upload(author, media[0]), ...(media[0].type === 'document' ? { title: title || 'Document' } : {}) } };
    else if (media.length > 1) {
      if (media.some((m) => m.type !== 'image')) throw new ConnectorError('LinkedIn multi-media posts accept images only', { retryable: false });
      const images = [];
      for (const m of media) images.push({ id: await this.#upload(author, m) });
      post.content = { multiImage: { images } };
    }
    const res = await request(this.fetch, `${API}/posts`, { method: 'POST', headers: this.h, json: post, raw: true });
    const id = res.headers.get('x-restli-id');
    return { externalId: id, url: id ? `https://www.linkedin.com/feed/update/${id}` : undefined };
  }
  async getAnalytics({ accountExternalId }) {
    const org = encodeURIComponent(`urn:li:organization:${accountExternalId}`);
    const f = await request(this.fetch, `${API}/networkSizes/${org}?edgeType=COMPANY_FOLLOWED_BY_MEMBER`, { headers: this.h });
    const s = await request(this.fetch, `${API}/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${org}`, { headers: this.h }).catch(() => ({ elements: [] }));
    const t = s.elements?.[0]?.totalShareStatistics || {};
    return { followers: f.firstDegreeSize, impressions: t.impressionCount, clicks: t.clickCount, likes: t.likeCount, comments: t.commentCount, shares: t.shareCount, engagement: t.engagement != null && t.impressionCount ? Math.round(t.engagement * t.impressionCount) : undefined };
  }
}
// LinkedIn "little" text format reserves these characters.
export const escapeLi = (s) => s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => '\\' + c);
