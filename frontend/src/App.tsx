import { useEffect, useState } from 'react';
import { NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { api, getWorkspace, setWorkspace, type Me } from './api';
import { getUser, isConfigured, oidc, signIn, signOut } from './auth';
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
import Setup from './pages/Setup';

// Navigation. `phase` marks modules whose backend is not built yet — they say so instead of showing fake data.
const NAV: (string | { to: string; label: string; el: JSX.Element })[] = [
  'Workspace', { to: '/', label: 'Dashboard', el: <Dashboard /> }, { to: '/studio', label: 'Content Studio', el: <Studio /> }, { to: '/design', label: 'Design Editor', el: <Designer /> }, { to: '/calendar', label: 'Publishing Calendar', el: <Calendar /> },
  { to: '/media', label: 'Media Library', el: <MediaLibrary /> }, { to: '/campaigns', label: 'Campaigns', el: <Campaigns /> },
  'Channels', { to: '/accounts', label: 'Social Accounts', el: <Accounts /> }, { to: '/websites', label: 'Websites', el: <Websites /> }, { to: '/links', label: 'Link Tracking', el: <Links /> }, { to: '/whatsapp', label: 'WhatsApp Audience', el: <WhatsApp /> },
  'Ads Manager', { to: '/ads', label: 'Ads Overview', el: <AdsOverview /> }, { to: '/ads/campaigns', label: 'Ad Campaigns', el: <AdCampaigns /> }, { to: '/ads/placements', label: 'Placement Designer', el: <Placements /> }, { to: '/ads/creatives', label: 'Ad Creatives', el: <AdCreatives /> },
  { to: '/ads/advertisers', label: 'Advertisers & Billing', el: <Advertisers /> }, { to: '/ads/audiences', label: 'Audience Builder', el: <Audiences /> }, { to: '/ads/partners', label: 'Partners & Affiliates', el: <Partners /> }, { to: '/ads/selfserve', label: 'Self-serve Control', el: <SelfServe /> }, { to: '/ads/reports', label: 'Ad Reports', el: <AdReports /> },
  'Insights', { to: '/analytics', label: 'Analytics', el: <Analytics /> }, { to: '/creative', label: 'Creative Performance', el: <Creative /> }, { to: '/reports', label: 'Reports', el: <Reports /> },
  'Operations', { to: '/automations', label: 'Automations', el: <Automations /> }, { to: '/brand', label: 'Brand Kit', el: <BrandKit /> }, { to: '/team', label: 'Team & Approvals', el: <Team /> },
  { to: '/setup', label: 'Connect apps (setup)', el: <Setup /> }, { to: '/integrations', label: 'Integration Center', el: <Integrations /> }, { to: '/organizations', label: 'Organizations', el: <Organizations /> }, { to: '/console', label: 'Console Admin', el: <Console /> },
];
function SearchBox() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  return <form role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim().length > 1) nav(`/search?q=${encodeURIComponent(q.trim())}`); }}><input className="btn" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search posts, campaigns, media, links…" aria-label="Global search" style={{ minWidth: 260 }} /></form>;
}
function Bell() {
  const { data } = useApi<Notice[]>('/notifications');
  const n = (data || []).filter((x) => !x.readAt).length;
  return <NavLink to="/notifications" className="btn" aria-label={`Notifications (${n} unread)`}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0" /></svg>{n > 0 && <span className="badge b-bad">{n}</span>}</NavLink>;
}

function Callback() {
  const nav = useNavigate();
  useEffect(() => { oidc.signinRedirectCallback().then((u) => nav(typeof u.state === 'string' ? u.state : '/', { replace: true })).catch(() => nav('/', { replace: true })); }, [nav]);
  return <div className="center">Signing you in…</div>;
}

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'signed_out' | 'no_access' | 'ready' | 'unconfigured' | 'portal'>('loading');
  const [ws, setWs] = useState(getWorkspace());

  useEffect(() => {
    if (window.location.pathname === '/auth/callback') return;
    if (!isConfigured()) { setState('unconfigured'); return; }
    getUser().then(async (u) => {
      if (!u || u.expired) return setState('signed_out');
      try {
        const m = await api<Me>('/me');
        setMe(m);
        const first = m.memberships[0]?.workspaceId;
        if (!getWorkspace() && first) { setWorkspace(first); setWs(first); }
        setState(m.memberships.length || m.isConsoleAdmin ? 'ready' : m.advertisers?.length ? 'portal' : 'no_access');
      } catch { setState('no_access'); }
    });
  }, []);

  if (window.location.pathname === '/auth/callback') return <Routes><Route path="/auth/callback" element={<Callback />} /></Routes>;
  if (state === 'loading') return <div className="center">Loading SampBuzz…</div>;
  if (state === 'unconfigured') return <div className="center"><div className="card" style={{ maxWidth: 520 }}><h2>SampGuard sign-in is not configured</h2><p className="muted">Set VITE_OIDC_AUTHORITY and VITE_OIDC_CLIENT_ID in frontend/.env (see .env.example), then rebuild.</p></div></div>;
  if (state === 'signed_out') return <div className="center"><div className="card" style={{ maxWidth: 420, textAlign: 'center' }}><h1>SampBuzz</h1><p className="muted">Sign in with your SAMP ecosystem account.</p><button className="btn p" onClick={() => void signIn()}>Sign in with SampGuard</button></div></div>;
  if (state === 'no_access') return <div className="center"><div className="card" style={{ maxWidth: 480 }}><h2>No SampBuzz access yet</h2><p className="muted">Your SampGuard account is signed in, but no workspace has been assigned. Ask a Super Workspace administrator to add you.</p><button className="btn" onClick={() => void signOut()}>Sign out</button></div></div>;

  if (state === 'portal') return <Portal name={me?.name || me?.email} onSignOut={() => void signOut()} />;
  const initials = (me?.name || me?.email || '?').split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div className="app">
      <aside className="side">
        <div className="brand"><div className="logo"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round"><path d="M4 12h3l3-7 4 14 3-7h3" /></svg></div><div><b>SampBuzz</b><small>by Sampledge</small></div></div>
        <nav>{NAV.map((n) => typeof n === 'string' ? <div key={n} className="navg">{n}</div> : <NavLink key={n.to} to={n.to} end={n.to === '/' || n.to === '/ads'}>{n.label}</NavLink>)}</nav>
      </aside>
      <div>
        <header className="top">
          <label className="row"><span className="small muted">Workspace</span>
            <select value={ws} onChange={(e) => { setWorkspace(e.target.value); setWs(e.target.value); window.location.reload(); }}>
              {me?.memberships.map((m) => <option key={m.workspaceId} value={m.workspaceId}>{m.workspaceId} · {m.level.replace('_', ' ')}</option>)}
            </select>
          </label>
          <SearchBox />
          <div className="me"><Bell /><span className="av">{initials}</span><button className="btn" onClick={() => void signOut()}>Sign out</button></div>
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
