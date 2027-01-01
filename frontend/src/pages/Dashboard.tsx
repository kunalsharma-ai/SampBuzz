import { Link } from 'react-router-dom';
import { useApi } from '../hooks';
import { InfoTip } from '../ui';
import type { Summary } from '../api';

export default function Dashboard() {
  const { data, error, loading } = useApi<Summary>('/dashboard/summary');
  const k: [string, keyof Summary][] = [['Organizations', 'organizations'], ['Connected social accounts', 'connectedAccounts'], ['Connected websites', 'connectedWebsites'], ['Published posts', 'published'], ['Scheduled posts', 'scheduled'], ['Tracked links', 'trackedLinks'], ['Tracked clicks (humans only)', 'trackedClicks']];
  return (
    <>
      <div className="ph"><div><h1>Marketing overview<InfoTip k="Marketing overview" label="Dashboard" /></h1><p>Live counts from this workspace. Platform analytics appear once accounts are connected (Phase 10).</p></div><Link className="btn p" to="/studio">+ Create post</Link></div>
      {error && <div className="err">{error}</div>}
      <div className="grid g4">{k.map(([label, key]) => <div className="card kpi" key={key}><small>{label}</small><b>{loading ? '…' : data?.[key] ?? 0}</b></div>)}</div>
      <Highlights />
      {data && data.connectedAccounts === 0 && <div className="empty" style={{ marginTop: 16 }}>No social accounts connected yet. Follower, reach and engagement charts will show real platform data after connection — never estimated values.</div>}
    </>
  );
}

type Growth = { rows: { socialAccountId: string; platform: string; today: number | null; weekly: number | null; monthly: number | null; monthlyPct: number | null }[]; totalFollowers: number };
type Cr = { id: string; title: string; clicks: number; ctr: number | null; conversions: number; suggestions: { code: string; text: string }[] };
function Highlights() {
  const g = useApi<Growth>('/analytics/growth');
  const c = useApi<Cr[]>('/analytics/creatives');
  const best = [...(g.data?.rows || [])].sort((a, b) => (b.monthlyPct ?? -1e9) - (a.monthlyPct ?? -1e9));
  const posts = [...(c.data || [])].sort((a, b) => b.clicks - a.clicks);
  const under = (c.data || []).filter((x) => x.suggestions.some((s) => s.code === 'low_ctr' || s.code === 'low_impressions'));
  return (
    <div className="grid g2" style={{ marginTop: 16 }}>
      <div className="card"><h2>Follower growth (30 days)</h2>{!best.length ? <p className="small muted">Appears after the first daily analytics sync.</p> : best.map((r) => <div key={r.socialAccountId} className="row" style={{ justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--line)' }}><span>{r.platform}</span><span className="small">{r.today ?? 'n/a'} followers · {r.weekly == null ? 'n/a' : (r.weekly >= 0 ? '+' : '') + r.weekly} this week · {r.monthlyPct == null ? 'n/a' : r.monthlyPct + '%'} month</span></div>)}</div>
      <div className="card"><h2>Content highlights</h2>{!posts.length ? <p className="small muted">Appears once published posts collect tracked clicks.</p> : <>
        <p className="small"><b>Best post:</b> {posts[0].title || 'Untitled'} — {posts[0].clicks} tracked clicks, {posts[0].conversions} conversions</p>
        <p className="small"><b>Needs attention:</b> {under.length ? under.slice(0, 3).map((u) => u.title || 'Untitled').join(' · ') : 'nothing below thresholds'}</p></>}</div>
    </div>
  );
}
