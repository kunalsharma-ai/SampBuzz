// Local demo of the ad server + site script, with no MongoDB, Redis or SampGuard needed.
//   npm run ads:demo            → open http://localhost:4600/demo
// It seeds one website, a client campaign, a house campaign and a placement that uses a header
// banner, an in-content native ad, a sticky bar and a popup video with "skip after 5 s".
// All data is in memory and disappears when the process stops.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import express from 'express';
import { createApp } from '../src/app.js';
import { createMemoryRepo } from '../src/repo/memory.js';
import { createMemoryAdsStore } from '../src/ads/store.js';
import { adsRouters } from '../src/routes/ads.js';

const PORT = Number(process.env.PORT || 4600), ORIGIN = `http://localhost:${PORT}`;
const assets = fs.mkdtempSync(path.join(os.tmpdir(), 'sbads-demo-'));
const svg = (w, h, a, b, title, sub, cta) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><text x="${h > 120 ? 24 : 16}" y="${h > 120 ? h / 2 - 6 : h / 2 + 7}" font-family="Arial" font-weight="800" font-size="${Math.min(36, h / 3.2)}" fill="#fff">${title}</text>${h > 120 ? `<text x="24" y="${h / 2 + 30}" font-family="Arial" font-size="18" fill="#fff" opacity=".9">${sub}</text>` : ''}<rect x="${w - 150}" y="${h / 2 - 18}" width="130" height="36" rx="18" fill="#fff"/><text x="${w - 85}" y="${h / 2 + 6}" text-anchor="middle" font-family="Arial" font-weight="700" font-size="15" fill="#0f172a">${cta}</text></svg>`;
fs.writeFileSync(path.join(assets, 'banner.svg'), svg(970, 90, '#ea580c', '#f59e0b', 'Year-End Sale · up to 60% off', '', 'Shop now'));
fs.writeFileSync(path.join(assets, 'native.svg'), svg(400, 400, '#7c3aed', '#ec4899', 'Gift guide', '', 'Read'));
fs.writeFileSync(path.join(assets, 'sticky.svg'), svg(728, 90, '#0891b2', '#2563eb', 'Earn double points this week', '', 'Take a survey'));
let hasVideo = false;
try { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-t', '12', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', path.join(assets, 'video.mp4')]); hasVideo = true; } catch { /* no ffmpeg: popup uses an image */ }

const store = createMemoryAdsStore({
  websites: [{ _id: 'site1', workspaceId: 'w1', organizationId: 'o1', url: ORIGIN, trackingKey: 'trk_demo_site', adsEnabled: true, adsSecret: 'demo-secret' }],
  advertisers: [{ _id: 'adv1', workspaceId: 'w1', name: 'UrbanKart', walletMicros: 5_000_000_000, status: 'active' }, { _id: 'adv2', workspaceId: 'w1', name: 'GiftCo', walletMicros: 5_000_000_000, status: 'active' }, { _id: 'house', workspaceId: 'w1', name: 'Turn2Opinion', house: true, status: 'active' }],
  creatives: [
    { _id: 'cr1', workspaceId: 'w1', advertiserId: 'adv1', type: 'banner', assetUrl: `${ORIGIN}/demo-assets/banner.svg`, width: 970, height: 90, clickUrl: 'https://example.com/sale', status: 'approved', headline: 'Year-End Sale' },
    { _id: 'cr2', workspaceId: 'w1', advertiserId: 'adv2', type: 'native', assetUrl: `${ORIGIN}/demo-assets/native.svg`, headline: 'The 2027 gift guide', body: 'Sponsored picks for everyone on your list.', cta: 'Read more', clickUrl: 'https://example.com/gifts', status: 'approved' },
    { _id: 'cr3', workspaceId: 'w1', advertiserId: 'house', type: 'banner', assetUrl: `${ORIGIN}/demo-assets/sticky.svg`, width: 728, height: 90, clickUrl: 'https://example.com/survey', status: 'approved' },
    { _id: 'cr4', workspaceId: 'w1', advertiserId: 'house', type: hasVideo ? 'video' : 'image', assetUrl: `${ORIGIN}/demo-assets/${hasVideo ? 'video.mp4' : 'native.svg'}`, durationSec: 12, clickUrl: 'https://example.com/survey', status: 'approved' },
  ],
  campaigns: [
    { _id: 'k1', workspaceId: 'w1', advertiserId: 'adv1', name: 'Year-end sale', model: 'CPM', rate: 200, priority: 'standard', status: 'live', creativeIds: ['cr1'], targeting: { zones: ['hbanner'], freqCapPerDay: 100 }, delivered: { impressions: 0, clicks: 0, completes: 0 }, spentMicros: 0 },
    { _id: 'k2', workspaceId: 'w1', advertiserId: 'adv2', name: 'Gift guide', model: 'CPC', rate: 9, priority: 'standard', status: 'live', creativeIds: ['cr2'], targeting: { zones: ['inline1'], freqCapPerDay: 100 }, delivered: { impressions: 0, clicks: 0, completes: 0 }, spentMicros: 0 },
  ],
  placements: [{ _id: 'p1', workspaceId: 'w1', websiteId: 'site1', page: '*', maxAds: 4, active: true, zones: { hbanner: {}, inline1: {}, sticky: { fallbackCreativeIds: ['cr3'] }, popup: { skip: { mode: 'after', sec: 5 }, delaySec: 2, fallbackCreativeIds: ['cr4'] } } }],
});
const config = { trackingSecret: process.env.TRACKING_SECRET || 'demo-only-secret-demo-only-secret-0000', publicBaseUrl: ORIGIN, appBaseUrl: ORIGIN };
const ads = adsRouters({ config, store, storageDir: assets });
const app = createApp({ config, repo: createMemoryRepo(), verifyToken: async () => { throw new Error('no auth in demo'); }, resolveUser: async () => null, extra: { public: [ads.pub] } });
const demo = express.Router();
demo.use('/demo-assets', express.static(assets));
demo.get('/demo', (_req, res) => res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SampBuzz ads demo</title>
<style>body{margin:0;font:16px/1.6 system-ui,sans-serif;color:#0f172a;background:#f8fafc}header{background:#0f172a;color:#fff;padding:14px 20px;font-weight:800}main{max-width:1000px;margin:0 auto;padding:20px}section{background:#fff;border-radius:12px;padding:20px;margin:16px 0}.stats{font:13px ui-monospace,monospace;background:#0f172a;color:#a7f3d0;padding:12px;border-radius:10px;white-space:pre}</style></head>
<body><header>Turn2Opinion — demo page</header><div data-sampbuzz-zone="hbanner" style="max-width:1000px;margin:12px auto"></div>
<main><section><h1>Your opinion is worth more</h1><p>This page loads the real SampBuzz ad script. The header banner, the in-content native ad, the sticky bar and the popup video (skippable after 5 seconds) all come from the ad server.</p></section>
<div data-sampbuzz-zone="inline1"></div><section><h2>Live counters</h2><div class="stats" id="stats">loading…</div></section><section style="height:900px"><p>Scroll to see viewability in action.</p></section></main>
<script async src="/api/v1/ads/sb-ads.js" data-key="trk_demo_site"></script>
<script>setInterval(function(){fetch('/demo/stats').then(r=>r.json()).then(s=>{document.getElementById('stats').textContent=JSON.stringify(s,null,2)})},1500)</script></body></html>`));
demo.get('/demo/stats', (_req, res) => res.json({ campaigns: store.db.campaigns.map((c) => ({ name: c.name, model: c.model, delivered: c.delivered, spentRupees: c.spentMicros / 1e6 })), wallets: store.db.advertisers.filter((a) => !a.house).map((a) => ({ name: a.name, walletRupees: a.walletMicros / 1e6 })), daily: store.db.daily.map((d) => ({ zone: d.zone, impressions: d.impressions || 0, views: d.views || 0, clicks: d.clicks || 0, q25: d.q25 || 0, q50: d.q50 || 0, completes: d.completes || 0, skips: d.skips || 0, closes: d.closes || 0 })) }));
const outer = express();
outer.use(demo);
outer.use(app);
outer.listen(PORT, () => console.log(`SampBuzz ads demo on ${ORIGIN}/demo`));
