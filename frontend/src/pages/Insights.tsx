// Campaigns, Analytics, Creative performance, Reports
import { useState } from 'react';
import { api, download, type Campaign, type ReportRun } from '../api';
import { useApi } from '../hooks';
import { Badge, Empty, Err, OrgSelect, Page, errText, fmt, useOrgs } from '../ui';

const OBJ = ['brand_awareness', 'lead_generation', 'website_traffic', 'panel_recruitment', 'research_participation', 'healthcare_recruitment', 'b2b_acquisition', 'b2c_acquisition', 'product_promotion', 'service_promotion', 'recruitment', 'company_announcement'];
const STATUS = ['planning', 'draft', 'approval', 'active', 'paused', 'completed', 'cancelled'];

export function Campaigns() {
  const [org, setOrg] = useState('');
  const { data, error, reload } = useApi<Campaign[]>(`/campaigns${org ? `?organizationId=${org}` : ''}`);
  const orgs = useOrgs();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ organizationId: '', name: '', objective: 'lead_generation', audience: '', countries: '', startAt: '', endAt: '', budget: '', landingPage: '', platforms: ['linkedin', 'facebook'] as string[], description: '' });
  const [msg, setMsg] = useState('');
  const [perf, setPerf] = useState<Record<string, { clicks: number; leads: number; conversionRate: number | null; costPerLead: number | null; posts: number }>>({});
  const create = async () => {
    try {
      await api('/campaigns', { json: { ...f, organizationId: f.organizationId || orgs.data?.[0]?._id, countries: f.countries.split(',').map((s) => s.trim()).filter(Boolean), budget: f.budget ? Number(f.budget) : undefined, startAt: f.startAt || undefined, endAt: f.endAt || undefined, landingPage: f.landingPage || undefined } });
      setOpen(false); void reload();
    } catch (e) { setMsg(errText(e)); }
  };
  const links = async (c: Campaign) => { try { const r = await api<{ shortUrl: string; sourcePlatform: string }[]>(`/campaigns/${c._id}/links`, { json: {} }); setMsg(r.map((l) => `${l.sourcePlatform}: ${l.shortUrl}`).join('\n')); } catch (e) { setMsg(errText(e)); } };
  const status = async (c: Campaign, s: string) => { await api(`/campaigns/${c._id}`, { method: 'PATCH', json: { status: s } }); void reload(); };
  const loadPerf = async (c: Campaign) => setPerf({ ...perf, [c._id]: await api(`/campaigns/${c._id}/performance`) });
  return (
    <Page title="Campaigns" sub="Group posts, website announcements and tracked links under one objective." actions={<><OrgSelect value={org} onChange={setOrg} all /><button className="btn p" onClick={() => setOpen(!open)}>+ New campaign</button></>}>
      <Err e={error} />{msg && <pre className="card small" style={{ whiteSpace: 'pre-wrap' }}>{msg}</pre>}
      {open && <div className="card" style={{ marginBottom: 16 }}><div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12 }}>
        <div className="field"><label htmlFor="co">Organization</label><select id="co" value={f.organizationId} onChange={(e) => setF({ ...f, organizationId: e.target.value })}>{orgs.data?.map((o) => <option key={o._id} value={o._id}>{o.name}</option>)}</select></div>
        <div className="field"><label htmlFor="cn">Campaign name</label><input id="cn" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field"><label htmlFor="cob">Objective</label><select id="cob" value={f.objective} onChange={(e) => setF({ ...f, objective: e.target.value })}>{OBJ.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}</select></div>
        <div className="field"><label htmlFor="ca">Target audience</label><input id="ca" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })} /></div>
        <div className="field"><label htmlFor="cc">Countries (comma-separated)</label><input id="cc" value={f.countries} onChange={(e) => setF({ ...f, countries: e.target.value })} /></div>
        <div className="field"><label htmlFor="cs">Start</label><input id="cs" type="date" value={f.startAt} onChange={(e) => setF({ ...f, startAt: e.target.value })} /></div>
        <div className="field"><label htmlFor="ce">End</label><input id="ce" type="date" value={f.endAt} onChange={(e) => setF({ ...f, endAt: e.target.value })} /></div>
        <div className="field"><label htmlFor="cb">Budget (optional)</label><input id="cb" inputMode="decimal" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} /></div>
        <div className="field"><label htmlFor="cl">Landing page</label><input id="cl" type="url" value={f.landingPage} onChange={(e) => setF({ ...f, landingPage: e.target.value })} /></div>
      </div><div className="field"><label>Platforms</label><div className="row">{['linkedin', 'facebook', 'instagram', 'threads', 'youtube', 'pinterest', 'x', 'website'].map((p) => <button key={p} className={`chip ${f.platforms.includes(p) ? 'on' : ''}`} onClick={() => setF({ ...f, platforms: f.platforms.includes(p) ? f.platforms.filter((x) => x !== p) : [...f.platforms, p] })}>{p}</button>)}</div></div>
        <div className="field"><label htmlFor="cd">Description</label><textarea id="cd" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        <button className="btn p" disabled={!f.name} onClick={() => void create()}>Create campaign</button></div>}
      {!data?.length ? <Empty>No campaigns yet.</Empty> : <div className="grid g2">{data.map((c) => { const p = perf[c._id]; return (
        <div className="card" key={c._id}><div className="row" style={{ justifyContent: 'space-between' }}><h2>{c.name}</h2><select aria-label="Status" value={c.status} onChange={(e) => void status(c, e.target.value)} className="btn">{STATUS.map((s) => <option key={s}>{s}</option>)}</select></div>
          <p className="small muted">{c.objective.replace(/_/g, ' ')} · {c.countries.join(', ') || 'All countries'} · {c.startAt?.slice(0, 10) || '—'} → {c.endAt?.slice(0, 10) || '—'} · {c.platforms.join(', ')}</p>
          {p ? <div className="grid g4"><div className="kpi"><small>Tracked clicks</small><b>{fmt(p.clicks)}</b></div><div className="kpi"><small>Leads</small><b>{p.leads}</b></div><div className="kpi"><small>Conversion</small><b>{p.conversionRate == null ? 'n/a' : (p.conversionRate * 100).toFixed(1) + '%'}</b></div><div className="kpi"><small>Cost / lead</small><b>{p.costPerLead == null ? 'n/a' : fmt(p.costPerLead)}</b></div></div> : <button className="btn" onClick={() => void loadPerf(c)}>Load performance</button>}
          <div className="row" style={{ marginTop: 10 }}><button className="btn" onClick={() => void links(c)}>Generate tracking links</button><Badge s={c.status} /></div></div>); })}</div>}
    </Page>
  );
}

type Growth = { rows: { socialAccountId: string; platform: string; today: number | null; yesterday: number | null; weekly: number | null; monthly: number | null; prevMonthly: number | null; monthlyPct: number | null }[]; totalFollowers: number };
type Cmp = { platform: string; metrics: { metric: string; current: number | null; previous: number | null; changePct: number | null }[] }[];
type Web = { pageViews: number; sessions: number; formSubmissions: number; conversions: number; conversionRate: number | null; trackedClicks: number; sources: { key: string; count: number }[]; landingPages: { key: string; count: number }[]; devices: { key: string; count: number }[]; countries: { key: string; count: number }[]; note: string };
const d = (n: number) => { const x = new Date(); x.setDate(x.getDate() - n); return x.toISOString().slice(0, 10); };

export function Analytics() {
  const [org, setOrg] = useState('');
  const [range, setRange] = useState(30);
  const q = org ? `&organizationId=${org}` : '';
  const g = useApi<Growth>(`/analytics/growth?x=1${q}`);
  const c = useApi<Cmp>(`/analytics/compare?aFrom=${d(range)}&aTo=${d(0)}&bFrom=${d(range * 2)}&bTo=${d(range + 1)}${q}`);
  const w = useApi<Web>(`/analytics/website?from=${d(range)}${q}`);
  const Bars = ({ rows }: { rows?: { key: string; count: number }[] }) => { const max = Math.max(1, ...(rows || []).map((r) => r.count)); return <>{!rows?.length ? <Empty>No data yet.</Empty> : rows.slice(0, 8).map((r) => <div key={r.key} style={{ margin: '8px 0' }}><div className="row" style={{ justifyContent: 'space-between' }}><span>{r.key}</span><b>{fmt(r.count)}</b></div><div className="bar"><i style={{ width: `${(r.count / max) * 100}%` }} /></div></div>)}</>; };
  return (
    <Page title="Analytics" sub="Platform-reported metrics and SampBuzz-tracked traffic are labelled separately and never added together." actions={<><OrgSelect value={org} onChange={setOrg} all /><select className="btn" value={range} onChange={(e) => setRange(Number(e.target.value))} aria-label="Period"><option value={7}>This week vs last week</option><option value={30}>Last 30 days vs previous 30</option><option value={90}>Last 90 days vs previous 90</option></select></>}>
      <Err e={g.error || c.error || w.error} />
      <div className="grid g4" style={{ marginBottom: 16 }}>{[['Followers (sum of platform counts)', g.data?.totalFollowers], ['Website sessions (tracked)', w.data?.sessions], ['Tracked link clicks', w.data?.trackedClicks], ['Conversions (tracked)', w.data?.conversions]].map(([l, v]) => <div className="card kpi" key={String(l)}><small>{l}</small><b>{fmt(v as number)}</b></div>)}</div>
      <div className="card scroll" style={{ marginBottom: 16 }}><h2>Follower growth by account</h2>{!g.data?.rows.length ? <Empty>No analytics snapshots yet — they are collected daily once accounts are connected.</Empty> : <table><thead><tr><th>Platform</th><th className="n">Today</th><th className="n">Yesterday</th><th className="n">Weekly</th><th className="n">Monthly</th><th className="n">Prev. month</th><th className="n">Growth %</th></tr></thead><tbody>{g.data.rows.map((r) => <tr key={r.socialAccountId}><td>{r.platform}</td><td className="n">{fmt(r.today)}</td><td className="n">{fmt(r.yesterday)}</td><td className="n">{fmt(r.weekly)}</td><td className="n">{fmt(r.monthly)}</td><td className="n">{fmt(r.prevMonthly)}</td><td className="n">{r.monthlyPct == null ? 'n/a' : r.monthlyPct + '%'}</td></tr>)}</tbody></table>}</div>
      <div className="card scroll" style={{ marginBottom: 16 }}><h2>Period comparison (platform-reported)</h2>{!c.data?.length ? <Empty>No data for these periods.</Empty> : <table><thead><tr><th>Platform</th><th>Metric</th><th className="n">Current</th><th className="n">Previous</th><th className="n">Change</th></tr></thead><tbody>{c.data.flatMap((p) => p.metrics.map((m) => <tr key={p.platform + m.metric}><td>{p.platform}</td><td>{m.metric}</td><td className="n">{fmt(m.current)}</td><td className="n">{fmt(m.previous)}</td><td className="n">{m.changePct == null ? 'n/a' : m.changePct + '%'}</td></tr>))}</tbody></table>}</div>
      <div className="grid g2"><div className="card"><h2>Traffic sources</h2><Bars rows={w.data?.sources} /></div><div className="card"><h2>Landing pages</h2><Bars rows={w.data?.landingPages} /></div><div className="card"><h2>Countries</h2><Bars rows={w.data?.countries} /></div><div className="card"><h2>Devices</h2><Bars rows={w.data?.devices} /></div></div>
      {w.data && <p className="small muted">{w.data.note}</p>}
    </Page>
  );
}

type Cr = { id: string; title: string; platforms: string[]; impressions: number | null; engagement: number | null; clicks: number; conversions: number; ctr: number | null; engagementRate: number | null; conversionRate: number | null; suggestions: { code: string; text: string }[] };
export function Creative() {
  const [org, setOrg] = useState('');
  const { data, error } = useApi<Cr[]>(`/analytics/creatives${org ? `?organizationId=${org}` : ''}`);
  const [pick, setPick] = useState<string[]>([]);
  const [obj, setObj] = useState('traffic');
  const [res, setRes] = useState<{ winner: string; metric: string } | null>(null);
  const pct = (v: number | null) => (v == null ? 'n/a' : (v * 100).toFixed(2) + '%');
  const compare = async () => { const [a, b] = pick.map((id) => data!.find((x) => x.id === id)!); setRes(await api('/analytics/creatives/compare', { json: { a, b, objective: obj } })); };
  return (
    <Page title="Creative performance" sub="Rule-based evaluation against your thresholds. No AI, and no judgement of visual taste." actions={<OrgSelect value={org} onChange={setOrg} all />}>
      <Err e={error} />
      <div className="card row" style={{ marginBottom: 16 }}><b>Compare two posts</b><select className="btn" value={obj} onChange={(e) => setObj(e.target.value)} aria-label="Objective">{['awareness', 'engagement', 'traffic', 'conversions', 'clicks'].map((o) => <option key={o}>{o}</option>)}</select><button className="btn p" disabled={pick.length !== 2} onClick={() => void compare()}>Compare selected ({pick.length}/2)</button>{res && <span>Better for {obj}: <b>Post {res.winner}</b> (by {res.metric})</span>}</div>
      {!data?.length ? <Empty>No published content with measurements yet.</Empty> : <div className="grid g2">{data.map((c) => (
        <div className="card" key={c.id}><label className="row" style={{ justifyContent: 'space-between' }}><b>{c.title || 'Untitled'}</b><input type="checkbox" checked={pick.includes(c.id)} onChange={(e) => setPick(e.target.checked ? [...pick, c.id].slice(-2) : pick.filter((x) => x !== c.id))} aria-label="Select for comparison" /></label>
          <p className="small muted">{c.platforms.join(', ') || '—'}</p>
          <div className="grid g4">{[['Impr.', fmt(c.impressions)], ['Eng. rate', pct(c.engagementRate)], ['Clicks', fmt(c.clicks)], ['CTR', pct(c.ctr)], ['Conversions', fmt(c.conversions)], ['Conv. rate', pct(c.conversionRate)]].map(([l, v]) => <div className="kpi" key={l}><small>{l}</small><b style={{ fontSize: 20 }}>{v}</b></div>)}</div>
          {c.suggestions.map((s) => <div key={s.code} className="sug">{s.text}</div>)}</div>))}</div>}
    </Page>
  );
}

export function Reports() {
  const orgs = useOrgs();
  const [f, setF] = useState({ type: 'weekly', organizationId: '', format: 'pdf' });
  const { data, reload } = useApi<ReportRun[]>('/reports');
  const [msg, setMsg] = useState('');
  const body = () => ({ ...f, organizationId: f.organizationId || orgs.data?.[0]?._id });
  const gen = async () => { setMsg('Generating…'); try { const r = await api<ReportRun>('/reports', { json: body() }); setMsg(''); void reload(); await download(`/reports/${r._id}/download`, `sampbuzz-${r.type}.${r.format}`); } catch (e) { setMsg(errText(e)); } };
  const sched = async () => { try { await api('/reports/schedules', { json: body() }); setMsg('Scheduled. You will be notified each time it is ready.'); void reload(); } catch (e) { setMsg(errText(e)); } };
  return (
    <Page title="Reports" sub="Generated on your own server as PDF, Excel or CSV.">
      <div className="card row" style={{ marginBottom: 16 }}>
        <select className="btn" aria-label="Report type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{['daily', 'weekly', 'monthly', 'quarterly', 'annual', 'campaign', 'organization', 'social', 'website', 'creative'].map((t) => <option key={t}>{t}</option>)}</select>
        <select className="btn" aria-label="Organization" value={f.organizationId} onChange={(e) => setF({ ...f, organizationId: e.target.value })}>{orgs.data?.map((o) => <option key={o._id} value={o._id}>{o.name}</option>)}</select>
        <select className="btn" aria-label="Format" value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })}><option value="pdf">PDF</option><option value="xlsx">Excel</option><option value="csv">CSV</option></select>
        <button className="btn p" onClick={() => void gen()}>Generate & download</button><button className="btn" disabled={!['daily', 'weekly', 'monthly', 'quarterly'].includes(f.type)} onClick={() => void sched()}>Schedule</button>{msg && <span className="small">{msg}</span>}
      </div>
      {!data?.length ? <Empty>No reports yet.</Empty> : <div className="card scroll"><table><thead><tr><th>Report</th><th>Period</th><th>Format</th><th>Status</th><th /></tr></thead><tbody>{data.map((r) => <tr key={r._id}><td>{r.type}{r.schedule && <span className="small muted"> · scheduled</span>}</td><td className="small">{r.period ? `${r.period.from} → ${r.period.to}` : '—'}</td><td>{r.format.toUpperCase()}</td><td><Badge s={r.status} /></td><td>{r.status === 'ready' && <button className="btn" onClick={() => void download(`/reports/${r._id}/download`, `sampbuzz-${r.type}.${r.format}`)}>Download</button>}</td></tr>)}</tbody></table></div>}
    </Page>
  );
}
