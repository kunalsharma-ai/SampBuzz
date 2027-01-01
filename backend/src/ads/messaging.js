// Email and WhatsApp ads to opted-in panel members (campaign channels "email"/"member" and "wa").
// Rules: only members who opted in to offers AND that channel; contact details are stored encrypted
// and only decrypted here, at send time (never shown to clients or returned by the API); each member
// gets a campaign once per channel and at most one marketing message per channel per day; every send
// is charged to the advertiser's wallet first; WhatsApp needs an approved template and a Console
// Administrator's spend approval; every email carries a one-click unsubscribe link.
import crypto from 'node:crypto';
import { sendEmail, emailReady } from '../lib/mailer.js';
import { dayKey } from './engine.js';

const b64 = (s) => Buffer.from(String(s)).toString('base64url');
const unb64 = (s) => Buffer.from(String(s), 'base64url').toString('utf8');
const mac = (secret, s) => crypto.createHmac('sha256', secret).update(s).digest('base64url').slice(0, 32);

// Unsubscribe tokens never expire, so old emails keep working.
export function unsubToken(secret, m, channel) { const body = b64(JSON.stringify([String(m.workspaceId), m.source, m.memberRef, channel])); return `${body}.${mac(secret, `u:${body}`)}`; }
export function readUnsubToken(secret, token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig || sig.length !== 32) return null;
  const want = mac(secret, `u:${body}`);
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try { const [workspaceId, source, memberRef, channel] = JSON.parse(unb64(body)); return { workspaceId, source, memberRef, channel }; } catch { return null; }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const withUtm = (url, c, medium) => { try { const u = new URL(url); u.searchParams.set('utm_source', 'sampbuzz'); u.searchParams.set('utm_medium', medium); u.searchParams.set('utm_campaign', String(c._id)); return u.toString(); } catch { return url; } };
const absolute = (base, url) => (/^https?:\/\//.test(url || '') ? url : url ? `${base}${url}` : '');

export function buildEmail(c, cr, { unsubUrl, mediaBase, sponsorLabel = 'Sponsored' }) {
  const m = c.message || {};
  const link = withUtm(cr.clickUrl || m.link || '', c, 'email');
  const img = absolute(mediaBase, cr.assetUrl);
  const subject = m.subject || cr.headline || c.name;
  const text = m.text || cr.body || '';
  const html = `<!doctype html><html><body style="margin:0;background:#f3f5f9;font-family:Arial,sans-serif">
<span style="display:none">${esc(m.preheader || text)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="padding:10px 16px;font-size:11px;color:#64748b">${esc(sponsorLabel)}</td></tr>
${img ? `<tr><td><a href="${esc(link)}"><img src="${esc(img)}" width="600" style="display:block;width:100%;height:auto;border:0" alt="${esc(cr.headline || subject)}"></a></td></tr>` : ''}
${cr.headline ? `<tr><td style="padding:18px 20px 4px;font-size:20px;font-weight:bold;color:#0f172a">${esc(cr.headline)}</td></tr>` : ''}
${text ? `<tr><td style="padding:6px 20px;font-size:15px;line-height:1.5;color:#334155">${esc(text)}</td></tr>` : ''}
${link ? `<tr><td style="padding:16px 20px 24px"><a href="${esc(link)}" style="background:#2563eb;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">${esc(cr.cta || 'Learn more')}</a></td></tr>` : ''}
</table>
<p style="font-size:12px;color:#64748b;margin:14px">You get this because you agreed to receive offers from our panel. <a href="${esc(unsubUrl)}" style="color:#64748b">Unsubscribe</a></p>
</td></tr></table></body></html>`;
  return { subject, html, text: `${text}\n\n${link}\n\nUnsubscribe: ${unsubUrl}`, headers: { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}

export function buildWhatsApp(c, cr, to, { mediaBase }) {
  const m = c.message || {};
  const comps = [];
  const img = absolute(mediaBase, cr.assetUrl);
  if (img && m.waHeader !== 'none') comps.push({ type: cr.type === 'video' ? 'header' : 'header', parameters: [{ type: cr.type === 'video' ? 'video' : 'image', [cr.type === 'video' ? 'video' : 'image']: { link: img } }] });
  if (m.waParams?.length) comps.push({ type: 'body', parameters: m.waParams.map((t) => ({ type: 'text', text: String(t).slice(0, 1000) })) });
  if (m.waButtonParam) comps.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(m.waButtonParam) }] });
  return { messaging_product: 'whatsapp', to, type: 'template', template: { name: m.waTemplate, language: { code: m.waLang || 'en' }, components: comps } };
}

// Sponsored message shown inside SampConnect (chat-style card with image and button, marked "Sponsored").
export function buildScMessage(c, cr, m, row, { mediaBase }) {
  const msg = c.message || {};
  return { messageRef: String(row._id), memberRef: m.memberRef, source: m.source, campaignId: String(c._id), sponsor: true, title: msg.scTitle || cr.headline || msg.subject || c.name, text: msg.scText || msg.text || cr.body || '', image: absolute(mediaBase, cr.assetUrl) || null, cta: cr.cta || 'Open', link: withUtm(cr.clickUrl || msg.link || '', c, 'sampconnect') || null };
}

// One pass over live campaigns. deps: { store, env, vault, secret, baseUrl, mediaBase, paidGet, rates, fetchImpl, now, batch }
export async function runMemberSends({ store, env, vault, secret, baseUrl, mediaBase, paidGet = async () => ({}), rates: rateOverride = {}, fetchImpl = fetch, now = new Date(), batch = 200 }) {
  const C = (n) => store.col(n);
  const out = { sent: 0, failed: 0, skipped: 0, campaigns: 0, notes: [] };
  const day = dayKey(now);
  const live = (await C('campaigns').find({ status: 'live' })).filter((c) => (c.channels || []).some((ch) => ['email', 'member', 'wa', 'sc'].includes(ch)) && c.targeting?.audienceId && (!c.startAt || new Date(c.startAt) <= now) && (!c.endAt || new Date(c.endAt) >= now));
  for (const c of live) {
    out.campaigns++;
    const aud = await C('audiences').findOne({ _id: c.targeting.audienceId, workspaceId: c.workspaceId });
    const cr = c.creativeIds?.length ? await C('creatives').findOne({ _id: c.creativeIds[0], status: 'approved' }) : null;
    const adv = await C('advertisers').findOne({ _id: c.advertiserId });
    if (!aud || !cr || !adv) { out.notes.push(`${c.name}: needs an approved creative and a saved audience`); continue; }
    const approvals = (await paidGet(c.workspaceId)) || {};
    const st = (await C('settings').findOne({ workspaceId: c.workspaceId })) || {};
    const rates = { emailMicros: Math.round((st.emailRate ?? 0.3) * 1e6), waMicros: Math.round((st.waRate ?? 1.2) * 1e6), scMicros: Math.round((st.scRate ?? 0.1) * 1e6), ...rateOverride };
    const chans = [];
    if ((c.channels.includes('email') || c.channels.includes('member')) && emailReady(env)) chans.push('email');
    if (c.channels.includes('sc')) {
      if (!env.SAMPCONNECT_API_URL || !env.SAMPCONNECT_API_KEY) out.notes.push(`${c.name}: SampConnect is not set up`);
      else chans.push('sc');
    }
    if (c.channels.includes('wa')) {
      if (!approvals.whatsapp) out.notes.push(`${c.name}: WhatsApp spend is not approved`);
      else if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) out.notes.push(`${c.name}: WhatsApp is not set up`);
      else if (!c.message?.waTemplate) out.notes.push(`${c.name}: choose an approved WhatsApp template`);
      else chans.push('wa');
    }
    for (const ch of chans) {
      const rate = ch === 'wa' ? (rates.waMicros ?? 1.2e6) : ch === 'sc' ? (rates.scMicros ?? 0.1e6) : (rates.emailMicros ?? 0.3e6);
      const done = (await C('sends').find({ campaignId: c._id, channel: ch })).map((s) => s.memberRef); // once per campaign
      const candidates = await store.membersFor(c.workspaceId, aud.query, { channel: ch, exclude: done, limit: batch * 3 });
      let n = 0;
      for (const m of candidates) {
        if (n >= batch) break;
        if (await C('sends').findOne({ workspaceId: c.workspaceId, memberRef: m.memberRef, channel: ch, day, status: { $in: ['queued', 'sent', 'delivered', 'read'] } })) { out.skipped++; continue; } // one per day
        let to = m.memberRef; // SampConnect addresses members by their id — no contact details needed
        if (ch !== 'sc') { const cipher = ch === 'wa' ? m.contact?.phone : m.contact?.email; to = ''; try { to = cipher ? vault.decrypt(cipher) : ''; } catch { /* key rotated */ } }
        if (!to) continue;
        let row;
        try { row = await C('sends').create({ workspaceId: c.workspaceId, campaignId: c._id, advertiserId: adv._id, memberRef: m.memberRef, channel: ch, status: 'queued', day, costMicros: adv.house ? 0 : rate }); }
        catch (e) { if (e.code === 11000) continue; throw e; } // another worker took this member
        if (!adv.house && rate > 0 && !(await store.charge(adv._id, rate))) { await C('sends').remove({ _id: row._id }); await C('campaigns').update({ _id: c._id }, { status: 'paused', pauseReason: 'wallet_empty' }); out.notes.push(`${c.name}: paused, wallet empty`); break; }
        try {
          let providerId = null;
          if (ch === 'email') {
            const unsubUrl = `${baseUrl}/api/v1/u/${unsubToken(secret, m, 'email')}`;
            providerId = (await sendEmail(env, { to, ...buildEmail(c, cr, { unsubUrl, mediaBase }), tag: `campaign-${c._id}` }, { fetchImpl })).id;
          } else if (ch === 'sc') {
            const r = await fetchImpl(`${env.SAMPCONNECT_API_URL.replace(/\/$/, '')}/sampbuzz/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.SAMPCONNECT_API_KEY}` }, body: JSON.stringify(buildScMessage(c, cr, m, row, { mediaBase })) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(j?.error || `SampConnect ${r.status}`);
            providerId = j.id || String(row._id);
          } else {
            const r = await fetchImpl(`https://graph.facebook.com/${env.META_GRAPH_VERSION || 'v21.0'}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.WHATSAPP_TOKEN}` }, body: JSON.stringify(buildWhatsApp(c, cr, to.replace(/\D/g, ''), { mediaBase })) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(j?.error?.message || `WhatsApp ${r.status}`);
            providerId = j.messages?.[0]?.id || null;
          }
          await C('sends').update({ _id: row._id }, { status: 'sent', providerId });
          if (!adv.house && rate) await store.incCampaign(c._id, { spentMicros: rate }, day);
          out.sent++; n++;
        } catch (e) {
          await C('sends').update({ _id: row._id }, { status: 'failed', error: String(e.message).slice(0, 300), costMicros: 0 });
          if (!adv.house && rate) await store.credit(adv._id, rate); // failed sends are not charged
          out.failed++;
          if (e.code === 'not_configured') break;
        }
      }
    }
  }
  return out;
}

// WhatsApp delivery receipts (sent → delivered → read / failed). Signed with the Meta app secret.
export function verifyMetaSignature(appSecret, raw, header) {
  if (!appSecret || !raw || !header?.startsWith('sha256=')) return false;
  const want = crypto.createHmac('sha256', appSecret).update(raw).digest('hex');
  const got = header.slice(7);
  return want.length === got.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got));
}
