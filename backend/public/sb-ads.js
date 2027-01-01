/*! SampBuzz ads — first-party ad slots for your own websites and tools.
 * <script async src="https://buzz.example.com/api/v1/ads/sb-ads.js" data-key="SITE_KEY"></script>
 * In-page slots: <div data-sampbuzz-zone="inline1"></div>  (topbar, hbanner, hero, inline1, inline2, sideL, sideR, footer)
 * Overlays (sticky, corner, popup, inter) are added automatically when the page's placement uses them.
 * Optional: data-member="<signed member token from your server>" enables audience campaigns for logged-in members.
 * An impression counts only when at least half the ad is on screen for one second. */
(function () {
  'use strict';
  var me = document.currentScript || document.querySelector('script[data-key][src*="sb-ads.js"]');
  if (!me || window.__sbAds) return;
  window.__sbAds = 1;
  var KEY = me.getAttribute('data-key'), API = new URL(me.src).origin + '/api/v1/ads', MEMBER = me.getAttribute('data-member') || '';
  if (!KEY || document.documentElement.hasAttribute('data-sampbuzz-off')) return;
  var doc = document, IN_PAGE = ['topbar', 'hbanner', 'hero', 'inline1', 'inline2', 'sideL', 'sideR', 'footer'];

  var css = '.sbad{position:relative;box-sizing:border-box;font:14px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f172a;overflow:hidden;border-radius:10px;background:#f1f5f9}' +
    '.sbad *{box-sizing:border-box}.sbad a{color:inherit;text-decoration:none;display:block}.sbad img,.sbad video{display:block;width:100%;height:auto;border:0}' +
    '.sbad-lbl{position:absolute;top:6px;left:6px;z-index:3;background:rgba(0,0,0,.62);color:#fff;font:700 10px/1 system-ui,sans-serif;padding:3px 6px;border-radius:4px;letter-spacing:.02em}' +
    '.sbad-x{position:absolute;top:6px;right:6px;z-index:4;width:28px;height:28px;border-radius:50%;border:0;background:rgba(0,0,0,.65);color:#fff;font:700 16px/1 system-ui,sans-serif;cursor:pointer}' +
    '.sbad-x:focus-visible,.sbad-skip:focus-visible{outline:3px solid #facc15;outline-offset:2px}' +
    '.sbad-nat{display:grid;grid-template-columns:120px 1fr;gap:12px;align-items:center;padding:10px;background:#fff;border:1px solid #e2e8f0}' +
    '.sbad-nat img{border-radius:8px;aspect-ratio:1;object-fit:cover}.sbad-nat b{display:block;font-size:15px}.sbad-nat span{color:#475569;font-size:13px}' +
    '.sbad-cta{display:inline-block;margin-top:6px;background:#2563eb;color:#fff;border-radius:99px;padding:6px 12px;font-weight:700;font-size:12px}' +
    '.sbad-vid{position:relative;background:#000}.sbad-vid video{aspect-ratio:16/9;object-fit:cover}' +
    '.sbad-bar{position:absolute;left:0;right:0;bottom:0;height:4px;background:rgba(255,255,255,.25)}.sbad-bar i{display:block;height:100%;width:0;background:#facc15}' +
    '.sbad-tm{position:absolute;left:8px;bottom:12px;z-index:3;background:rgba(0,0,0,.65);color:#fff;font:700 11px system-ui,sans-serif;padding:3px 7px;border-radius:5px}' +
    '.sbad-skip{position:absolute;right:8px;bottom:12px;z-index:3;background:rgba(0,0,0,.75);color:#fff;border:1px solid rgba(255,255,255,.5);font:700 12px system-ui,sans-serif;padding:8px 12px;border-radius:6px;cursor:default}' +
    '.sbad-skip.go{cursor:pointer;background:#fff;color:#0f172a}' +
    '.sbad-sticky{position:fixed;left:0;right:0;bottom:0;z-index:2147483000;border-radius:0;box-shadow:0 -6px 20px rgba(0,0,0,.15);max-height:120px}' +
    '.sbad-sticky img{max-height:110px;width:100%;object-fit:contain;margin:auto}' +
    '.sbad-corner{position:fixed;right:16px;bottom:16px;z-index:2147483001;width:min(320px,70vw);box-shadow:0 14px 40px rgba(0,0,0,.35)}' +
    '.sbad-ov{position:fixed;inset:0;z-index:2147483002;background:rgba(15,23,42,.78);display:flex;align-items:center;justify-content:center;padding:16px}' +
    '.sbad-ov .sbad{width:min(640px,100%);box-shadow:0 20px 60px rgba(0,0,0,.5)}.sbad-inter .sbad{width:min(900px,100%)}' +
    '@media (prefers-reduced-motion:reduce){.sbad *{transition:none!important;animation:none!important}}';
  var st = doc.createElement('style'); st.textContent = css; doc.head.appendChild(st);

  function beacon(token, e) {
    var body = JSON.stringify({ t: token, e: e });
    try { if (navigator.sendBeacon && navigator.sendBeacon(API + '/e', new Blob([body], { type: 'text/plain' }))) return; } catch (x) {}
    try { fetch(API + '/e', { method: 'POST', body: body, keepalive: true, mode: 'cors', credentials: 'omit', headers: { 'Content-Type': 'text/plain' } }); } catch (x) {}
  }
  function el(tag, cls, attrs) { var n = doc.createElement(tag); if (cls) n.className = cls; if (attrs) for (var k in attrs) n.setAttribute(k, attrs[k]); return n; }
  function text(n, s) { n.textContent = s || ''; return n; }
  function link(ad, child) { if (!ad.click) return child; var a = el('a', '', { href: ad.click, target: '_blank', rel: 'sponsored noopener' }); a.appendChild(child); return a; }

  // Viewability: ≥50% visible for ≥1s → 'imp' (billable) and 'view'.
  function watch(node, ad) {
    if (!('IntersectionObserver' in window)) { beacon(ad.token, 'imp'); return; }
    var timer = null, done = false;
    var io = new IntersectionObserver(function (en) {
      en.forEach(function (x) {
        if (done) return;
        if (x.intersectionRatio >= 0.5) { if (!timer) timer = setTimeout(function () { done = true; beacon(ad.token, 'imp'); beacon(ad.token, 'view'); io.disconnect(); }, 1000); }
        else if (timer) { clearTimeout(timer); timer = null; }
      });
    }, { threshold: [0, 0.5, 1] });
    io.observe(node);
  }

  // Video with skip rules: none (no skip, closes at end), after (skip after N s), full (close after it ends), any (close at once).
  function video(ad, onEnd) {
    var box = el('div', 'sbad-vid');
    var v = el('video', '', { muted: '', playsinline: '', autoplay: '', preload: 'metadata', 'aria-label': 'Advertisement video' });
    v.muted = true; v.src = ad.src; box.appendChild(link(ad, v));
    var tm = el('span', 'sbad-tm'), bar = el('div', 'sbad-bar'), fill = el('i'); bar.appendChild(fill);
    var sk = el('button', 'sbad-skip', { type: 'button', 'aria-live': 'polite' }), mode = ad.skip && ad.skip.mode || 'any', sec = ad.skip && ad.skip.sec || 5;
    box.appendChild(tm); box.appendChild(bar);
    if (mode === 'after') box.appendChild(sk);
    var q = {}, ended = false;
    function finish(reason) { if (ended) return; ended = true; v.pause(); onEnd && onEnd(reason); }
    v.addEventListener('timeupdate', function () {
      var d = v.duration || ad.duration || 15, t = v.currentTime, p = t / d;
      fill.style.width = Math.min(100, p * 100) + '%';
      text(tm, (mode === 'none' || mode === 'full' ? 'Ad ends in ' : '') + Math.max(0, Math.ceil(d - t)) + 's');
      [['q25', .25], ['q50', .5], ['q75', .75]].forEach(function (k) { if (!q[k[0]] && p >= k[1]) { q[k[0]] = 1; beacon(ad.token, k[0]); } });
      if (mode === 'after') {
        var left = Math.ceil(sec - t);
        if (left > 0) { text(sk, 'Skip in ' + left); sk.classList.remove('go'); sk.disabled = true; }
        else { text(sk, 'Skip ad ›'); sk.classList.add('go'); sk.disabled = false; }
      }
    });
    v.addEventListener('ended', function () { beacon(ad.token, 'complete'); finish('complete'); });
    sk.addEventListener('click', function () { if (!sk.disabled) { beacon(ad.token, 'skip'); finish('skip'); } });
    v.play && v.play().catch(function () {});
    return { node: box, video: v, finish: finish, mode: mode };
  }

  function creative(ad, opts) {
    opts = opts || {};
    var wrap = el('div', 'sbad sbad-' + ad.type, { 'data-zone': ad.zone, role: 'complementary', 'aria-label': 'Advertisement' + (ad.advertiser ? ' from ' + ad.advertiser : '') });
    if (ad.label) wrap.appendChild(text(el('span', 'sbad-lbl'), 'Ad' + (ad.advertiser ? ' · ' + ad.advertiser : '')));
    var v = null;
    if (ad.type === 'video') { v = video(ad, opts.onEnd); wrap.appendChild(v.node); }
    else if (ad.type === 'native') {
      var n = el('div', 'sbad-nat');
      if (ad.src) n.appendChild(el('img', '', { src: ad.src, alt: '', loading: 'lazy' }));
      var t = el('div'); t.appendChild(text(el('b'), ad.headline)); t.appendChild(text(el('span'), ad.body));
      if (ad.cta) t.appendChild(text(el('span', 'sbad-cta'), ad.cta));
      n.appendChild(t); wrap.appendChild(link(ad, n));
    } else if (ad.type === 'html5') {
      var f = el('iframe', '', { src: ad.src, sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox', loading: 'lazy', title: 'Advertisement', style: 'width:100%;border:0;aspect-ratio:' + (ad.width || 300) + '/' + (ad.height || 250) });
      wrap.appendChild(f);
    } else {
      wrap.appendChild(link(ad, el('img', '', { src: ad.src, alt: ad.headline || 'Advertisement', width: ad.width || '', height: ad.height || '', loading: 'lazy' })));
    }
    return { node: wrap, video: v };
  }

  function closeBtn(ad, onClose) {
    var x = el('button', 'sbad-x', { type: 'button', 'aria-label': 'Close ad' }); x.textContent = '×';
    x.addEventListener('click', function () { beacon(ad.token, 'close'); onClose(); });
    return x;
  }

  function placeInline(ad) {
    var slot = doc.querySelector('[data-sampbuzz-zone="' + ad.zone + '"]:not([data-sb-filled])');
    if (!slot) return;
    slot.setAttribute('data-sb-filled', '1');
    var c = creative(ad);
    slot.appendChild(c.node); watch(c.node, ad);
  }

  function placeOverlay(ad) {
    var show = function () {
      if (ad.zone === 'sticky' || ad.zone === 'corner') {
        var c = creative(ad, { onEnd: function () { if (c.video && c.video.mode !== 'after') remove(); } });
        c.node.classList.add(ad.zone === 'sticky' ? 'sbad-sticky' : 'sbad-corner');
        var remove = function () { c.node.remove(); };
        c.node.appendChild(closeBtn(ad, remove));
        doc.body.appendChild(c.node); watch(c.node, ad);
        return;
      }
      // popup / interstitial: modal with skip rules
      var ov = el('div', 'sbad-ov' + (ad.zone === 'inter' ? ' sbad-inter' : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Advertisement' });
      var last = doc.activeElement, mode = ad.skip && ad.skip.mode || 'any';
      var close = function () { ov.remove(); doc.removeEventListener('keydown', esc); if (last && last.focus) last.focus(); };
      var canClose = mode === 'any';
      var c = creative(ad, { onEnd: function () { close(); } });
      var x = closeBtn(ad, close);
      function esc(e) { if (e.key === 'Escape' && canClose) { beacon(ad.token, 'close'); close(); } }
      if (ad.type !== 'video') {
        // Image ads: 'none' auto-closes after the hold time; 'after' shows × after N s; 'full' shows × after the hold time.
        var wait = mode === 'after' ? (ad.skip.sec || 5) : mode === 'any' ? 0 : ad.hold || 8;
        if (mode === 'none') setTimeout(close, (ad.hold || 8) * 1000);
        else if (wait) setTimeout(function () { canClose = true; c.node.appendChild(x); x.focus(); }, wait * 1000);
        else c.node.appendChild(x);
      } else if (mode === 'any') c.node.appendChild(x);
      else if (mode === 'after') setTimeout(function () { canClose = true; }, (ad.skip.sec || 5) * 1000);
      ov.appendChild(c.node); doc.body.appendChild(ov); doc.addEventListener('keydown', esc);
      (c.node.querySelector('button,a') || ov).focus && (c.node.querySelector('button,a') || ov).focus({ preventScroll: true });
      watch(c.node, ad);
    };
    if (ad.delay) setTimeout(show, ad.delay * 1000); else show();
  }

  function run() {
    var zones = [].slice.call(doc.querySelectorAll('[data-sampbuzz-zone]')).map(function (n) { return n.getAttribute('data-sampbuzz-zone'); }).filter(function (z) { return IN_PAGE.indexOf(z) > -1; });
    var w = window.innerWidth, dev = w < 768 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop';
    var u = API + '/serve?k=' + encodeURIComponent(KEY) + '&p=' + encodeURIComponent(location.pathname) + '&z=' + encodeURIComponent(zones.join(',')) + '&d=' + dev + (MEMBER ? '&m=' + encodeURIComponent(MEMBER) : '');
    fetch(u, { mode: 'cors', credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : { ads: [] }; }).then(function (res) {
      (res.ads || []).forEach(function (ad) { try { ad.overlay ? placeOverlay(ad) : placeInline(ad); } catch (e) {} });
    }).catch(function () {});
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', run); else run();
})();
