// Console administration, global search, WhatsApp contacts, team performance.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type Org } from '../api';
import { useApi } from '../hooks';
import { Badge, Empty, Err, OrgSelect, Page, errText, when } from '../ui';

export function Console() {
  const ws = useApi<{ _id: string; name: string; slug: string; status: string }[]>('/workspaces');
  const orgs = useApi<Org[]>('/organizations');
  const [f, setF] = useState({ name: '', slug: '' });
  const [msg, setMsg] = useState('');
  const addWs = async () => { try { await api('/workspaces', { json: f }); setF({ name: '', slug: '' }); void ws.reload(); } catch (e) { setMsg(errText(e)); } };
  const patchOrg = async (o: Org, body: Record<string, unknown>) => { try { await api(`/organizations/${o._id}`, { method: 'PATCH', json: body }); void orgs.reload(); setMsg('Saved.'); } catch (e) { setMsg(errText(e)); } };
  const policy = async (o: Org & { approvalPolicy?: { required: boolean } }, required: boolean) => { try { await api(`/organizations/${o._id}/approval-policy`, { method: 'PUT', json: { required, approverLevels: ['manager', 'super_workspace'] } }); void orgs.reload(); } catch (e) { setMsg(errText(e)); } };
  return (
    <Page title="Console administration" sub="Workspaces, organizations, approval policies. Paid-API approval lives in Social Accounts.">
      {msg && <p className="small">{msg}</p>}
      <div className="grid g2">
        <div className="card"><h2>Workspaces</h2><Err e={ws.error} />{ws.data?.map((w) => <div key={w._id} className="row" style={{ justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--line)' }}><span><b>{w.name}</b> <span className="small muted">{w.slug}</span></span><Badge s={w.status} /></div>)}
          <div className="row" style={{ marginTop: 12 }}><input className="btn" placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Workspace name" /><input className="btn" placeholder="slug" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} aria-label="Workspace slug" /><button className="btn p" disabled={!f.name || !f.slug} onClick={() => void addWs()}>Add workspace</button></div><p className="small muted">Console Administrator only.</p></div>
        <div className="card scroll"><h2>Organizations</h2><table><thead><tr><th>Organization</th><th>Approval required</th><th /></tr></thead><tbody>{(orgs.data as (Org & { approvalPolicy?: { required: boolean } })[] | null)?.map((o) => <tr key={o._id}><td><b>{o.name}</b><div className="small muted">{o.timezone} · {o.verifiedDomains.join(', ') || 'no verified domains'}</div></td><td><button className={`sw ${o.approvalPolicy?.required !== false ? 'on' : ''}`} aria-pressed={o.approvalPolicy?.required !== false} aria-label="Approval required" onClick={() => void policy(o, o.approvalPolicy?.required === false)} /></td><td><button className="btn" onClick={() => { const d = window.prompt('Verified domains (comma-separated)', o.verifiedDomains.join(', ')); if (d != null) void patchOrg(o, { verifiedDomains: d.split(',').map((x) => x.trim()).filter(Boolean) }); }}>Domains</button> <button className="btn" onClick={() => void patchOrg(o, { archived: true })}>Archive</button></td></tr>)}</tbody></table></div>
      </div>
    </Page>
  );
}

type Results = { content: { _id: string; title?: string; caption?: string; status: string }[]; campaigns: { _id: string; name: string; status: string }[]; media: { _id: string; name?: string; type: string }[]; links: { _id: string; slug: string; destination: string }[] };
export function Search() {
  const [p] = useSearchParams();
  const q = p.get('q') || '';
  const { data, error } = useApi<Results>(q.length > 1 ? `/search?q=${encodeURIComponent(q)}` : null);
  const sec = (t: string, items: { key: string; label: string; to: string; extra?: string }[]) => <div className="card"><h2>{t}</h2>{!items.length ? <p className="small muted">No matches.</p> : items.map((i) => <div key={i.key} style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}><Link to={i.to}>{i.label}</Link> {i.extra && <span className="small muted">{i.extra}</span>}</div>)}</div>;
  return (
    <Page title={`Search: “${q}”`}><Err e={error} />
      {!data ? <Empty>Type at least two characters in the search box.</Empty> : <div className="grid g2">
        {sec('Content', data.content.map((c) => ({ key: c._id, label: (c.title || c.caption || 'Untitled').slice(0, 80), to: '/calendar', extra: c.status })))}
        {sec('Campaigns', data.campaigns.map((c) => ({ key: c._id, label: c.name, to: '/campaigns', extra: c.status })))}
        {sec('Media', data.media.map((m) => ({ key: m._id, label: decodeURIComponent(m.name || 'file'), to: '/media', extra: m.type })))}
        {sec('Tracked links', data.links.map((l) => ({ key: l._id, label: `/r/${l.slug}`, to: '/links', extra: l.destination })))}
      </div>}
    </Page>
  );
}

type Contact = { _id: string; phone: string; name?: string; optInAt: string; optInSource: string; optedOutAt?: string; organizationId: string };
export function WhatsApp() {
  const [org, setOrg] = useState('');
  const { data, error, reload } = useApi<Contact[]>(`/whatsapp/contacts${org ? `?organizationId=${org}` : ''}`);
  const [csv, setCsv] = useState('');
  const [source, setSource] = useState('Turn2Opinion registration form opt-in checkbox');
  const [msg, setMsg] = useState('');
  const [num, setNum] = useState({ name: '', phoneNumberId: '', wabaId: '', accessToken: '' });
  const connectNum = async () => { try { await api('/whatsapp/number', { json: { organizationId: org, ...num } }); setMsg('WhatsApp number connected. Sending still requires spend approval.'); setNum({ name: '', phoneNumberId: '', wabaId: '', accessToken: '' }); } catch (e) { setMsg(errText(e)); } };
  const importCsv = async () => {
    const contacts = csv.split(/\n/).map((l) => l.split(',').map((x) => x.trim())).filter((r) => r[0]).map(([phone, name, optInAt]) => ({ phone, name, optInAt: optInAt || new Date().toISOString(), optInSource: source }));
    try { const r = await api<{ upserted: number; updated: number }>('/whatsapp/contacts', { json: { organizationId: org, contacts } }); setMsg(`Imported: ${r.upserted} new, ${r.updated} updated.`); setCsv(''); void reload(); } catch (e) { setMsg(errText(e)); }
  };
  return (
    <Page title="WhatsApp audience" sub="Paid channel: only opted-in contacts with a recorded opt-in source can receive approved templates, and only after spend approval." actions={<OrgSelect value={org} onChange={setOrg} all />}>
      <Err e={error} />{msg && <p className="small">{msg}</p>}
      <div className="grid g2">
        <div className="card scroll">{!data?.length ? <Empty>No opted-in contacts.</Empty> : <table><thead><tr><th>Phone</th><th>Name</th><th>Opt-in</th><th>Status</th><th /></tr></thead><tbody>{data.map((c) => <tr key={c._id}><td>{c.phone}</td><td>{c.name || '—'}</td><td className="small">{when(c.optInAt)}<div className="muted">{c.optInSource}</div></td><td><Badge s={c.optedOutAt ? 'disconnected' : 'active'} /></td><td>{!c.optedOutAt && <button className="btn" onClick={() => void api(`/whatsapp/contacts/${c._id}/opt-out`, { json: {} }).then(reload)}>Opt out</button>}</td></tr>)}</tbody></table>}</div>
        <div className="card"><h2>Import opted-in contacts</h2><p className="small muted">One per line: +919810000000, Name, 2026-11-20 (opt-in date). Phone in E.164 format.</p>
          <div className="field"><label htmlFor="src">Where did they opt in?</label><input id="src" value={source} onChange={(e) => setSource(e.target.value)} /></div>
          <div className="field"><label htmlFor="csv">Contacts</label><textarea id="csv" rows={8} value={csv} onChange={(e) => setCsv(e.target.value)} /></div>
          <button className="btn p" disabled={!org || !csv.trim()} onClick={() => void importCsv()}>{org ? 'Import' : 'Choose an organization first'}</button>
          <h2 style={{ marginTop: 20 }}>Connect WhatsApp Business number</h2><p className="small muted">From Meta Business Manager: phone number ID, WhatsApp Business Account ID and a system-user access token. Stored encrypted.</p>
          {(['name', 'phoneNumberId', 'wabaId', 'accessToken'] as const).map((k) => <div className="field" key={k}><label htmlFor={`wa-${k}`}>{k}</label><input id={`wa-${k}`} type={k === 'accessToken' ? 'password' : 'text'} value={num[k]} onChange={(e) => setNum({ ...num, [k]: e.target.value })} /></div>)}
          <button className="btn" disabled={!org} onClick={() => void connectNum()}>Connect number</button></div>
      </div>
    </Page>
  );
}

type Perf = { userId: string; created: number; submitted: number; approved: number; rejected: number; scheduled: number; campaigns: number; last: string; user: { name?: string; email?: string } | null };
export function TeamPerformance() {
  const [days, setDays] = useState(30);
  const { data } = useApi<Perf[]>(`/members/performance?days=${days}`);
  return (
    <div className="card scroll" style={{ marginTop: 16 }}><div className="row" style={{ justifyContent: 'space-between' }}><h2>Employee activity</h2><select className="btn" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period"><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option></select></div>
      {!data?.length ? <Empty>No activity yet.</Empty> : <table><thead><tr><th>Member</th><th className="n">Created</th><th className="n">Submitted</th><th className="n">Approved</th><th className="n">Returned</th><th className="n">Scheduled / published</th><th className="n">Campaigns</th><th>Last active</th></tr></thead>
        <tbody>{data.map((p) => <tr key={p.userId}><td>{p.user?.name || p.user?.email || p.userId}</td><td className="n">{p.created}</td><td className="n">{p.submitted}</td><td className="n">{p.approved}</td><td className="n">{p.rejected}</td><td className="n">{p.scheduled}</td><td className="n">{p.campaigns}</td><td className="small">{when(p.last)}</td></tr>)}</tbody></table>}
    </div>
  );
}
