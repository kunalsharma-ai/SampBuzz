// Setup → Connect apps: paste app keys, follow the guide, test the connection, approve paid APIs.
// Nothing here needs a developer or an .env edit. Secrets are write-only: the server shows only ••••1234.
import { useMemo, useState } from 'react';
import { api } from '../api';
import { useApi } from '../hooks';
import { Err, InfoTip, Page, errText, when } from '../ui';

type Field = { k: string; label: string; hint?: string; type: 'text' | 'secret' | 'select'; options?: [string, string][]; pattern?: string; when?: [string, string]; generate?: boolean; set: boolean; fromEnv: boolean; value: string };
type Test = { ok: boolean | 'partial'; message: string; at: string } | null;
type App = { oauth?: string | null; id: string; name: string; group: string; uses: string; paid: boolean; approved: boolean; console?: string; steps: string[]; urls: { label: string; value: string }[]; fields: Field[]; configured: boolean; complete: boolean; lastTest: Test; updatedAt?: string };

const OAUTH_MSG: Record<string, string> = { ok: 'Signed in — the token is saved. Open the card and press Save & test connection.', expired: 'The sign-in took too long. Please try again.', cancelled: 'Sign-in was cancelled.', failed: 'Sign-in failed. Check the redirect URL in the app console and try again.', no_refresh_token: 'Google did not return a long-lived token. Remove SampBuzz from your Google account’s third-party access and sign in again.' };
const GROUPS = ['Social pages', 'Messaging', 'Payments', 'Paid social ads', 'Sign-in (optional)', 'AI (optional)'];
function state(a: App): [string, string] {
  if (!a.configured) return ['Not set up', ''];
  if (a.lastTest?.ok === true) return a.paid && !a.approved ? ['Working · spend not approved', 'b-warn'] : ['Working', 'b-ok'];
  if (a.lastTest?.ok === false) return ['Test failed', 'b-bad'];
  if (a.lastTest?.ok === 'partial') return ['Saved · check on connect', 'b-warn'];
  return a.complete ? ['Saved · not tested', 'b-warn'] : ['Incomplete', 'b-warn'];
}

type WsProfile = { kind: 'network' | 'sc_client'; scWorkspaceId: string | null; company: string | null };
// What this workspace is: the panel network, or a company that bought a SampConnect workspace.
function WorkspaceType({ canEdit }: { canEdit: boolean }) {
  const { data, reload } = useApi<WsProfile>('/ads/workspace-profile');
  const [f, setF] = useState<WsProfile | null>(null);
  const [err, setErr] = useState('');
  const v = f || data;
  if (!v) return null;
  const save = async () => { setErr(''); try { await api('/ads/workspace-profile', { method: 'PUT', json: { kind: v.kind, ...(v.scWorkspaceId ? { scWorkspaceId: v.scWorkspaceId } : {}), ...(v.company ? { company: v.company } : {}) } }); setF(null); await reload(); } catch (e) { setErr(errText(e)); } };
  return <div className="card" style={{ marginBottom: 16 }}>
    <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>This workspace<InfoTip k="Workspace type" /></h2><span className={`badge ${v.kind === 'network' ? 'b-ok' : ''}`}>{v.kind === 'network' ? 'Panel network' : `SampConnect client${v.company ? ' · ' + v.company : ''}`}</span></div>
    <p className="small muted" style={{ margin: '6px 0 10px' }}>{v.kind === 'network' ? 'Targets panel members (T2O, MFR, MHO) and the whole SampConnect network, and sells ad space in your websites and the SampConnect app.' : 'A company that bought a SampConnect workspace: it can only target its own members, synced automatically from SampConnect. Your panel network stays private.'}</p>
    {canEdit && <div className="row">
      <select className="btn" aria-label="Workspace type" value={v.kind} onChange={(e) => setF({ ...v, kind: e.target.value as WsProfile['kind'] })}><option value="network">Panel network (Frequent Research)</option><option value="sc_client">SampConnect client company</option></select>
      {v.kind === 'sc_client' && <><input className="btn" placeholder="SampConnect workspace id" aria-label="SampConnect workspace id" value={v.scWorkspaceId || ''} onChange={(e) => setF({ ...v, scWorkspaceId: e.target.value })} /><input className="btn" placeholder="Company name" aria-label="Company name" value={v.company || ''} onChange={(e) => setF({ ...v, company: e.target.value })} /></>}
      <button className="btn p" disabled={!f} onClick={() => void save()}>Save</button></div>}
    <Err e={err} />
  </div>;
}

export default function Setup() {
  const { data, error, reload } = useApi<{ canEdit: boolean; apps: App[] }>('/setup/apps');
  const [open, setOpen] = useState<string | null>(null);
  const app = data?.apps.find((a) => a.id === open) || null;
  const done = (data?.apps || []).filter((a) => a.lastTest?.ok === true).length;
  return (
    <Page title="Connect apps" sub="Set up Facebook, Instagram, LinkedIn, YouTube, WhatsApp, email, Razorpay and ad accounts yourself. Follow the steps, paste the keys, press Test. Keys are stored encrypted and take effect within a minute — no developer needed.">
      <Err e={error} />
      {data && !data.canEdit && <div className="err small">You can see the setup status. Only a Console Administrator can change keys or approve paid APIs.</div>}
      {OAUTH_MSG[new URLSearchParams(location.search).get('oauth') || ''] && <div className={new URLSearchParams(location.search).get('oauth') === 'ok' ? 'sug' : 'err'}>{OAUTH_MSG[new URLSearchParams(location.search).get('oauth')!]}</div>}
      {data && <WorkspaceType canEdit={data.canEdit} />}
      {data && <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
        <div><small className="muted">Working</small><div className="abbig">{done} / {data.apps.length}</div></div>
        <p className="small muted" style={{ flex: 1, minWidth: 240, margin: 0 }}>Start with <b>Facebook & Instagram</b>, <b>LinkedIn</b> and <b>Email</b>. Apps marked <b>Paid</b> stay switched off until you approve spend — nothing is charged before that.</p>
      </div>}
      {GROUPS.map((g) => {
        const apps = (data?.apps || []).filter((a) => a.group === g);
        if (!apps.length) return null;
        return <section key={g} style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '4px 0 10px' }}>{g}</h2>
          <div className="setgrid">{apps.map((a) => { const [t, tone] = state(a); return (
            <button key={a.id} className="card setcard" onClick={() => setOpen(a.id)} aria-label={`Set up ${a.name}`}>
              <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}><b>{a.name}</b>{a.paid && <span className="badge b-bad">Paid</span>}</div>
              <p className="small muted" style={{ margin: '6px 0 10px' }}>{a.uses}</p>
              <span className={`badge ${tone}`}>{t}</span>
              {a.lastTest && <div className="small muted" style={{ marginTop: 6 }}>Tested {when(a.lastTest.at)}</div>}
            </button>); })}</div>
        </section>;
      })}
      {app && data && <SetupDrawer app={app} canEdit={data.canEdit} onClose={() => setOpen(null)} onChange={reload} />}
    </Page>
  );
}

function SetupDrawer({ app, canEdit, onClose, onChange }: { app: App; canEdit: boolean; onClose: () => void; onChange: () => Promise<void> | void }) {
  const init = useMemo(() => Object.fromEntries(app.fields.map((f) => [f.k, f.type === 'secret' ? '' : f.value || (f.type === 'select' ? f.options?.[0]?.[0] || '' : '')])), [app]);
  const [v, setV] = useState<Record<string, string>>(init);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const [test, setTest] = useState<Test>(app.lastTest);
  const shown = app.fields.filter((f) => !f.when || v[f.when[0]] === f.when[1]).filter((f) => !(f.k === 'EMAIL_API_KEY' && v.EMAIL_MODE === 'smtp') && !(f.k === 'SMTP_PASS' && v.EMAIL_MODE !== 'smtp'));
  const copy = async (s: string) => { try { await navigator.clipboard.writeText(s); setCopied(s); setTimeout(() => setCopied(''), 1500); } catch { setCopied(''); } };
  const save = async (andTest: boolean) => {
    setErr(''); setBusy(andTest ? 'test' : 'save');
    try {
      const values: Record<string, string> = {};
      for (const f of shown) { if (f.type === 'secret' && !v[f.k]) continue; values[f.k] = v[f.k] ?? ''; }
      await api(`/setup/apps/${app.id}`, { method: 'PUT', json: { values } });
      if (andTest) setTest(await api<NonNullable<Test>>(`/setup/apps/${app.id}/test`, { json: {} }));
      await onChange();
    } catch (e) { setErr(errText(e)); } finally { setBusy(''); }
  };
  const signIn = async () => { setErr(''); try { await save(false); const r = await api<{ url: string }>(`/setup/apps/${app.id}/oauth`, { json: {} }); window.location.assign(r.url); } catch (e) { setErr(errText(e)); } };
  const gen = async (k: string) => { const r = await api<{ value: string }>('/setup/secret'); setV({ ...v, [k]: r.value }); };
  const approve = async (on: boolean) => { setErr(''); try { await api(`/setup/apps/${app.id}/approval`, { method: 'PUT', json: { approved: on } }); await onChange(); } catch (e) { setErr(errText(e)); } };
  const clear = async () => { if (!window.confirm(`Remove the saved keys for ${app.name}? Connected accounts will stop working.`)) return; await api(`/setup/apps/${app.id}`, { method: 'DELETE' }); setTest(null); await onChange(); };
  return (
    <div className="dmodal" role="dialog" aria-modal="true" aria-label={`Set up ${app.name}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dmbox wide setdrawer">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{app.name}</h2><button className="btn" onClick={onClose}>Close</button></div>
        <p className="small muted">{app.uses}</p>
        <div className="setcols">
          <div>
            <h3>Steps</h3>
            <ol className="setsteps">{app.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
            {app.console && <a className="btn" href={app.console} target="_blank" rel="noopener noreferrer">Open the {app.name.split(' (')[0]} console ↗</a>}
            {app.urls.length > 0 && <><h3 style={{ marginTop: 16 }}>Paste these into the console</h3>
              {app.urls.map((u) => <div key={u.label} className="seturl"><small className="muted">{u.label}</small><div className="row"><code>{u.value}</code><button className="btn" onClick={() => void copy(u.value)}>{copied === u.value ? 'Copied ✓' : 'Copy'}</button></div></div>)}</>}
          </div>
          <div>
            <h3>Keys</h3>
            {shown.map((f) => <label key={f.k} className="setfield">
              <span>{f.label}{f.set && f.type === 'secret' && <span className="badge b-ok" style={{ marginLeft: 6 }}>saved {f.value}</span>}{f.fromEnv && <span className="badge" style={{ marginLeft: 6 }}>from server file</span>}</span>
              {f.type === 'select'
                ? <select className="btn" value={v[f.k]} disabled={!canEdit} onChange={(e) => setV({ ...v, [f.k]: e.target.value })}>{f.options?.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                : <div className="row" style={{ flexWrap: 'nowrap' }}><input className="btn" style={{ flex: 1, minWidth: 0 }} type={f.type === 'secret' ? 'password' : 'text'} autoComplete="off" spellCheck={false} disabled={!canEdit} value={v[f.k] ?? ''} placeholder={f.type === 'secret' && f.set ? 'Leave empty to keep the saved value' : ''} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} />{f.generate && canEdit && <button type="button" className="btn" onClick={() => void gen(f.k)}>Generate</button>}</div>}
              {f.hint && <small className="muted">{f.hint}</small>}
            </label>)}
            <Err e={err} />
            {test && <div className={`settest ${test.ok === true ? 'ok' : test.ok === false ? 'bad' : 'warn'}`} role="status"><b>{test.ok === true ? '✓ Working' : test.ok === false ? '✕ Not working' : '• Saved'}</b> — {test.message}</div>}
            {canEdit && <div className="row" style={{ marginTop: 12 }}>
              <button className="btn p" disabled={!!busy} onClick={() => void save(true)}>{busy === 'test' ? 'Testing…' : app.id === 'email' ? 'Save & send test email' : 'Save & test connection'}</button>
              <button className="btn" disabled={!!busy} onClick={() => void save(false)}>{busy === 'save' ? 'Saving…' : 'Save only'}</button>
              {app.oauth && <button className="btn" disabled={!!busy} onClick={() => void signIn()}>Sign in with {app.oauth === 'google_ads' ? 'Google' : 'LinkedIn'}</button>}
              {app.configured && <button className="btn" onClick={() => void clear()}>Remove keys</button>}
            </div>}
            {app.paid && <div className="card" style={{ marginTop: 16, background: 'var(--warnbg)' }}>
              <b>Paid API — spend approval</b>
              <p className="small" style={{ margin: '6px 0 10px' }}>{app.approved ? 'Approved. SampBuzz can use this API and the provider will bill your account for usage.' : 'Switched off. Nothing is sent or charged until a Console Administrator approves spend for this workspace.'}</p>
              {canEdit && <button className="btn" onClick={() => void approve(!app.approved)}>{app.approved ? 'Revoke approval' : 'Approve spend'}</button>}
            </div>}
          </div>
        </div>
      </div>
    </div>
  );
}
