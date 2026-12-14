/* SampBuzz first-party tracker (≈1 KB). No cookies, no personal data, respects DNT/GPC.
   <script defer src="https://buzz.example.com/sb.js" data-key="SITE_TRACKING_KEY"></script>
   Custom events: window.sampbuzz('Panel Registration Completed')  ·  forms: add data-sb-form="Contact Form Submitted" */
(function () {
  var s = document.currentScript, key = s && s.getAttribute('data-key'), api = s && new URL(s.src).origin + '/api/v1/collect';
  if (!key || navigator.doNotTrack === '1' || navigator.globalPrivacyControl) { window.sampbuzz = function () {}; return; }
  var q = new URLSearchParams(location.search), utm = {};
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (k) { if (q.get(k)) utm[k] = q.get(k).slice(0, 120); });
  try { if (Object.keys(utm).length) sessionStorage.setItem('sb_utm', JSON.stringify(utm)); else utm = JSON.parse(sessionStorage.getItem('sb_utm') || '{}'); } catch (e) {}
  function send(t, n) {
    var body = JSON.stringify({ k: key, t: t, n: n, p: location.pathname, r: document.referrer || undefined, u: utm });
    if (!(navigator.sendBeacon && navigator.sendBeacon(api, body))) fetch(api, { method: 'POST', body: body, keepalive: true, mode: 'cors' }).catch(function () {});
  }
  window.sampbuzz = function (name) { send('conversion', String(name).slice(0, 80)); };
  send('page_view');
  document.addEventListener('submit', function (e) { var f = e.target, n = f && f.getAttribute && f.getAttribute('data-sb-form'); if (n) send('form_submit', n); }, true);
})();
