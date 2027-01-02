import { useApi } from '../hooks';
import { InfoTip } from '../ui';
import type { Capability } from '../api';

const label: Record<string, [string, string]> = { available: ['Free · available', 'b-ok'], requires_approval: ['Free · needs platform approval', 'b-warn'], restricted_paid: ['Paid · restricted until approved', 'b-bad'] };

export default function Integrations() {
  const { data, error } = useApi<Capability[]>('/integrations/capabilities');
  return (
    <>
      <div className="ph"><div><h1>Integration center<InfoTip k="Integration center" /></h1><p>Cost, approval and limits for each official API. Paid integrations stay disabled until a Console Administrator approves spend.</p></div></div>
      {error && <div className="err">{error}</div>}
      <div className="card scroll"><table><thead><tr><th>Integration</th><th>Status</th><th>Approval needed</th><th>Publishing</th><th>Analytics</th><th>Limits</th></tr></thead>
        <tbody>{data?.map((c) => <tr key={c.key}><td><b>{c.name}</b><div className="small muted">{c.kind}</div></td><td><span className={`badge ${label[c.status]?.[1]}`}>{label[c.status]?.[0] ?? c.status}</span></td><td className="small">{c.approval}</td><td className="small">{c.publishing.join(', ')}</td><td className="small">{c.analytics.join(', ')}</td><td className="small">{c.limits}</td></tr>)}</tbody></table></div>
    </>
  );
}
