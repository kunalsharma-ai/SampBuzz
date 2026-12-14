// Phase 6–12 module tests: platform connectors (request shape against official endpoints, with a
// recording fetch — no live platform calls), OAuth URLs, analytics maths, creative rules,
// automation engine and report renderers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { LinkedInConnector, escapeLi } from '../src/connectors/linkedin.js';
import { FacebookConnector, InstagramConnector, discoverMetaAccounts } from '../src/connectors/meta.js';
import { PinterestConnector, XConnector, CustomSiteConnector, YouTubeConnector } from '../src/connectors/others.js';
import { authorizeUrl, exchangeCode, pkcePair } from '../src/connectors/http.js';
import { followerGrowth, comparePeriods, engagementRate } from '../src/analytics/metrics.js';
import { evaluateCreative, compareCreatives } from '../src/analytics/creative.js';
import { runWorkflow, validateWorkflow } from '../src/automation/engine.js';
import { toCsv, toXlsx, toPdf, periodFor } from '../src/reports/render.js';
import { applyTemplate } from '../src/routes/media.js';

// Recording fetch: routes by URL substring → { status, json, headers }
function fakeFetch(routes) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    const hit = Object.entries(routes).find(([k]) => String(url).includes(k));
    const r = hit ? (typeof hit[1] === 'function' ? hit[1](url, init) : hit[1]) : { status: 404, json: {} };
    const h = new Map(Object.entries(r.headers || {}));
    return { ok: (r.status || 200) < 400, status: r.status || 200, headers: { get: (k) => h.get(k.toLowerCase()) ?? null }, text: async () => JSON.stringify(r.json ?? {}), json: async () => r.json };
  };
  f.calls = calls;
  return f;
}

test('LinkedIn: discovers admin pages and posts with an uploaded image', async () => {
  const f = fakeFetch({
    organizationAcls: { json: { elements: [{ organization: 'urn:li:organization:111' }] } },
    '/rest/organizations/111': { json: { localizedName: 'Frequent Research', vanityName: 'frequent-research' } },
    'images?action=initializeUpload': { json: { value: { uploadUrl: 'https://upload.linkedin/x', image: 'urn:li:image:9' } } },
    'upload.linkedin': { status: 201 },
    '/rest/posts': { status: 201, headers: { 'x-restli-id': 'urn:li:share:77' } },
  });
  const li = new LinkedInConnector({ accessToken: 'T', fetchImpl: f, loadMedia: async () => Buffer.from('img') });
  assert.deepEqual((await li.getAccounts())[0], { externalId: '111', name: 'Frequent Research', url: 'https://www.linkedin.com/company/frequent-research' });
  const r = await li.publish({ accountExternalId: '111', caption: 'Panel news (ISO)', media: [{ type: 'image' }] });
  assert.equal(r.externalId, 'urn:li:share:77');
  const post = f.calls.find((c) => c.url.endsWith('/rest/posts'));
  const body = JSON.parse(post.body);
  assert.equal(body.author, 'urn:li:organization:111');
  assert.equal(body.content.media.id, 'urn:li:image:9');
  assert.equal(body.commentary, 'Panel news \\(ISO\\)');
  assert.ok(post.headers['LinkedIn-Version']);
  assert.equal(escapeLi('#tag @x'), '\\#tag \\@x');
});

test('Meta: page discovery, Facebook link post, Instagram carousel with readiness polling', async () => {
  const d = fakeFetch({ '/me/accounts': { json: { data: [{ id: 'P1', name: 'Turn2Opinion', access_token: 'PT', instagram_business_account: { id: 'IG1', username: 'turn2opinion' } }] } } });
  const acc = await discoverMetaAccounts('UT', d);
  assert.deepEqual(acc.map((a) => a.platform), ['facebook', 'instagram']);
  const f = fakeFetch({ '/P1/feed': { json: { id: 'P1_5' } } });
  assert.equal((await new FacebookConnector({ pageToken: 'PT', fetchImpl: f }).publish({ accountExternalId: 'P1', caption: 'Hi', link: 'https://turn2opinion.com' })).externalId, 'P1_5');
  assert.equal(JSON.parse(f.calls[0].body).link, 'https://turn2opinion.com');
  let n = 0;
  const g = fakeFetch({
    content_publishing_limit: { json: { data: [{ quota_usage: 3, config: { quota_total: 100 } }] } },
    '/IG1/media_publish': { json: { id: 'M9' } },
    '/IG1/media': () => ({ json: { id: `C${++n}` } }),
    'fields=status_code': { json: { status_code: 'FINISHED' } },
  });
  const ig = new InstagramConnector({ pageToken: 'PT', fetchImpl: g, pollMs: 1 });
  assert.equal((await ig.publish({ accountExternalId: 'IG1', caption: 'Carousel', media: [{ type: 'image', url: 'https://m/a.jpg' }, { type: 'image', url: 'https://m/b.jpg' }] })).externalId, 'M9');
  const carousel = g.calls.filter((c) => c.url.includes('/IG1/media?')).map((c) => JSON.parse(c.body));
  assert.equal(carousel.at(-1).media_type, 'CAROUSEL');
  assert.equal(carousel.at(-1).children, 'C1,C2');
  const full = fakeFetch({ content_publishing_limit: { json: { data: [{ quota_usage: 100, config: { quota_total: 100 } }] } } });
  await assert.rejects(new InstagramConnector({ pageToken: 'PT', fetchImpl: full }).publish({ accountExternalId: 'IG1', media: [{ type: 'image', url: 'u' }] }), (e) => e.code === 'quota' && e.retryable);
});

test('Pinterest, X spend gate, YouTube resumable upload, custom website', async () => {
  const p = fakeFetch({ '/v5/pins': { json: { id: 'PIN1' } } });
  await new PinterestConnector({ accessToken: 'T', fetchImpl: p }).publish({ boardId: 'B', title: 'T', caption: 'D', link: 'https://x', media: [{ type: 'image', url: 'https://m/i.jpg' }] });
  assert.equal(JSON.parse(p.calls[0].body).media_source.source_type, 'image_url');
  await assert.rejects(new XConnector({ accessToken: 'T', fetchImpl: p }).publish({ caption: 'x' }), (e) => e.code === 'paid_not_approved');
  const y = fakeFetch({ 'uploadType=resumable': { headers: { location: 'https://upload.yt/session1' } }, 'upload.yt/session1': { json: { id: 'VID' } } });
  const r = await new YouTubeConnector({ accessToken: 'T', fetchImpl: y, loadMedia: async () => Buffer.alloc(10) }).publish({ title: 'Patient voice', caption: 'desc', media: [{ type: 'video' }] });
  assert.equal(r.url, 'https://www.youtube.com/watch?v=VID');
  assert.equal(y.calls[0].headers['X-Upload-Content-Length'], '10');
  const c = fakeFetch({ '/sampbuzz/v1/content': { json: { id: 42, url: 'https://frequentresearch.com/news/x' } } });
  const out = await new CustomSiteConnector({ apiBase: 'https://frequentresearch.com/api', apiKey: 'K', fetchImpl: c }).publish({ title: 'News', caption: '<p>x</p>', idempotencyKey: 'k1' });
  assert.equal(out.externalId, '42');
  assert.equal(c.calls[0].headers['Idempotency-Key'], 'k1');
});

test('OAuth: authorize URLs, PKCE, code exchange', async () => {
  const env = { LINKEDIN_CLIENT_ID: 'li', LINKEDIN_CLIENT_SECRET: 's', X_CLIENT_ID: 'xid', X_CLIENT_SECRET: 'xs' };
  const u = new URL(authorizeUrl('linkedin', { redirectUri: 'https://buzz/cb', state: 'S', env }));
  assert.equal(u.searchParams.get('client_id'), 'li');
  assert.match(u.searchParams.get('scope'), /w_organization_social/);
  const pk = pkcePair();
  const x = new URL(authorizeUrl('x', { redirectUri: 'https://buzz/cb', state: 'S', codeChallenge: pk.challenge, env }));
  assert.equal(x.searchParams.get('code_challenge_method'), 'S256');
  assert.throws(() => authorizeUrl('pinterest', { redirectUri: 'r', state: 's', env }), /not configured/);
  const f = fakeFetch({ 'linkedin.com/oauth/v2/accessToken': { json: { access_token: 'AT', expires_in: 3600 } } });
  const t = await exchangeCode('linkedin', { code: 'C', redirectUri: 'https://buzz/cb', fetchImpl: f, env });
  assert.equal(t.accessToken, 'AT');
  assert.match(f.calls[0].body, /client_secret=s/);
});

test('analytics: follower growth, period comparison, no cross-platform summing', () => {
  const s = (date, platform, id, m) => ({ date, platform, socialAccountId: id, metrics: m });
  const snaps = [s('2026-10-05', 'linkedin', 'a', { followers: 900 }), s('2026-11-04', 'linkedin', 'a', { followers: 1000, impressions: 50 }), s('2026-11-27', 'linkedin', 'a', { followers: 1100 }), s('2026-12-03', 'linkedin', 'a', { followers: 1190 }), s('2026-12-04', 'linkedin', 'a', { followers: 1200, impressions: 100 }), s('2026-12-04', 'facebook', 'b', { followers: 500, impressions: 900 })];
  const g = followerGrowth(snaps, { today: '2026-12-04' });
  const li = g.rows.find((r) => r.platform === 'linkedin');
  assert.deepEqual([li.today, li.yesterday, li.weekly, li.monthly, li.monthlyPct], [1200, 1190, 100, 200, 20]);
  assert.equal(g.totalFollowers, 1700);
  const cmp = comparePeriods(snaps, { from: '2026-12-01', to: '2026-12-04' }, { from: '2026-11-01', to: '2026-11-30' });
  const liImp = cmp.find((c) => c.platform === 'linkedin').metrics.find((m) => m.metric === 'impressions');
  assert.deepEqual([liImp.current, liImp.previous, liImp.changePct], [100, 50, 100]);
  assert.equal(cmp.find((c) => c.platform === 'facebook').metrics[0].previous, null);
  assert.equal(engagementRate({ impressions: 1000, likes: 30, comments: 20 }), 0.05);
  assert.equal(engagementRate({ likes: 3 }), null);
});

test('creative evaluation follows the brief\'s rules and objectives', () => {
  const A = { impressions: 10000, engagement: 500, clicks: 80, conversions: 2 };
  const B = { impressions: 8000, engagement: 800, clicks: 250, conversions: 50 };
  assert.ok(evaluateCreative(A).suggestions.some((s) => s.code === 'low_ctr'));
  assert.ok(evaluateCreative({ impressions: 10000, engagement: 900, clicks: 400, conversions: 4 }).suggestions.some((s) => s.code === 'engagement_no_conversion'));
  assert.ok(evaluateCreative({ impressions: 100 }).suggestions.some((s) => s.code === 'low_impressions'));
  assert.ok(evaluateCreative({ impressions: 5000, clicks: 300, registrationsStarted: 200, registrationsCompleted: 20 }).suggestions.some((s) => s.code === 'registration_dropoff'));
  assert.ok(evaluateCreative({ impressions: 5000, clicks: 100, countries: { IN: 70, US: 30 } }).suggestions.some((s) => s.code === 'country_strength'));
  assert.equal(compareCreatives(A, B, 'traffic').winner, 'B');
  assert.equal(compareCreatives(A, B, 'awareness').winner, 'A');
});

test('automation engine: conditions, actions, delay pause/resume, approval', async () => {
  const wf = { enabled: true, trigger: { event: 'publish_failed' }, steps: [
    { kind: 'action', params: { type: 'record_error' } },
    { kind: 'condition', params: { field: 'event.platform', op: 'neq', value: 'x' } },
    { kind: 'delay', params: { ms: 120000 } },
    { kind: 'action', params: { type: 'retry_publish' } },
    { kind: 'approval', params: { level: 'manager' } },
    { kind: 'action', params: { type: 'notify' } },
  ] };
  assert.deepEqual(validateWorkflow(wf), []);
  const done = [];
  const exec = async (t) => { done.push(t); return { [t]: true }; };
  const r1 = await runWorkflow({ workflow: wf, event: { type: 'publish_failed', platform: 'linkedin' } }, exec);
  assert.equal(r1.status, 'waiting'); assert.equal(r1.delayMs, 120000);
  const r2 = await runWorkflow({ workflow: wf, event: { type: 'publish_failed', platform: 'linkedin' }, startAt: r1.resumeAt, context: r1.context }, exec);
  assert.equal(r2.status, 'awaiting_approval');
  const r3 = await runWorkflow({ workflow: wf, event: { type: 'publish_failed' }, startAt: r2.resumeAt, context: r2.context }, exec);
  assert.equal(r3.status, 'completed');
  assert.deepEqual(done, ['record_error', 'retry_publish', 'notify']);
  assert.equal((await runWorkflow({ workflow: wf, event: { type: 'publish_failed', platform: 'x' } }, exec)).status, 'stopped');
  assert.equal((await runWorkflow({ workflow: { ...wf, enabled: false }, event: { type: 'publish_failed' } }, exec)).status, 'skipped');
  assert.ok(validateWorkflow({ trigger: { event: 'nope' }, steps: [{ kind: 'action', params: { type: 'hack' } }] }).length === 2);
});

test('reports render to CSV, Excel and PDF', async () => {
  const report = { title: 'Weekly Marketing Report', organization: 'Frequent Research', period: periodFor('weekly', new Date('2026-12-04T00:00:00Z')), sections: [{ title: 'Platform performance', columns: ['Platform', 'Impressions'], rows: [['linkedin', 1200], ['instagram', null]] }], suggestions: ['Review the call-to-action, "now".'] };
  assert.deepEqual(report.period, { from: '2026-11-27', to: '2026-12-03' });
  const csv = toCsv(report);
  assert.match(csv, /instagram,n\/a/);
  assert.match(csv, /"Review the call-to-action, ""now""\."/);
  const x = await toXlsx(report);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x);
  assert.equal(wb.getWorksheet('Platform performance').getCell('B2').value, 1200);
  const pdf = await toPdf(report);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 1000);
});

test('templates apply only the selected organization\'s branding', () => {
  const t = { body: '{{caption}}\n\n{{link}}\n{{hashtags}} — {{org}}' };
  const out = applyTemplate(t, { caption: 'New study', link: 'https://go/r/a', org: { name: 'MyHealthOpinions', branding: { hashtags: ['#HealthcareResearch'] } } });
  assert.equal(out, 'New study\n\nhttps://go/r/a\n#HealthcareResearch — MyHealthOpinions');
});

import { WhatsAppConnector } from '../src/connectors/whatsapp.js';
import { tokenAlerts, memberPerformance } from '../src/lib/alerts.js';

test('WhatsApp: spend gate, opt-in only, template payload', async () => {
  const f = fakeFetch({ '/PN1/messages': { json: { messages: [{ id: 'wamid' }] } } });
  await assert.rejects(new WhatsAppConnector({ accessToken: 'T', phoneNumberId: 'PN1', fetchImpl: f }).publish({ templateName: 't', recipients: [] }), (e) => e.code === 'paid_not_approved');
  const wa = new WhatsAppConnector({ accessToken: 'T', phoneNumberId: 'PN1', approvedSpend: true, fetchImpl: f, pauseMs: 0 });
  const r = await wa.publish({ templateName: 'panel_invite', language: 'en', variables: ['Kunal'], recipients: [
    { phone: '+919810459700', optInAt: new Date() }, { phone: '+14155550100', optInAt: new Date(), optedOutAt: new Date() }, { phone: '+911234', optInAt: new Date() }, { phone: '+447700900123' } ] });
  assert.deepEqual(r.delivery, { sent: 1, failed: 0, skipped: 3, errors: [] });
  const body = JSON.parse(f.calls[0].body);
  assert.equal(body.to, '919810459700');
  assert.equal(body.template.name, 'panel_invite');
  assert.equal(body.template.components[0].parameters[0].text, 'Kunal');
});

test('token-expiry alerts remind on chosen days only; member performance', () => {
  const now = new Date('2026-12-05T00:00:00Z');
  const exp = (d) => new Date(now.getTime() + d * 864e5 + 3600e3);
  const a = tokenAlerts([{ _id: 1, status: 'connected', tokenExpiresAt: exp(14) }, { _id: 2, status: 'connected', tokenExpiresAt: exp(10) }, { _id: 3, status: 'connected', tokenExpiresAt: exp(-2) }, { _id: 4, status: 'needs_reauth', tokenExpiresAt: exp(-2) }, { _id: 5, status: 'connected' }], now);
  assert.deepEqual(a.map((x) => [x.accountId, x.kind]), [['1', 'expiring'], ['3', 'expired']]);
  const p = memberPerformance([{ userId: 'u1', action: 'content.create', at: '2026-12-01' }, { userId: 'u1', action: 'content.publish_now', at: '2026-12-02' }, { userId: 'u2', action: 'content.approved', at: '2026-12-03' }]);
  assert.equal(p[0].userId, 'u1'); assert.equal(p[0].created, 1); assert.equal(p[0].scheduled, 1); assert.equal(p[1].approved, 1);
});
