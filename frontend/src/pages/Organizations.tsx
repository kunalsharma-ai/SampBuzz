import { useState } from 'react';
import { api, ApiError, type Org } from '../api';
import { useApi } from '../hooks';
import { InfoTip } from '../ui';

export default function Organizations() {
  const { data, error, reload } = useApi<Org[]>('/organizations');
  const [f, setF] = useState({ name: '', slug: '', websiteUrl: '', domains: '', timezone: 'Asia/Kolkata' });
  const [err, setErr] = useState('');
  const save = async () => {
    setErr('');
    try {
      await api('/organizations', { json: { name: f.name, slug: f.slug, websiteUrl: f.websiteUrl || undefined, timezone: f.timezone, verifiedDomains: f.domains.split(',').map((s) => s.trim()).filter(Boolean) } });
      setF({ name: '', slug: '', websiteUrl: '', domains: '', timezone: 'Asia/Kolkata' }); void reload();
    } catch (e) { setErr(e instanceof ApiError && e.status === 403 ? 'Only Super Workspace members can add organizations.' : 'Check the fields and try again.'); }
  };
  return (
    <>
      <div className="ph"><div><h1>Organizations<InfoTip k="Organizations" /></h1><p>Unlimited organizations — Frequent Research, panels, SAMP products and future brands.</p></div></div>
      <div className="grid g2">
        <div className="card scroll">{error && <div className="err">{error}</div>}
          {!data?.length ? <div className="empty">No organizations yet. Add Frequent Research, Turn2Opinion, MyHealthOpinions, MyFrequentRewards and Samplej.</div> :
            <table><thead><tr><th>Name</th><th>Website</th><th>Verified domains</th><th>Time zone</th></tr></thead><tbody>{data.map((o) => <tr key={o._id}><td><b>{o.name}</b></td><td className="small">{o.websiteUrl || '—'}</td><td className="small">{o.verifiedDomains.join(', ') || '—'}</td><td className="small">{o.timezone}</td></tr>)}</tbody></table>}
        </div>
        <div className="card"><h2>Add organization</h2>{err && <div className="err" style={{ marginTop: 12 }}>{err}</div>}
          {([['name', 'Name'], ['slug', 'Slug (lowercase, hyphens)'], ['websiteUrl', 'Website URL'], ['domains', 'Verified domains (comma-separated)'], ['timezone', 'Time zone (IANA)']] as const).map(([k, l]) => <div className="field" key={k} style={{ marginTop: k === 'name' ? 12 : 0 }}><label htmlFor={k}>{l}</label><input id={k} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>)}
          <button className="btn p" onClick={() => void save()}>Save organization</button>
        </div>
      </div>
    </>
  );
}
