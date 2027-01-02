import { useEffect, useState } from 'react';
import { NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { api, getWorkspace, setWorkspace, type Me } from './api';
import { clearLocal, getToken, oidc, signOut } from './auth';
import { Login, PUBLIC_AUTH } from './pages/Auth';
import Access from './pages/Access';
import { ForcedMfa, Security } from './pages/Security';
import Dashboard from './pages/Dashboard';
import Studio from './pages/Studio';
import Links from './pages/Links';
import Integrations from './pages/Integrations';
import Organizations from './pages/Organizations';
import Planned from './pages/Planned';
import Calendar from './pages/Calendar';
import { MediaLibrary, BrandKit } from './pages/Library';
import { Accounts, Websites } from './pages/Channels';
import { Campaigns, Analytics, Creative, Reports } from './pages/Insights';
import { Automations, Team, Notifications } from './pages/Operations';
import { useApi } from './hooks';
import { Console, Search, WhatsApp } from './pages/Extras';
import type { Notice } from './api';
import { AdsOverview, AdCampaigns, Placements, AdCreatives, Advertisers, AdReports, Audiences, Partners, SelfServe } from './pages/Ads';
import Portal from './pages/Portal';
import Designer from './pages/Designer';
import Guide from './pages/Guide';
import Setup from './pages/Setup';
import { Icon, Logo, NAV_ICON, SkinPicker, Splash } from './shell';

// Navigation. `phase` marks modules whose backend is not built yet — they say so instead of showing fake data.
const NAV: (string | { to: string; label: string; el: JSX.Element })[] = [
  'Workspace', { to: '/', label: 'Dashboard', el: <Dashboard /> }, { to: '/studio', label: 'Content Studio', el: <Studio /> }, { to: '/design', label: 'Design Editor', el: <Designer /> }, { to: '/calendar', label: 'Publishing Calendar', el: <Calendar /> },
  { to: '/media', label: 'Media Library', el: <MediaLibrary /> }, { to: '/campaigns', label: 'Campaigns', el: <Campaigns /> },
  'Channels', { to: '/accounts', label: 'Social Accounts', el: <Accounts /> }, { to: '/websites', label: 'Websites', el: <Websites /> }, { to: '/links', label: 'Link Tracking', el: <Links /> }, { to: '/whatsapp', label: 'WhatsApp Audience', el: <WhatsApp /> },
  'Ads Manager', { to: '/ads', label: 'Ads Overview', el: <AdsOverview /> }, { to: '/ads/campaigns', label: 'Ad Campaigns', el: <AdCampaigns /> }, { to: '/ads/placements', label: 'Placement Designer', el: <Placements /> }, { to: '/ads/creatives', label: 'Ad Creatives', el: <AdCreatives /> },
  { to: '/ads/advertisers', label: 'Advertisers & Billing', el: <Advertisers /> }, { to: '/ads/audiences', label: 'Audience Builder', el: <Audiences /> }, { to: '/ads/partners', label: 'Partners & Affiliates', el: <Partners /> }, { to: '/ads/selfserve', label: 'Self-serve Control', el: <SelfServe /> }, { to: '/ads/reports', label: 'Ad Reports', el: <AdReports /> },
  'Insights', { to: '/analytics', label: 'Analytics', el: <Analytics /> }, { to: '/creative', label: 'Creative Performance', el: <Creative /> }, { to: '/reports', label: 'Reports', el: <Reports /> },
  'Operations', { to: '/automations', label: 'Automations', el: <Automations /> }, { to: '/brand', label: 'Brand Kit', el: <BrandKit /> }, { to: '/team', label: 'Team & Approvals', el: <Team /> },
  { to: '/setup', label: 'Connect apps (setup)', el: <Setup /> }, { to: '/access', label: 'Sign-up & login', el: <Access /> }, { to: '/integrations', label: 'Integration Center', el: <Integrations /> }, { to: '/organizations', label: 'Organizations', el: <Organizations /> }, { to: '/guide', label: 'Feature guide', el: <Guide /> }, { to: '/console', label: 'Console Admin', el: <Console /> },
];
function SearchBox() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  return <form role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim().length > 1) nav(`/search?q=${encodeURIComponent(q.trim())}`); }}><input className="btn" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search posts, campaigns, media, links…" aria-label="Global search" style={{ minWidth: 260 }} /></form>;
}
function Bell() {
  const { data } = useApi<Notice[]>('/notifications');
  const n = (data || []).filter((x) => !x.readAt).length;
  return <NavLink to="/notifications" className="ib" aria-label={`Notifications (${n} unread)`}><Icon n="bell" />{n > 0 && <span className="ibn">{n > 99 ? '99+' : n}</span>}</NavLink>;
}

function Callback() {
  const nav = useNavigate();
  useEffect(() => { if (!oidc) { nav('/', { replace: true }); return; } oidc.signinRedirectCallback().then((u) => nav(typeof u.state === 'string' ? u.state : '/', { replace: true })).catch(() => nav('/', { replace: true })); }, [nav]);
  return <div className="center">Signing you in…</div>;
}

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'signed_out' | 'no_access' | 'ready' | 'portal'>('loading');
  const [pwOpen, setPwOpen] = useState(() => new URLSearchParams(window.location.search).has('security'));
  const [ws, setWs] = useState(getWorkspace());
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (window.location.pathname === '/auth/callback' || PUBLIC_AUTH[window.location.pathname]) return;
    getToken().then(async (t) => {
      if (!t) return setState('signed_out');
      try {
        const m = await api<Me>('/me');
        setMe(m);
        const first = m.memberships[0]?.workspaceId;
        if (!getWorkspace() && first) { setWorkspace(first); setWs(first); }
        setState(m.memberships.length || m.isConsoleAdmin ? 'ready' : m.advertisers?.length ? 'portal' : 'no_access');
      } catch (e) { if ((e as { status?: number })?.status === 401) { clearLocal(); setState('signed_out'); } else setState('no_access'); }
    });
  }, []);

  if (window.location.pathname === '/auth/callback') return <Routes><Route path="/auth/callback" element={<Callback />} /></Routes>;
  const Pub = PUBLIC_AUTH[window.location.pathname]; if (Pub) return <Pub />;
  if (state === 'loading') return <div className="center">Loading SampBuzz…</div>;
  if (state === 'signed_out') return <Login />;
  if (state === 'no_access') return <div className="center"><div className="card" style={{ maxWidth: 480 }}><h2>No SampBuzz access yet</h2><p className="muted">You are signed in, but no workspace or advertiser access has been given to this account yet. A Super Workspace administrator can add you under <b>Sign-up &amp; login</b>.</p><button className="btn" onClick={() => void signOut()}>Sign out</button></div></div>;

  if (me?.mfaSetupRequired) return <ForcedMfa />;
  if (state === 'portal') return <Portal name={me?.name || me?.email} onSignOut={() => void signOut()} />;
  const initials = (me?.name || me?.email || '?').split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div className="app">
      <Splash />
      <div className={`scrim ${menu ? 'open' : ''}`} onClick={() => setMenu(false)} />
      <aside className={`side ${menu ? 'open' : ''}`}>
        <div className="brand"><Logo /><div><span className="word">SampBuzz</span><small>Marketing OS · by Sampledge</small></div></div>
        <nav>{NAV.map((n) => typeof n === 'string' ? <div key={n} className="navg">{n}</div> : <NavLink key={n.to} to={n.to} end={n.to === '/' || n.to === '/ads'} onClick={() => setMenu(false)}><span className="ni"><Icon n={NAV_ICON[n.to] || 'star'} /></span>{n.label}</NavLink>)}</nav>
      </aside>
      <div>
        <header className="top">
          <button className="ib hamb" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon n="menu" /></button>
          <label className="row"><span className="small muted">Workspace</span>
            <select value={ws} onChange={(e) => { setWorkspace(e.target.value); setWs(e.target.value); window.location.reload(); }}>
              {me?.memberships.map((m) => <option key={m.workspaceId} value={m.workspaceId}>{m.workspaceId} · {m.level.replace('_', ' ')}</option>)}
            </select>
          </label>
          <SearchBox />
          <div className="me"><SkinPicker /><Bell /><button className="av" title={`${me?.name || me?.email} — my security`} aria-label="My security: password and 2-step verification" onClick={() => setPwOpen(true)}>{initials}</button>{pwOpen && <Security onClose={() => setPwOpen(false)} />}<button className="btn" onClick={() => void signOut()}>Sign out</button></div>
        </header>
        <main>
          <Routes>
            {NAV.filter((n): n is { to: string; label: string; el: JSX.Element } => typeof n !== 'string').map((n) => <Route key={n.to} path={n.to} element={n.el} />)}
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/search" element={<Search />} />
            <Route path="*" element={<Planned title="Page not found" phase="" />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
