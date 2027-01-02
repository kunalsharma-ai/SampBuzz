// App shell pieces from the prototype: animated logo, first-load splash, nav icons and the skin picker.
import { useEffect, useState } from 'react';

const LOGO = `<defs><linearGradient id="LG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--a1)"/><stop offset=".55" style="stop-color:var(--a2)"/><stop offset="1" style="stop-color:var(--a3)"/></linearGradient><radialGradient id="LS" cx=".28" cy=".18" r=".85"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></radialGradient><filter id="LD" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#000" flood-opacity=".35"/></filter></defs>
<rect x="6" y="6" width="52" height="52" rx="17" fill="url(#LG)" filter="url(#LD)"/><rect x="6" y="6" width="52" height="52" rx="17" fill="url(#LS)"/><rect x="6.5" y="6.5" width="51" height="51" rx="16.5" fill="none" stroke="#fff" stroke-opacity=".35"/>
<g class="orbit"><circle cx="32" cy="3.6" r="3.3" fill="#facc15" stroke="#fff" stroke-width="1"/></g><g class="orbit r"><circle cx="60.4" cy="32" r="2.7" fill="#f472b6" stroke="#fff" stroke-width="1"/></g>
<g class="horn"><path d="M15 27.5h6.8L35.5 19v26l-13.7-8.5H15a2.2 2.2 0 0 1-2.2-2.2v-4.6A2.2 2.2 0 0 1 15 27.5z" fill="#fff"/><path d="M19.2 36.6l2.4 7.6a2.1 2.1 0 0 0 4-1.2l-1.8-6.4" fill="#dbeafe"/><circle cx="17.5" cy="32" r="1.6" fill="url(#LG)"/></g>
<path class="wave" d="M40.5 26.2a8.2 8.2 0 0 1 0 11.6" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/><path class="wave b" d="M45 22a14.2 14.2 0 0 1 0 20" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".85"/><path class="wave c" d="M49.4 17.8a20.2 20.2 0 0 1 0 28.4" stroke="#fff" stroke-width="2.8" fill="none" stroke-linecap="round" opacity=".7"/>`;

export const Logo = ({ size = 44 }: { size?: number }) => <svg className="lg" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" dangerouslySetInnerHTML={{ __html: LOGO }} />;

// Shown once per browser session, skipped for reduced motion.
export function Splash() {
  const [state, setState] = useState<'on' | 'out' | 'gone'>(() => (sessionStorage.getItem('sb_splash') || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'gone' : 'on'));
  useEffect(() => {
    if (state !== 'on') return;
    sessionStorage.setItem('sb_splash', '1');
    const a = setTimeout(() => setState('out'), 1700), b = setTimeout(() => setState('gone'), 2400);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [state]);
  if (state === 'gone') return null;
  return <div id="splash" className={state === 'out' ? 'out' : ''} aria-hidden="true"><div className="sp-wrap"><div className="sp-logo"><span className="ring" /><span className="ring" /><span className="ring" /><Logo size={150} /></div>
    <div className="sp-word">{'SampBuzz'.split('').map((c, i) => <span key={i} style={{ animationDelay: `${0.25 + i * 0.05}s` }}>{c}</span>)}</div><div className="sp-tag">Create once. Buzz everywhere.</div></div></div>;
}

export const SKINS: [string, string, string[]][] = [['royal', 'Royal', ['#4f46e5', '#2563eb', '#06b6d4']], ['aurora', 'Aurora', ['#0d9488', '#0891b2', '#6366f1']], ['sunset', 'Sunset', ['#e11d48', '#f97316', '#f59e0b']], ['midnight', 'Midnight', ['#0b1440', '#8b5cf6', '#22d3ee']]];
export function applySkin(s: string) { if (s === 'royal') document.documentElement.removeAttribute('data-skin'); else document.documentElement.setAttribute('data-skin', s); try { localStorage.setItem('sb_skin', s); } catch { /* private mode */ } }
export function initSkin() { let s = 'royal'; try { s = localStorage.getItem('sb_skin') || 'royal'; } catch { /* ignore */ } applySkin(SKINS.some(([k]) => k === s) ? s : 'royal'); }

export function SkinPicker() {
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState(() => document.documentElement.getAttribute('data-skin') || 'royal');
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [open]);
  return <>
    <button className="ib" aria-label="Theme" aria-expanded={open} onClick={() => setOpen(!open)}><Icon n="palette" /></button>
    {open && <div className="pop" role="dialog" aria-label="Choose a theme"><h3>Theme</h3><div className="skins">{SKINS.map(([k, l, c]) => <button key={k} className={`skin ${cur === k ? 'on' : ''}`} onClick={() => { applySkin(k); setCur(k); setOpen(false); }}><div className="sw3">{c.map((x) => <i key={x} style={{ background: x }} />)}</div>{l}</button>)}</div></div>}
  </>;
}

const IC: Record<string, string> = {
  book: 'M12 6c-2-1.5-5-2-8-1.5v14c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-14c-3-.5-6 0-8 1.5zm0 0v14',
  home: 'M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', studio: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z', design: 'M12 3a9 9 0 0 0 0 18c1 0 2-1 2-2s-1-2 0-3h3a4 4 0 0 0 4-4c0-5-4-9-9-9M7.5 11h.01M10.5 7h.01M15.5 8h.01',
  cal: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2', media: 'M4 5h16v14H4zM8 14l3-3 5 6M15 9.5h.01', camp: 'M4 21V4m0 0h12l-2 4 2 4H4',
  plug: 'M9 2v6m6-6v6M6 8h12v4a6 6 0 0 1-12 0zm6 10v4', globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1m2 5a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12', chart: 'M4 20V10m6 10V4m6 16v-7m5 7H3', star: 'M12 3l2.8 6 6.2.6-4.7 4.2 1.4 6.2L12 16.8 6.3 20l1.4-6.2L3 9.6 9.2 9z',
  report: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5', bolt: 'M13 2 3 14h8l-1 8 10-12h-8z', palette: 'M12 3a9 9 0 0 0 0 18c1 0 2-1 2-2s-1-2 0-3h3a4 4 0 0 0 4-4c0-5-4-9-9-9',
  team: 'M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m13 9v-1a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8', gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 14a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 10a2 2 0 1 1 0 4z',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18m0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10m0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2', users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  layout: 'M3 3h18v18H3zM3 9h18M9 21V9', image: 'M4 5h16v14H4zM8 14l3-3 5 6M15 9.5h.01', wallet: 'M3 7h18v12H3zM3 7l3-4h12l3 4M16 13h.01', shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10',
  rocket: 'M5 15c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.8-.9.7-2.2-.1-3s-2.1-.9-2.9 0M12 15l-3-3a22 22 0 0 1 2-4A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22 22 0 0 1-4 2M9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0m1 7v5s3-.6 4-2c1.1-1.6 0-5 0-5',
  key: 'M15 7a4 4 0 1 1-3.9 5H3v3h3v3h3v-3h2.1A4 4 0 0 1 15 7m1 3h.01', building: 'M4 21V3h10v18M14 9h6v12M8 7h2M8 11h2M8 15h2', sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0', menu: 'M4 6h16M4 12h16M4 18h16',
};
export const Icon = ({ n }: { n: string }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={IC[n] || IC.star} /></svg>;
export const NAV_ICON: Record<string, string> = {
  '/': 'home', '/studio': 'studio', '/design': 'design', '/calendar': 'cal', '/media': 'media', '/campaigns': 'camp', '/accounts': 'plug', '/websites': 'globe', '/links': 'link', '/whatsapp': 'chat',
  '/ads': 'rocket', '/ads/campaigns': 'camp', '/ads/placements': 'layout', '/ads/creatives': 'image', '/ads/advertisers': 'wallet', '/ads/audiences': 'target', '/ads/partners': 'users', '/ads/selfserve': 'sliders', '/ads/reports': 'chart',
  '/analytics': 'chart', '/creative': 'star', '/reports': 'report', '/automations': 'bolt', '/brand': 'palette', '/team': 'team', '/setup': 'key', '/integrations': 'plug', '/organizations': 'building', '/console': 'shield', '/guide': 'book', '/access': 'team',
};
