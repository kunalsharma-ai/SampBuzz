import { useMemo, useState } from 'react';
import { api, type CalItem } from '../api';
import { useApi } from '../hooks';
import { Badge, Err, OrgSelect, Page, errText, useOrgs } from '../ui';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function Calendar() {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [org, setOrg] = useState('');
  const [platform, setPlatform] = useState('');
  const [view, setView] = useState<'month' | 'list'>('month');
  const [msg, setMsg] = useState<string | null>(null);
  const orgs = useOrgs();
  const from = iso(new Date(month.getFullYear(), month.getMonth(), 1)), to = iso(new Date(month.getFullYear(), month.getMonth() + 1, 0));
  const { data, error, reload } = useApi<CalItem[]>(`/calendar?from=${from}&to=${to}T23:59:59${org ? `&organizationId=${org}` : ''}${platform ? `&platform=${platform}` : ''}`);
  const tz = (id: string) => orgs.data?.find((o) => o._id === id)?.timezone || 'Asia/Kolkata';
  const cells = useMemo(() => { const first = month.getDay(), dim = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate(); return [...Array(first).fill(null), ...Array.from({ length: dim }, (_, i) => i + 1)]; }, [month]);
  const itemsOn = (d: number) => (data || []).filter((i) => i.scheduledAt && iso(new Date(i.scheduledAt)) === iso(new Date(month.getFullYear(), month.getMonth(), d)));

  const drop = async (id: string, d: number) => {
    const it = data?.find((x) => x._id === id);
    if (!it?.scheduledAt) return;
    const t = new Date(it.scheduledAt);
    try {
      await api(`/content/${id}/reschedule`, { json: { date: iso(new Date(month.getFullYear(), month.getMonth(), d)), time: `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`, timezone: tz(it.organizationIds[0]) } });
      setMsg('Rescheduled.'); void reload();
    } catch (e) { setMsg(errText(e)); }
  };
  const cancel = async (id: string) => { try { await api(`/content/${id}/cancel`, { json: {} }); void reload(); } catch (e) { setMsg(errText(e)); } };

  return (
    <Page title="Publishing calendar" sub="Drag a scheduled post to another day to reschedule. Times use each organization's time zone."
      actions={<><OrgSelect value={org} onChange={setOrg} all /><select className="btn" value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform"><option value="">All platforms</option>{['linkedin', 'facebook', 'instagram', 'threads', 'youtube', 'pinterest', 'x', 'wordpress', 'custom_site'].map((p) => <option key={p}>{p}</option>)}</select>
        <button className="btn" onClick={() => setView(view === 'month' ? 'list' : 'month')}>{view === 'month' ? 'List view' : 'Month view'}</button></>}>
      <Err e={error} />{msg && <p className="small">{msg}</p>}
      <div className="row" style={{ marginBottom: 12 }}><button className="btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</button><b>{month.toLocaleString(undefined, { month: 'long', year: 'numeric' })}</b><button className="btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</button></div>
      {view === 'month' ? (
        <div className="cal">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="dh">{d}</div>)}
          {cells.map((d, i) => d ? (
            <div key={i} className="d" onDragOver={(e) => e.preventDefault()} onDrop={(e) => void drop(e.dataTransfer.getData('text'), d)}><b>{d}</b>
              {itemsOn(d).map((it) => <div key={it._id} className="ev" draggable={!['published', 'publishing'].includes(it.status)} onDragStart={(e) => e.dataTransfer.setData('text', it._id)} title={`${it.title || it.caption || ''} · ${it.status}`}>{new Date(it.scheduledAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} {(it.title || it.caption || 'Untitled').slice(0, 30)}</div>)}
            </div>) : <div key={i} className="d x" />)}
        </div>
      ) : (
        <div className="card scroll"><table><thead><tr><th>When</th><th>Content</th><th>Targets</th><th>Status</th><th /></tr></thead>
          <tbody>{(data || []).map((it) => <tr key={it._id}><td className="small">{it.scheduledAt ? new Date(it.scheduledAt).toLocaleString() : 'Unscheduled'}</td><td>{(it.title || it.caption || 'Untitled').slice(0, 70)}</td><td className="small">{it.jobs.map((j) => `${j.platform}: ${j.state}`).join(' · ') || '—'}</td><td><Badge s={it.status} /></td><td>{['scheduled', 'approved'].includes(it.status) && <button className="btn" onClick={() => void cancel(it._id)}>Cancel</button>}</td></tr>)}</tbody></table></div>
      )}
    </Page>
  );
}
