// @ts-nocheck
// Premium layouts (Jan 2027): glass, neon, aurora mesh, typographic poster, product spotlight, countdown,
// photo collage and minimal luxury. Same contract as the core layouts: fn(k) → { bg, L }, re-flows to every size.
import { TPL, T, R, E, I, grad, fit, th, strip, vcenter, pill, brandT } from './engine';

const glowHead = (L, color) => L.map((l) => (l.rid === 'headline' ? { ...l, glow: color } : l));
const PREMIUM = [
  { id: 'glass', n: 'Glass card', isNew: true, cat: ['post', 'story', 'ad', 'pres'], fn(k) {
    const { W, H, u, P, m, pad } = k; const bg = grad(P.bg1, P.bg2, 160);
    if (m === 'wide' || m === 'tall') return strip(k, bg);
    const M = Math.max(W, H);
    const L = [E('b1', -W * 0.15, -H * 0.1, M * 0.7, M * 0.7, P.acc2, { op: 0.75, blur: u * 10 }), E('b2', W * 0.55, H * 0.5, M * 0.6, M * 0.6, P.acc, { op: 0.55, blur: u * 12 }), E('b3', W * 0.6, -H * 0.15, M * 0.4, M * 0.4, '#ffffff', { op: 0.25, blur: u * 8 })];
    const cw = m === 'la' ? W * 0.62 : W - pad * 2.2, cx = (W - cw) / 2, cy = m === 'po' ? H * 0.2 : H * 0.14, ch = H - cy * 2;
    L.push(R('glass', cx, cy, cw, ch, '#ffffff', { r: u * 6, op: 0.14 }), R('glassedge', cx, cy, cw, ch, 'none', { r: u * 6, stroke: '#ffffff', sw: Math.max(1, u * 0.35), op: 0.55 }));
    L.push(...pill(k, 'badge', k.C.badge, cx + pad * 0.7, cy + pad * 0.7, u * 2.4, '#ffffff', P.dark, { op: 0.95 }));
    L.push(...vcenter(k, cx + pad * 0.7, cw - pad * 1.4, { hs: u * (m === 'po' ? 11 : 10), hmax: 4, ss: u * 3.6, hc: '#ffffff', sc: '#ffffff', cf: '#ffffff', cc: P.dark }, cy + pad * 1.6, cy + ch - pad * 1.2));
    L.push(brandT(k, cx + pad * 0.7, cy + ch - pad * 0.6 - u * 3, cw - pad * 1.4, '#ffffff', 'left', u * 2.8));
    return { bg, L };
  } },
  { id: 'neon', n: 'Neon night', isNew: true, cat: ['post', 'story', 'ad'], fn(k) {
    const { W, H, u, P, C, m, pad } = k; const bg = grad('#05010f', '#1a0533', 160);
    if (m === 'wide' || m === 'tall') return strip(k, bg, { darkbg: true });
    const L = [];
    for (let i = 1; i < 10; i++) L.push(R('gv' + i, (W * i) / 10, H * 0.55, Math.max(1, u * 0.15), H * 0.45, P.acc2, { op: 0.18 }));
    for (let i = 0; i < 6; i++) L.push(R('gh' + i, 0, H * 0.55 + (H * 0.45 * i * i) / 25, W, Math.max(1, u * 0.15), P.acc2, { op: 0.22 }));
    L.push(E('sun', W * 0.5 - u * 22, H * 0.55 - u * 34, u * 44, u * 44, P.acc, { op: 0.55, blur: u * 6 }));
    const t = vcenter(k, pad, W - pad * 2, { hfont: 'Bebas Neue', hw: 400, up: 1, hs: u * (m === 'po' ? 17 : 15), hmax: 3, align: 'center', ss: u * 3.6, hc: '#ffffff', sc: P.acc2, sop: 1, cf: P.acc, cc: '#05010f' }, pad * 1.4, H * 0.62);
    L.push(...glowHead(t, P.acc2));
    L.push(T('tag', C.tag, pad, pad * 0.7, W - pad * 2, u * 2.4, { font: 'Space Grotesk', weight: 700, color: P.acc, align: 'center', ls: 0.35, glow: P.acc }));
    L.push(brandT(k, pad, H - pad - u * 3, W - pad * 2, '#ffffff', 'center', u * 3));
    return { bg, L };
  } },
  { id: 'mesh', n: 'Aurora mesh', isNew: true, cat: ['post', 'story', 'ad', 'pres', 'print'], fn(k) {
    const { W, H, u, P, m, pad } = k; const bg = P.dark;
    if (m === 'wide' || m === 'tall') return strip(k, grad(P.bg1, P.bg2, 90));
    const M = Math.max(W, H);
    const L = [E('m1', -W * 0.25, -H * 0.2, M * 0.8, M * 0.8, P.bg2, { op: 0.9, blur: u * 16 }), E('m2', W * 0.45, -H * 0.25, M * 0.7, M * 0.7, P.acc2, { op: 0.8, blur: u * 16 }), E('m3', W * 0.4, H * 0.55, M * 0.75, M * 0.75, P.acc, { op: 0.55, blur: u * 18 }), E('m4', -W * 0.3, H * 0.6, M * 0.6, M * 0.6, P.bg1, { op: 0.9, blur: u * 14 })];
    L.push(R('frame', pad * 0.5, pad * 0.5, W - pad, H - pad, 'none', { r: u * 4, stroke: '#ffffff', sw: Math.max(1, u * 0.25), op: 0.35 }));
    L.push(...vcenter(k, pad * 1.2, W - pad * 2.4, { hs: u * (m === 'po' ? 13 : 12), hmax: 4, align: 'center', ss: u * 3.8, hc: '#ffffff', sc: '#ffffff', cf: '#ffffff', cc: P.dark }, pad * 1.5, H - pad * 1.8));
    L.push(brandT(k, pad, H - pad * 1.2 - u * 3, W - pad * 2, '#ffffff', 'center', u * 3));
    return { bg, L };
  } },
  { id: 'poster', n: 'Type poster', isNew: true, cat: ['post', 'story', 'print', 'ad'], def: { headline: 'Speak up. Get paid.' }, fn(k) {
    const { W, H, u, P, C, m, pad } = k; const bg = P.acc;
    if (m === 'wide' || m === 'tall') return strip(k, P.acc, { ink: P.dark, cf: P.dark, cc: '#ffffff' });
    const hw = W - pad * 2;
    let hs = fit(C.headline, { font: 'Bebas Neue', weight: 400, w: hw, up: 1 }, u * (m === 'po' ? 30 : 26), 4);
    let Hh = T('headline', C.headline, pad, pad * 1.2, hw, hs, { font: 'Bebas Neue', weight: 400, color: P.dark, up: 1, lh: 0.9 });
    while (th(Hh) > H * 0.46 && hs > u * 6) { hs *= 0.92; Hh = { ...Hh, size: hs }; } // keep the headline above the band
    const S = T('sub', C.sub, pad, pad * 1.2 + th(Hh) + u * 2, hw * 0.8, u * 3.4, { font: k.F.b, weight: 600, color: P.dark, lh: 1.3 });
    const by = Math.max(S.y + th(S) + u * 5, H * 0.64);
    const L = [R('band', -W * 0.1, by, W * 1.2, u * 9, P.dark, { rot: -5 }), T('bandt', `${C.tag}  ·  ${C.tag}  ·  ${C.tag}`, -W * 0.1, by + u * 2.6, W * 1.2, fit(`${C.tag}  ·  ${C.tag}  ·  ${C.tag}`, { font: 'Bebas Neue', weight: 400, w: W * 1.15, ls: 0.2 }, u * 3.6, 1), { font: 'Bebas Neue', weight: 400, color: P.acc, align: 'center', ls: 0.2, rot: -5 }), Hh, S];
    const cs = u * 3.4, cw = cs * 9, chh = cs * 2.5; L.push(R('ctabg', pad, H - pad - chh, cw, chh, P.dark, { r: chh / 2 }), T('cta', C.cta, pad, H - pad - chh + (chh - cs) / 2, cw, cs, { font: k.F.b, weight: 700, color: '#ffffff', align: 'center', lh: 1 }));
    L.push(brandT(k, W * 0.5, H - pad - u * 3.2, W * 0.5 - pad, P.dark, 'right', u * 3));
    return { bg, L };
  } },
  { id: 'product', n: 'Product hero', isNew: true, cat: ['post', 'ad', 'story'], fn(k) {
    const { W, H, u, P, C, m, pad } = k; const bg = grad(P.soft, '#ffffff', 180);
    if (m === 'wide' || m === 'tall') return strip(k, grad(P.bg1, P.bg2, 90));
    const L = [];
    const la = m === 'la'; const d = la ? H * 0.62 : Math.min(W, H) * (m === 'po' ? 0.56 : 0.44); const px = la ? W * 0.62 - d / 2 + W * 0.1 : (W - d) / 2, py = la ? (H - d) / 2 : pad * 1.2;
    L.push(E('spot', px - d * 0.2, py - d * 0.2, d * 1.4, d * 1.4, P.acc2, { op: 0.45, blur: u * 10 }), E('ring', px - u * 2, py - u * 2, d + u * 4, d + u * 4, 'none', { stroke: P.bg2, sw: u * 0.6, op: 0.9 }), I('photo', px, py, d, d, { shape: 'circle' }));
    L.push(...pill(k, 'offer', C.offer, px + d * 0.78, py + d * 0.02, u * 3.4, P.acc, P.dark, { center: true }));
    if (la) L.push(...vcenter(k, pad, W * 0.44, { hs: u * 10, hmax: 3, ss: u * 3.4, hc: P.dark, sc: '#475569', sop: 1, cf: P.bg2, cc: '#ffffff' }, pad, H - pad));
    else L.push(...vcenter(k, pad, W - pad * 2, { hs: u * 8.5, hmax: 3, align: 'center', ss: u * 3.2, hc: P.dark, sc: '#475569', sop: 1, cf: P.bg2, cc: '#ffffff' }, py + d + u * 4, H - pad));
    L.push(brandT(k, pad, pad * 0.7, W * 0.5, P.bg2, 'left', u * 2.8));
    return { bg, L };
  } },
  { id: 'countdown', n: 'Countdown', isNew: true, cat: ['post', 'story', 'ad'], def: { headline: 'The big sale starts in' }, fn(k) {
    const { W, H, u, P, C, F, m, pad } = k; const bg = grad(P.bg1, P.dark, 160);
    if (m === 'wide' || m === 'tall') return strip(k, bg);
    const L = [E('glow', W * 0.2, H * 0.2, W * 0.8, W * 0.8, P.bg2, { op: 0.4, blur: u * 12 })];
    L.push(T('tag', C.tag, pad, pad, W - pad * 2, u * 2.6, { font: F.b, weight: 800, color: P.acc, align: 'center', ls: 0.25 }));
    const hs = fit(C.headline, { font: F.h, weight: F.hw, w: W - pad * 2 }, u * 9, 2); const Hh = T('headline', C.headline, pad, pad * 2, W - pad * 2, hs, { font: F.h, weight: F.hw, color: '#ffffff', align: 'center', lh: 1.05 }); L.push(Hh);
    const y = pad * 2 + th(Hh) + u * 6, n = 4, gap = u * 2.4, tw = (W - pad * 2 - gap * (n - 1)) / n, tH = tw * 1.15;
    [['05', 'DAYS'], ['12', 'HOURS'], ['30', 'MINS'], ['00', 'SECS']].forEach(([v, l], i) => { const x = pad + i * (tw + gap); L.push(R('tile' + i, x, y, tw, tH, '#ffffff', { r: u * 3, op: 0.12 }), R('tileedge' + i, x, y, tw, tH, 'none', { r: u * 3, stroke: '#ffffff', sw: Math.max(1, u * 0.2), op: 0.35 }), T('num' + i, v, x, y + tH * 0.14, tw, tw * 0.5, { font: F.h, weight: 800, color: '#ffffff', align: 'center', lh: 1 }), T('lbl' + i, l, x, y + tH * 0.72, tw, u * 2.2, { font: F.b, weight: 700, color: P.acc, align: 'center', ls: 0.15 })); });
    L.push(T('when', `${C.date} ${C.month} · ${C.time}`, pad, y + tH + u * 4, W - pad * 2, u * 3.2, { font: F.b, weight: 700, color: '#ffffff', align: 'center', op: 0.9 }));
    const cs = u * 3.4, cw = cs * 10, ch = cs * 2.5; L.push(R('ctabg', (W - cw) / 2, H - pad - ch - u * 4, cw, ch, P.acc, { r: ch / 2 }), T('cta', C.cta, (W - cw) / 2, H - pad - ch - u * 4 + (ch - cs) / 2, cw, cs, { font: F.b, weight: 700, color: P.dark, align: 'center', lh: 1 }));
    L.push(brandT(k, pad, H - pad - u * 2.6, W - pad * 2, '#ffffff', 'center', u * 2.6));
    return { bg, L };
  } },
  { id: 'collage', n: 'Photo collage', isNew: true, cat: ['post', 'story', 'pres'], fn(k) {
    const { W, H, u, P, C, F, m, pad } = k; const bg = P.soft;
    if (m === 'wide' || m === 'tall') return strip(k, grad(P.bg1, P.bg2, 90));
    const g = u * 1.6, top = g, band = H * (m === 'po' ? 0.34 : 0.36), ph = H - band - g * 2, L = [];
    if (m === 'la') { const bw = W * 0.5; L.push(I('photo', g, g, bw - g * 1.5, H - g * 2, { r: u * 2 }), I('photo2', bw + g * 0.5, g, W - bw - g * 1.5, (H - g * 3) / 2, { r: u * 2 }), I('photo3', bw + g * 0.5, g * 2 + (H - g * 3) / 2, W - bw - g * 1.5, (H - g * 3) / 2, { r: u * 2 })); L.push(R('band', bw + g * 0.5, H * 0.52, W - bw - g * 1.5, H * 0.48 - g, P.dark, { r: u * 2, op: 0.92 })); L.push(...vcenter(k, bw + pad * 0.7, W - bw - pad * 1.4, { hs: u * 7, hmax: 3, ss: u * 2.8, hc: '#ffffff', sc: '#ffffff', cf: P.acc, cc: P.dark }, H * 0.55, H - pad * 0.6)); return { bg, L }; }
    const bw = W * 0.58;
    L.push(I('photo', g, top, bw - g * 1.5, ph, { r: u * 2 }), I('photo2', bw + g * 0.5, top, W - bw - g * 1.5, (ph - g) / 2, { r: u * 2 }), I('photo3', bw + g * 0.5, top + (ph + g) / 2, W - bw - g * 1.5, (ph - g) / 2, { r: u * 2 }));
    L.push(R('band', g, H - band - g, W - g * 2, band, P.dark, { r: u * 2 }));
    L.push(...vcenter(k, pad, W - pad * 2, { hs: u * 7.5, hmax: 2, ss: u * 3, hc: '#ffffff', sc: '#ffffff', cf: P.acc, cc: P.dark }, H - band - g + pad * 0.6, H - g - pad * 0.6));
    L.push(...pill(k, 'badge', C.badge, pad * 0.6, pad * 0.6, u * 2.3, P.acc, P.dark));
    return { bg, L };
  } },
  { id: 'luxury', n: 'Minimal luxury', isNew: true, cat: ['post', 'story', 'print', 'ad', 'pres'], def: { headline: 'Opinions that shape what India buys next' }, fn(k) {
    const { W, H, u, C, m, pad } = k; const gold = '#d4af37', bg = grad('#0b0b0f', '#1c1917', 160);
    if (m === 'wide' || m === 'tall') return strip(k, bg, { ink: '#f5f5f4', cf: gold, cc: '#0b0b0f' });
    const L = [R('f1', pad * 0.5, pad * 0.5, W - pad, H - pad, 'none', { stroke: gold, sw: Math.max(1, u * 0.3) }), R('f2', pad * 0.75, pad * 0.75, W - pad * 1.5, H - pad * 1.5, 'none', { stroke: gold, sw: Math.max(1, u * 0.12), op: 0.6 })];
    L.push(T('tag', C.tag, pad, pad * 1.5, W - pad * 2, u * 2.2, { font: 'Inter', weight: 600, color: gold, align: 'center', ls: 0.45 }));
    const hs = fit(C.headline, { font: 'Playfair Display', weight: 700, w: W - pad * 3 }, u * (m === 'po' ? 10 : 9), 4);
    const Hh = T('headline', C.headline, pad * 1.5, 0, W - pad * 3, hs, { font: 'Playfair Display', weight: 700, color: '#f5f5f4', align: 'center', lh: 1.12 });
    const S = T('sub', C.sub, pad * 1.5, 0, W - pad * 3, u * 3.2, { font: 'Inter', weight: 400, color: '#d6d3d1', align: 'center', lh: 1.45 });
    const total = th(Hh) + u * 8 + th(S); const y0 = (H - total) / 2; Hh.y = y0; S.y = y0 + th(Hh) + u * 8;
    L.push(Hh, R('rule', W / 2 - u * 6, y0 + th(Hh) + u * 3.6, u * 12, Math.max(1, u * 0.3), gold), S);
    const cs = u * 2.8, cw = cs * 11, ch = cs * 2.6; L.push(R('ctabg', (W - cw) / 2, H - pad * 1.5 - ch - u * 3, cw, ch, 'none', { stroke: gold, sw: Math.max(1, u * 0.25) }), T('cta', String(C.cta).toUpperCase(), (W - cw) / 2, H - pad * 1.5 - ch - u * 3 + (ch - cs) / 2, cw, cs, { font: 'Inter', weight: 600, color: gold, align: 'center', ls: 0.2, lh: 1 }));
    L.push(brandT(k, pad, H - pad * 1.3 - u * 2.4, W - pad * 2, gold, 'center', u * 2.4));
    return { bg, L };
  } },
];
for (const t of [...PREMIUM].reverse()) if (!TPL.some((x) => x.id === t.id)) TPL.unshift(t); // premium first, in order
export const PREMIUM_IDS = PREMIUM.map((t) => t.id);
