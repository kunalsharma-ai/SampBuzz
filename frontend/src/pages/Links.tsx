import { useState } from 'react';
import { api, ApiError, type Link as TLink, type LinkStats, type Org } from '../api';
import { useApi } from '../hooks';
import { InfoTip } from '../ui';

const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;

export default function Links() {
  const orgs = useApi<Org[]>('/organizations');
  const links = useApi<TLink[]>('/links');
  const [form, setForm] = useState<Record<string, string>>({ utm_medium: 'social' });
  const [created, setCreated] = useState<TLink & { finalUrl?: string } | null>(null);
  const [err, setErr] = useState('');
  const [stats, setStats] = useState<Record<string, LinkStats>>({});

  const submit = async () => {
    setErr('');
    try {
      const utm = Object.fromEntries(UTM.filter((k) => form[k]).map((k) => [k, form[k]]));
      const l = await api<TLink & { finalUrl: string }>('/links', { json: { organizationId: form.org || orgs.data?.[0]?._id, destination: form.dest, utm, sourcePlatform: form.utm_source } });
      setCreated(l); void links.reload();
    } catch (e) {
      const b = e instanceof ApiError ? (e.body as { message?: string; error?: string }) : null;
      setErr(b?.message || b?.error || 'Could not create the link');
    }
  };
  const loadStats = async (id: string) => setStats({ ...stats, [id]: await api<LinkStats>(`/links/${id}/stats`) });

  return (
    <>
      <div className="ph"><div><h1>Link tracking<InfoTip k="Link tracking" /></h1><p>First-party short links. Clicks from bots, link previewers and scanners are filtered; unique visitors use a daily-rotating hash, never raw IPs.</p></div></div>
      <div className="grid g2">
        <div className="card">
          <h2>Create tracked link</h2>
          {err && <div className="err" style={{ marginTop: 12 }}>{err}</div>}
          <div className="field" style={{ marginTop: 12 }}><label htmlFor="o">Organization</label><select id="o" onChange={(e) => setForm({ ...form, org: e.target.value })}>{orgs.data?.map((o) => <option key={o._id} value={o._id}>{o.name}</option>)}</select></div>
          <div className="field"><label htmlFor="d">Destination (must be on a verified domain)</label><input id="d" type="url" placeholder="https://frequentresearch.com/services/" onChange={(e) => setForm({ ...form, dest: e.target.value })} /></div>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>{UTM.map((k) => <div className="field" key={k}><label htmlFor={k}>{k}</label><input id={k} value={form[k] || ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>)}</div>
          <button className="btn p" onClick={() => void submit()}>Generate link</button>
          {created && <div className="card" style={{ marginTop: 12, background: 'var(--blue2)' }}><b>{created.shortUrl}</b><div className="small" style={{ overflowWrap: 'anywhere' }}>→ {created.finalUrl}</div><button className="btn" style={{ marginTop: 8 }} onClick={() => void navigator.clipboard.writeText(created.shortUrl || '')}>Copy</button></div>}
        </div>
        <div className="card scroll">
          <h2>Links</h2>
          {links.error && <div className="err">{links.error}</div>}
          {!links.data?.length ? <div className="empty" style={{ marginTop: 12 }}>No tracked links yet.</div> : (
            <table><thead><tr><th>Slug</th><th>Destination</th><th className="n">Clicks</th><th className="n">Unique</th><th className="n">Filtered</th></tr></thead>
              <tbody>{links.data.map((l) => { const s = stats[l._id]; return <tr key={l._id}><td><b>/r/{l.slug}</b></td><td className="small" style={{ overflowWrap: 'anywhere' }}>{l.destination}</td>{s ? <><td className="n">{s.clicks}</td><td className="n">{s.unique}</td><td className="n">{s.filtered}</td></> : <td colSpan={3} className="n"><button className="btn" onClick={() => void loadStats(l._id)}>Load stats</button></td>}</tr>; })}</tbody></table>
          )}
        </div>
      </div>
    </>
  );
}
