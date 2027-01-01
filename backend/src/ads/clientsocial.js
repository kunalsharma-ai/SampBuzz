// Clients' own social pages: the client connects Facebook/Instagram/LinkedIn pages through the official
// OAuth flow from the portal, and approved campaigns with the "own_social" channel are posted there.
// Tokens are vault-encrypted; page tokens never leave the server.
import fs from 'node:fs';
import path from 'node:path';
import { FacebookConnector, InstagramConnector } from '../connectors/meta.js';
import { LinkedInConnector } from '../connectors/linkedin.js';

const S = (v) => String(v);
const abs = (base, u) => (/^https?:\/\//.test(u || '') ? u : u ? `${base}${u}` : '');
const withUtm = (url, c) => { try { const u = new URL(url); u.searchParams.set('utm_source', 'sampbuzz'); u.searchParams.set('utm_medium', 'social'); u.searchParams.set('utm_campaign', S(c._id)); return u.toString(); } catch { return url; } };

export function connectorFor(acc, creds, { fetchImpl = fetch, loadMedia } = {}) {
  if (acc.platform === 'facebook') return new FacebookConnector({ pageToken: creds.pageToken, fetchImpl });
  if (acc.platform === 'instagram') return new InstagramConnector({ pageToken: creds.pageToken, fetchImpl, pollMs: 3000 });
  if (acc.platform === 'linkedin') return new LinkedInConnector({ accessToken: creds.accessToken, fetchImpl, loadMedia });
  throw new Error(`Unsupported platform ${acc.platform}`);
}

// One pass: post every live own_social campaign to the client's chosen (or all connected) pages, once each.
export async function runClientSocial({ store, vault, mediaBase, storageDir, fetchImpl = fetch, maxAttempts = 3 }) {
  const C = (n) => store.col(n);
  const out = { posted: 0, failed: 0, skipped: 0 };
  const loadMedia = async (m) => {
    const mm = /^\/m\/([a-f0-9]{64}\.\w+)$/.exec(m.path || '');
    if (mm && storageDir) return fs.promises.readFile(path.join(storageDir, 'media', mm[1]));
    const r = await fetchImpl(m.url); return Buffer.from(await r.arrayBuffer());
  };
  const live = (await C('campaigns').find({ status: 'live' })).filter((c) => (c.channels || []).includes('own_social'));
  for (const c of live) {
    const accounts = (await C('clientSocial').find({ workspaceId: c.workspaceId, advertiserId: c.advertiserId, status: 'connected' }))
      .filter((a) => !c.social?.accountIds?.length || c.social.accountIds.map(S).includes(S(a._id)));
    if (!accounts.length) { out.skipped++; continue; }
    const cr = c.creativeIds?.length ? await C('creatives').findOne({ _id: c.creativeIds[0], status: 'approved' }) : null;
    const link = cr?.clickUrl ? withUtm(cr.clickUrl, c) : '';
    const caption = [c.social?.caption || [cr?.headline, cr?.body].filter(Boolean).join('\n\n') || c.name, link].filter(Boolean).join('\n\n');
    const media = cr?.assetUrl && !cr.assetUrl.startsWith('data:') ? [{ type: cr.type === 'video' ? 'video' : 'image', url: abs(mediaBase, cr.assetUrl), path: cr.assetUrl }] : [];
    for (const acc of accounts) {
      let row = await C('socialPosts').findOne({ campaignId: c._id, accountId: acc._id });
      if (row && (row.status === 'posted' || row.attempts >= maxAttempts)) continue;
      if (!row) {
        try { row = await C('socialPosts').create({ workspaceId: c.workspaceId, campaignId: c._id, advertiserId: c.advertiserId, accountId: acc._id, platform: acc.platform, status: 'queued', attempts: 0 }); }
        catch (e) { if (e.code === 11000) continue; throw e; }
      }
      if (acc.platform === 'instagram' && !media.length) { await C('socialPosts').update({ _id: row._id }, { status: 'failed', attempts: maxAttempts, error: 'Instagram needs an image or video creative' }); out.failed++; continue; }
      try {
        const creds = JSON.parse(vault.decrypt(acc.cipher));
        const r = await connectorFor(acc, creds, { fetchImpl, loadMedia }).publish({ accountExternalId: acc.externalId, caption, link: media.length ? undefined : link, media });
        await C('socialPosts').update({ _id: row._id }, { status: 'posted', externalId: r.externalId, url: r.url || null, postedAt: new Date(), attempts: (row.attempts || 0) + 1, error: null });
        out.posted++;
      } catch (e) {
        const auth = e.code === 'auth' || /token|permission|OAuth/i.test(e.message);
        await C('socialPosts').update({ _id: row._id }, { status: 'failed', error: String(e.message).slice(0, 300), attempts: auth ? maxAttempts : (row.attempts || 0) + 1 });
        if (auth) await C('clientSocial').update({ _id: acc._id }, { status: 'needs_reauth', lastError: String(e.message).slice(0, 200) });
        out.failed++;
      }
    }
  }
  return out;
}
