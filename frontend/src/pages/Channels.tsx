// Social accounts (OAuth connect + explicit selection) and Websites (connection wizard).
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, type SocialAccount, type Website } from '../api';
import { useApi } from '../hooks';
import { Badge, Empty, Err, OrgSelect, Page, errText, fmt, when, useOrgs } from '../ui';

const PLATFORMS = ['linkedin', 'facebook', 'instagram', 'threads', 'youtube', 'pinterest', 'x'];

export function Accounts() {
  const [params, setParams] = useSearchParams();
  const [org, setOrg] = useState('');
  const [msg, setMsg] = useState<string | null>(params.get('oauth_error') ? `Connection failed: ${params.get('oauth_error')}` : null);
  const { data, error, reload } = useApi<SocialAccount[]>('/integrations/accounts');
  const orgs = useOrgs();
  const sessionId = params.get('oauth_session');
  const session = useApi<{ provider: string; accounts: { platform: string; externalId: string; name: string; url?: string }[] }>(sessionId ? `/oauth/sessions/${sessionId}` : null);
  const [picked, setPicked] = useState<string[]>([]);

  const connect = async (platform: string) => {
    const organizationId = org || orgs.data?.[0]?._id;
    try { const r = await api<{ url: string }>(`/oauth/${platform}/start`, { json: { organizationId } }); window.location.assign(r.url); } catch (e) { setMsg((e as { body?: { error?: string } })?.body?.error === 'not_configured' ? 'This app is not set up yet. Open “Connect apps (setup)” in the menu, add its keys and press Test — then connect again.' : errText(e)); }
  };
  const select = async () => { try { await api(`/oauth/sessions/${sessionId}/select`, { json: { externalIds: picked } }); setParams({}); setMsg('Accounts connected.'); void reload(); } catch (e) { setMsg(errText(e)); } };
  const disconnect = async (a: SocialAccount) => { await api(`/social-accounts/${a._id}`, { method: 'DELETE' }); void reload(); };
  const toggleManual = async (a: SocialAccount) => { await api(`/social-accounts/${a._id}`, { method: 'PATCH', json: { mode: a.mode === 'manual' ? 'api' : 'manual' } }); void reload(); };
  const orgName = (id: string) => orgs.data?.find((o) => o._id === id)?.name || '—';

  return (
    <Page title="Social accounts" sub="Official OAuth only — SampBuzz never asks for or stores passwords. You choose exactly which pages and channels to connect.">
      <Err e={error} />{msg && <div className="card small" style={{ marginBottom: 12 }}>{msg}</div>}
      {sessionId && (
        <div className="card" style={{ marginBottom: 16, borderColor: 'var(--blue)' }}><h2>Choose accounts to connect</h2><p className="small muted">Authorization found these {session.data?.provider} assets. Only the ones you tick are connected.</p>
          {session.error ? <div className="err">This connection session expired. Start again.</div> : session.data?.accounts.map((a) => <label key={a.externalId} className="row" style={{ padding: '8px 0' }}><input type="checkbox" checked={picked.includes(a.externalId)} onChange={(e) => setPicked(e.target.checked ? [...picked, a.externalId] : picked.filter((x) => x !== a.externalId))} /><span className="badge">{a.platform}</span><b>{a.name}</b><span className="small muted">{a.url}</span></label>)}
          <button className="btn p" disabled={!picked.length} onClick={() => void select()}>Connect {picked.length || ''} selected</button></div>
      )}
      <div className="card" style={{ marginBottom: 16 }}><div className="row"><b>Connect to</b><OrgSelect value={org} onChange={setOrg} />{PLATFORMS.map((p) => <button key={p} className="btn" onClick={() => void connect(p)}>+ {p}</button>)}</div></div>
      {!data?.length ? <Empty>No accounts connected yet.</Empty> : (
        <div className="card scroll"><table><thead><tr><th>Account</th><th>Organization</th><th>Health</th><th>Token expiry</th><th>Last sync</th><th>Mode</th><th /></tr></thead>
          <tbody>{data.map((a) => <tr key={a._id}><td><b>{a.name}</b><div className="small muted">{a.platform} · scopes: {a.grantedScopes?.length || 0}</div></td><td className="small">{orgName(a.organizationId)}</td><td><Badge s={a.health} />{a.lastError && <div className="small muted">{a.lastError}</div>}</td><td className="small">{when(a.tokenExpiresAt)}</td><td className="small">{when(a.lastSyncAt)}</td><td className="small">{a.mode}</td>
            <td><div className="row"><button className="btn" onClick={() => void connect(a.platform)}>Reauthorize</button><button className="btn" onClick={() => void toggleManual(a)}>{a.mode === 'manual' ? 'Use API' : 'Manual mode'}</button><button className="btn" onClick={() => void disconnect(a)}>Disconnect</button></div></td></tr>)}</tbody></table></div>
      )}
      <Paid />
    </Page>
  );
}

function Paid() {
  const { data, reload } = useApi<{ platform: string; name: string; terms: string; approved: boolean }[]>('/integrations/paid');
  const usage = useApi<{ _id: string; calls: number; units: number; costUsd: number }[]>('/integrations/usage');
  const set = async (p: string, approved: boolean) => { try { await api(`/integrations/paid/${p}`, { method: 'PUT', json: { approved } }); void reload(); } catch { alertBox('Only the Console Administrator can approve paid APIs.'); } };
  return (
    <div className="grid g2" style={{ marginTop: 16 }}>
      <div className="card"><h2>Paid APIs</h2><p className="small muted">Off until a Console Administrator approves spend. Restricted platforms still get a manual export package.</p>
        {data?.map((p) => <div key={p.platform} className="row" style={{ justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid var(--line)' }}><div><b>{p.name}</b><div className="small muted">{p.terms}</div></div><button className={`btn ${p.approved ? '' : 'p'}`} onClick={() => void set(p.platform, !p.approved)}>{p.approved ? 'Revoke' : 'Approve spend'}</button></div>)}</div>
      <div className="card"><h2>API usage (30 days)</h2>{!usage.data?.length ? <Empty>No API calls recorded yet.</Empty> : <table><thead><tr><th>Platform</th><th className="n">Calls</th><th className="n">Quota units</th><th className="n">Cost (USD)</th></tr></thead><tbody>{usage.data.map((u) => <tr key={u._id}><td>{u._id}</td><td className="n">{u.calls}</td><td className="n">{fmt(u.units)}</td><td className="n">{u.costUsd.toFixed(2)}</td></tr>)}</tbody></table>}</div>
    </div>
  );
}
const alertBox = (m: string) => { const d = document.createElement('div'); d.className = 'toast show'; d.textContent = m; document.body.append(d); setTimeout(() => d.remove(), 3000); };

export function Websites() {
  const { data, error, reload } = useApi<Website[]>('/websites');
  const orgs = useOrgs();
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ organizationId: '', name: '', url: '', technology: 'custom_site', apiBase: '', username: '', appPassword: '', apiKey: '', modules: ['tracking', 'announcement'] as string[] });
  const [out, setOut] = useState<string | null>(null);
  useEffect(() => { if (!f.organizationId && orgs.data?.[0]) setF((x) => ({ ...x, organizationId: orgs.data![0]._id })); }, [orgs.data, f.organizationId]);
  const save = async () => {
    try {
      const credentials = f.technology === 'wordpress' ? { username: f.username, appPassword: f.appPassword } : f.technology === 'custom_site' ? { apiKey: f.apiKey } : {};
      const r = await api<Website & { snippet: string }>('/websites', { json: { organizationId: f.organizationId, name: f.name, url: f.url, technology: f.technology, apiBase: f.apiBase || undefined, credentials, modules: f.modules } });
      setOut(r.snippet); setStep(0); void reload();
    } catch (e) { setOut(errText(e)); }
  };
  const test = async (w: Website) => { try { await api(`/websites/${w._id}/test`, { json: {} }); } catch { /* status saved server-side */ } void reload(); };
  const STEPS = ['Website', 'Technology & API', 'Authentication', 'Modules & save'];
  return (
    <Page title="Websites" sub="WordPress REST, custom SampBuzz endpoints (docs/WEBSITE-CONNECTOR.md), or tracking only.">
      <Err e={error} />
      <div className="grid g2">
        <div className="card scroll">{!data?.length ? <Empty>No websites connected.</Empty> : <table><thead><tr><th>Website</th><th>Type</th><th>Status</th><th>Tracking key</th><th /></tr></thead><tbody>{data.map((w) => <tr key={w._id}><td><b>{w.name}</b><div className="small muted">{w.url}</div></td><td className="small">{w.technology}</td><td><Badge s={w.status} />{w.lastError && <div className="small muted">{w.lastError}</div>}</td><td className="small"><code>{w.trackingKey}</code></td><td><button className="btn" onClick={() => void test(w)}>Test</button></td></tr>)}</tbody></table>}</div>
        <div className="card"><h2>Connection wizard</h2><div className="row small" style={{ margin: '8px 0 14px' }}>{STEPS.map((s, i) => <span key={s} className={`badge ${i === step ? '' : 'b-mute'}`}>{i + 1}. {s}</span>)}</div>
          {step === 0 && <><div className="field"><label htmlFor="wo">Organization</label><select id="wo" value={f.organizationId} onChange={(e) => setF({ ...f, organizationId: e.target.value })}>{orgs.data?.map((o) => <option key={o._id} value={o._id}>{o.name}</option>)}</select></div><div className="field"><label htmlFor="wn">Website name</label><input id="wn" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div><div className="field"><label htmlFor="wu">Website URL</label><input id="wu" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></div></>}
          {step === 1 && <><div className="field"><label htmlFor="wt">Platform / technology</label><select id="wt" value={f.technology} onChange={(e) => setF({ ...f, technology: e.target.value })}><option value="custom_site">Custom (SampBuzz Website Content API)</option><option value="wordpress">WordPress</option><option value="static">Static / tracking only</option></select></div>{f.technology !== 'static' && <div className="field"><label htmlFor="wa">API endpoint base</label><input id="wa" type="url" placeholder={f.technology === 'wordpress' ? 'https://site.com (wp-json added automatically)' : 'https://site.com/api'} value={f.apiBase} onChange={(e) => setF({ ...f, apiBase: e.target.value })} /></div>}</>}
          {step === 2 && (f.technology === 'wordpress' ? <><div className="field"><label htmlFor="wun">WordPress username</label><input id="wun" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></div><div className="field"><label htmlFor="wap">Application password</label><input id="wap" type="password" value={f.appPassword} onChange={(e) => setF({ ...f, appPassword: e.target.value })} /></div></> : f.technology === 'custom_site' ? <div className="field"><label htmlFor="wk">Site API key</label><input id="wk" type="password" value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} /></div> : <p className="muted">No authentication needed for tracking-only websites.</p>)}
          {step === 3 && <div className="field"><label>Modules</label><div className="row">{['tracking', 'announcement', 'blog', 'banner', 'seo'].map((m) => <button key={m} className={`chip ${f.modules.includes(m) ? 'on' : ''}`} onClick={() => setF({ ...f, modules: f.modules.includes(m) ? f.modules.filter((x) => x !== m) : [...f.modules, m] })}>{m}</button>)}</div></div>}
          <div className="row">{step > 0 && <button className="btn" onClick={() => setStep(step - 1)}>Back</button>}{step < 3 ? <button className="btn p" disabled={step === 0 && (!f.name || !f.url)} onClick={() => setStep(step + 1)}>Next</button> : <button className="btn p" onClick={() => void save()}>Save website</button>}</div>
          {out && <div className="card" style={{ marginTop: 12, background: 'var(--blue2)' }}><b className="small">Tracking code for this website</b><pre className="small" style={{ whiteSpace: 'pre-wrap' }}>{out}</pre><button className="btn" onClick={() => void navigator.clipboard.writeText(out)}>Copy</button></div>}
        </div>
      </div>
    </Page>
  );
}
