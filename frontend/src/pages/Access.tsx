// Sign-up & login: admins control who can join — sign-up rules, share links, approvals, invites,
// password-reset links (shareable on WhatsApp when email isn't set up), lock/unlock and disable.
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApi } from '../hooks';
import { Empty, Err, InfoTip, Page, errText, useOrgs, when } from '../ui';

type Settings = { mfa?: 'optional' | 'admins' | 'everyone'; google?: boolean; microsoft?: boolean; keys: { google: boolean; microsoft: boolean }; signup: 'off' | 'approval' | 'open_advertiser'; verifyEmail: boolean; autoDomains: string[]; autoLevel: 'executive' | 'manager'; brand?: string; sso?: boolean; emailReady: boolean; effective: string; boundHere: boolean; links: { signup: string; advertiser: string; login: string } };
type Acc = { id: string; email: string; name?: string; company?: string; phone?: string; kind: 'team' | 'advertiser'; status: 'pending' | 'active' | 'rejected' | 'disabled'; emailVerified: boolean; createdAt: string; lastLoginAt?: string; locked: boolean; note?: string; mfa?: boolean; providers?: string[]; hasPassword?: boolean };
type Adv = { _id: string; name: string };
const LEVELS: [string, string][] = [['executive', 'Executive'], ['manager', 'Manager'], ['organization', 'Organization admin'], ['super_workspace', 'Super workspace admin']];
const MODES: [Settings['signup'], string, string][] = [
  ['approval', 'Anyone can ask — an admin approves', 'Best for most teams. People sign up; you approve them here and choose their access.'],
  ['open_advertiser', 'Advertisers join instantly', 'Advertisers who confirm their email get the client portal straight away. Team sign-ups still need approval.'],
  ['off', 'Invite only', 'No public sign-up. People join only through an invite link you send.'],
];
const STATUS_TONE: Record<string, string> = { active: 'b-ok', pending: 'b-warn', rejected: 'b-bad', disabled: 'b-bad' };

function Copy({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); })}>{ok ? 'Copied ✓' : label}</button>;
}
const wa = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
function ShareLink({ url, what, note }: { url: string; what: string; note: string }) {
  return <div className="acc-link"><div className="small muted">{note}</div><code>{url}</code><div className="row" style={{ gap: 6 }}><Copy text={url} label="Copy link" /><a className="btn" href={wa(`${what}: ${url}`)} target="_blank" rel="noreferrer">Share on WhatsApp</a></div></div>;
}

export default function Access() {
  const s = useApi<Settings>('/auth/admin/settings');
  const accs = useApi<Acc[]>('/auth/admin/accounts');
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const flash = (m: string) => { setMsg(m); setErr(''); setTimeout(() => setMsg(''), 3000); };
  const pending = (accs.data || []).filter((a) => a.status === 'pending');
  return <Page title="Sign-up & login" help="Sign-up & login" sub="Let people create their own accounts, approve them, send invites and help with forgotten passwords — no developer needed.">
    {msg && <div className="sug" role="status" style={{ marginBottom: 12 }}>{msg}</div>}<Err e={err || s.error} />
    {s.data && <Status s={s.data} pending={pending.length} />}
    <div className="grid g2" style={{ alignItems: 'start' }}>
      {s.data && <Rules s={s.data} onSaved={() => { void s.reload(); flash('Sign-up rules saved'); }} onErr={setErr} />}
      <div style={{ display: 'grid', gap: 16 }}>
        {s.data && <div className="card"><h2 style={{ marginTop: 0 }}>Share these links<InfoTip k="Sign-up links" /></h2>
          {s.data.effective === 'off' ? <p className="small muted">Sign-up is invite-only, so only the sign-in link works for new people. Use <b>Invite someone</b>.</p> : <>
            <ShareLink url={s.data.links.advertiser} what="Create your SampBuzz advertiser account" note="For advertisers — put it on your website, emails or WhatsApp" />
            <ShareLink url={`${s.data.links.signup}?as=team`} what="Create your SampBuzz team account" note="For staff, agencies and freelancers" /></>}
          <ShareLink url={s.data.links.login} what="Sign in to SampBuzz" note="Sign-in page (has “Forgot password?”)" /></div>}
        <InviteCard onDone={(m) => flash(m)} onErr={setErr} />
      </div>
    </div>
    <Requests list={pending} loading={accs.loading} onChange={() => { void accs.reload(); }} onMsg={flash} onErr={setErr} />
    <Accounts list={(accs.data || []).filter((a) => a.status !== 'pending')} onChange={() => void accs.reload()} onMsg={flash} onErr={setErr} />
  </Page>;
}

function Status({ s, pending }: { s: Settings; pending: number }) {
  const mode = MODES.find((m) => m[0] === s.effective)?.[1];
  return <div className="acc-stats">
    <div className="card"><span className="small muted">Sign-up now</span><b>{mode}</b>{s.effective !== s.signup && <span className="badge b-warn">Set up email to allow instant sign-up</span>}</div>
    <div className="card"><span className="small muted">Waiting for approval</span><b className={pending ? 'acc-hot' : ''}>{pending}</b></div>
    <div className="card"><span className="small muted">Emails (confirm, reset, invites)</span>{s.emailReady ? <b className="acc-ok">Working ✓</b> : <><b className="acc-warn">Not set up</b><Link className="small" to="/setup">Set up Email in Connect apps →</Link></>}</div>
  </div>;
}

function Rules({ s, onSaved, onErr }: { s: Settings; onSaved: () => void; onErr: (e: string) => void }) {
  const [f, setF] = useState({ signup: s.signup, verifyEmail: s.verifyEmail, autoDomains: (s.autoDomains || []).join(', '), autoLevel: s.autoLevel || 'executive', brand: s.brand || 'SampBuzz', sso: s.sso !== false, mfa: s.mfa || 'optional', google: !!s.google, microsoft: !!s.microsoft });
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => { e.preventDefault(); setBusy(true); try { await api('/auth/admin/settings', { method: 'PUT', json: { ...f, autoDomains: f.autoDomains.split(/[\s,]+/).map((x) => x.trim().replace(/^@/, '')).filter(Boolean) } }); onSaved(); } catch (x) { onErr(errText(x)); } finally { setBusy(false); } };
  return <form className="card" onSubmit={save}><h2 style={{ marginTop: 0 }}>Who can sign up<InfoTip k="Sign-up rules" /></h2>
    <div className="acc-modes" role="radiogroup" aria-label="Sign-up mode">{MODES.map(([k, t, d]) => <label key={k} className={`acc-mode ${f.signup === k ? 'on' : ''}`}><input type="radio" name="mode" checked={f.signup === k} onChange={() => setF({ ...f, signup: k })} /><b>{t}</b><span className="small muted">{d}</span></label>)}</div>
    <div className="row acc-sw"><div><b className="small">Confirm email before access</b><div className="small muted">{s.emailReady ? 'Sends a link to prove the email belongs to them.' : 'Needs Email set up — until then every sign-up waits for your approval.'}</div></div><button type="button" className={`sw ${f.verifyEmail ? 'on' : ''}`} role="switch" aria-checked={f.verifyEmail} aria-label="Confirm email before access" onClick={() => setF({ ...f, verifyEmail: !f.verifyEmail })} /></div>
    <div className="field"><label htmlFor="ac-dom">Auto-approve team sign-ups from these email domains</label><input id="ac-dom" value={f.autoDomains} onChange={(e) => setF({ ...f, autoDomains: e.target.value })} placeholder="frequentresearch.com, turn2opinion.com" /><small className="muted">Staff with these emails join as soon as they confirm their email. Leave empty to approve everyone by hand.</small></div>
    <div className="dpr"><div className="field"><label htmlFor="ac-lvl">They join as</label><select id="ac-lvl" value={f.autoLevel} onChange={(e) => setF({ ...f, autoLevel: e.target.value as 'executive' | 'manager' })}><option value="executive">Executive</option><option value="manager">Manager</option></select></div>
      <div className="field"><label htmlFor="ac-brand">Name in emails</label><input id="ac-brand" value={f.brand} maxLength={60} onChange={(e) => setF({ ...f, brand: e.target.value })} /></div></div>
    <h3 className="acc-h">2-step verification<InfoTip k="2-step verification" /></h3>
    <div className="acc-modes" role="radiogroup" aria-label="2-step verification rule">{([['optional', 'Optional', 'Each person can switch it on under My security.'], ['admins', 'Required for admins', 'Organization and Super Workspace admins must set it up at their next sign-in.'], ['everyone', 'Required for everyone', 'Everyone — team and advertisers — sets it up at their next sign-in.']] as const).map(([k, t, d]) => <label key={k} className={`acc-mode ${f.mfa === k ? 'on' : ''}`}><input type="radio" name="mfa" checked={f.mfa === k} onChange={() => setF({ ...f, mfa: k })} /><b>{t}</b><span className="small muted">{d}</span></label>)}</div>
    <h3 className="acc-h">Google and Microsoft sign-in<InfoTip k="Google and Microsoft sign-in" /></h3>
    {(['google', 'microsoft'] as const).map((p) => <div key={p} className="row acc-sw"><div><b className="small">Sign in with {p === 'google' ? 'Google' : 'Microsoft'}</b><div className="small muted">{s.keys[p] ? 'Keys are set in Connect apps.' : <>Add the keys first in <Link to="/setup">Connect apps → Sign in with {p === 'google' ? 'Google' : 'Microsoft'}</Link>.</>}</div></div><button type="button" className={`sw ${f[p] ? 'on' : ''}`} role="switch" aria-checked={f[p]} aria-label={`Sign in with ${p}`} disabled={!s.keys[p] && !f[p]} onClick={() => setF({ ...f, [p]: !f[p] })} /></div>)}
    <div className="row acc-sw"><div><b className="small">Show “Sign in with SampGuard”</b><div className="small muted">Only if SampGuard single sign-on is set up for this server.</div></div><button type="button" className={`sw ${f.sso ? 'on' : ''}`} role="switch" aria-checked={f.sso} aria-label="Show SampGuard button" onClick={() => setF({ ...f, sso: !f.sso })} /></div>
    {!s.boundHere && <p className="small muted">These rules are currently linked to another workspace. Saving here makes new sign-ups come to this workspace.</p>}
    <button className="btn p" disabled={busy}>{busy ? 'Saving…' : 'Save rules'}</button>
  </form>;
}

function InviteCard({ onDone, onErr }: { onDone: (m: string) => void; onErr: (e: string) => void }) {
  const orgs = useOrgs(); const advs = useApi<Adv[]>('/ads/advertisers');
  const [f, setF] = useState({ email: '', name: '', as: 'team' as 'team' | 'advertiser', level: 'executive', organizationIds: [] as string[], advertiserId: '', role: 'owner' });
  const [res, setRes] = useState<{ url: string; emailed: boolean } | null>(null); const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent) => { e.preventDefault(); setBusy(true); try { const r = await api<{ url: string; emailed: boolean }>('/auth/admin/invite', { json: { ...f, name: f.name || undefined, advertiserId: f.advertiserId || undefined } }); setRes(r); onDone(r.emailed ? `Invite emailed to ${f.email}` : 'Invite link ready — share it yourself'); } catch (x) { onErr(errText(x)); } finally { setBusy(false); } };
  return <form className="card" onSubmit={send}><h2 style={{ marginTop: 0 }}>Invite someone<InfoTip k="Invites" /></h2>
    <div className="seg small-seg" role="tablist" aria-label="Invite as">{(['team', 'advertiser'] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={f.as === k} className={f.as === k ? 'on' : ''} onClick={() => setF({ ...f, as: k })}><b>{k === 'team' ? 'Team member' : 'Advertiser'}</b></button>)}</div>
    <div className="dpr"><div className="field"><label htmlFor="in-email">Email</label><input id="in-email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div><div className="field"><label htmlFor="in-name">Name <span className="muted">(optional)</span></label><input id="in-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div></div>
    {f.as === 'team' ? <div className="dpr" style={{ alignItems: 'start' }}><div className="field"><label htmlFor="in-lvl">Access level</label><select id="in-lvl" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>{LEVELS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
      <div className="field"><label htmlFor="in-org">Brands <span className="muted">(empty = all)</span></label><select id="in-org" multiple value={f.organizationIds} onChange={(e) => setF({ ...f, organizationIds: [...e.target.selectedOptions].map((o) => o.value) })} style={{ minHeight: 70 }}>{orgs.data?.map((o) => <option key={o._id} value={o._id}>{o.name}</option>)}</select></div></div>
      : <div className="dpr"><div className="field"><label htmlFor="in-adv">Advertiser</label><select id="in-adv" value={f.advertiserId} onChange={(e) => setF({ ...f, advertiserId: e.target.value })}><option value="">New advertiser (from their name)</option>{advs.data?.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</select></div>
        <div className="field"><label htmlFor="in-role">Role</label><select id="in-role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="owner">Owner (can create ads, pay)</option><option value="viewer">Viewer (reports only)</option></select></div></div>}
    <button className="btn p" disabled={busy}>{busy ? 'Creating…' : 'Create invite'}</button>
    {res && <div style={{ marginTop: 12 }}><ShareLink url={res.url} what="Your SampBuzz invite" note={res.emailed ? 'Emailed ✓ — you can also share the link. Works once, for 7 days.' : 'Email is not set up — copy or WhatsApp this link. Works once, for 7 days.'} /></div>}
  </form>;
}

function Requests({ list, loading, onChange, onMsg, onErr }: { list: Acc[]; loading: boolean; onChange: () => void; onMsg: (m: string) => void; onErr: (e: string) => void }) {
  const advs = useApi<Adv[]>('/ads/advertisers');
  const [pick, setPick] = useState<Record<string, { as: 'team' | 'advertiser'; level: string; advertiserId: string }>>({});
  useEffect(() => { setPick((p) => Object.fromEntries(list.map((a) => [a.id, p[a.id] || { as: a.kind, level: 'executive', advertiserId: '' }]))); }, [list]);
  const act = async (a: Acc, what: 'approve' | 'reject') => { try { const p = pick[a.id]; await api(`/auth/admin/accounts/${a.id}/${what}`, { json: what === 'approve' ? { as: p.as, level: p.level, advertiserId: p.advertiserId || undefined } : {} }); onMsg(what === 'approve' ? `${a.email} approved — they got an email` : `${a.email} rejected`); onChange(); } catch (x) { onErr(errText(x)); } };
  return <div className="card" style={{ marginTop: 16 }}><h2 style={{ marginTop: 0 }}>Waiting for approval <span className="badge">{list.length}</span><InfoTip k="Approvals" /></h2>
    {loading ? <p className="muted">Loading…</p> : !list.length ? <Empty>No one is waiting. New sign-ups appear here{' '}— you also get an email when email is set up.</Empty> :
      <div className="tscroll acc-req"><table><thead><tr><th>Person</th><th>Asked for</th><th>Email</th><th>Give access as</th><th /></tr></thead><tbody>{list.map((a) => { const p = pick[a.id] || { as: a.kind, level: 'executive', advertiserId: '' }; const set = (x: Partial<typeof p>) => setPick({ ...pick, [a.id]: { ...p, ...x } });
        return <tr key={a.id}><td><b>{a.name || '—'}</b><div className="small muted">{a.email}{a.company ? ` · ${a.company}` : ''}{a.phone ? ` · ${a.phone}` : ''}</div><div className="small muted">{when(a.createdAt)}</div></td>
          <td>{a.kind === 'advertiser' ? 'Advertiser' : 'Team'}</td><td>{a.emailVerified ? <span className="badge b-ok">confirmed</span> : <span className="badge b-warn">not confirmed</span>}</td>
          <td><div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><select aria-label="Access type" value={p.as} onChange={(e) => set({ as: e.target.value as 'team' | 'advertiser' })}><option value="team">Team</option><option value="advertiser">Advertiser</option></select>
            {p.as === 'team' ? <select aria-label="Level" value={p.level} onChange={(e) => set({ level: e.target.value })}>{LEVELS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select> : <select aria-label="Advertiser" value={p.advertiserId} onChange={(e) => set({ advertiserId: e.target.value })}><option value="">New: {a.company || a.name}</option>{advs.data?.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</select>}</div></td>
          <td><div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><button className="btn p" onClick={() => void act(a, 'approve')}>Approve</button><button className="btn" onClick={() => void act(a, 'reject')}>Reject</button></div></td></tr>; })}</tbody></table></div>}
  </div>;
}

function Accounts({ list, onChange, onMsg, onErr }: { list: Acc[]; onChange: () => void; onMsg: (m: string) => void; onErr: (e: string) => void }) {
  const [q, setQ] = useState(''); const [link, setLink] = useState<{ email: string; url: string; emailed: boolean } | null>(null);
  const act = async (a: Acc, what: string) => { try { if (what === 'reset-link') { const r = await api<{ url: string; emailed: boolean }>(`/auth/admin/accounts/${a.id}/reset-link`, { json: {} }); setLink({ email: a.email, ...r }); return; } await api(`/auth/admin/accounts/${a.id}/${what}`, { json: {} }); onMsg({ disable: 'Account switched off and signed out', enable: 'Account switched on', unlock: 'Account unlocked', 'reset-2fa': '2-step verification reset — they set it up again at next sign-in' }[what] || 'Done'); onChange(); } catch (x) { onErr(errText(x)); } };
  const rows = list.filter((a) => !q || `${a.name} ${a.email} ${a.company}`.toLowerCase().includes(q.toLowerCase()));
  return <div className="card" style={{ marginTop: 16 }}><div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>All accounts<InfoTip k="Accounts" /></h2><input className="btn" type="search" aria-label="Search accounts" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {link && <div className="sug" style={{ margin: '12px 0' }}><b>Password reset link for {link.email}</b> {link.emailed ? '(also emailed)' : '(email not set up — share it yourself)'}<ShareLink url={link.url} what="Set a new SampBuzz password" note="Works once, for 30 minutes." /><button className="btn" onClick={() => setLink(null)}>Done</button></div>}
    {!rows.length ? <Empty>No built-in accounts yet. People who sign up or accept an invite appear here.</Empty> :
      <div className="tscroll"><table><thead><tr><th>Person</th><th>Type</th><th>Status</th><th>Last sign-in</th><th>Actions</th></tr></thead><tbody>{rows.map((a) => <tr key={a.id}>
        <td><b>{a.name || '—'}</b><div className="small muted">{a.email}{a.company ? ` · ${a.company}` : ''}</div>{a.note && <div className="small muted">{a.note}</div>}</td>
        <td>{a.kind === 'advertiser' ? 'Advertiser' : 'Team'}</td>
        <td><span className={`badge ${STATUS_TONE[a.status]}`}>{a.status}</span>{a.locked && <span className="badge b-bad" style={{ marginLeft: 4 }}>locked</span>}<div className="small muted" style={{ marginTop: 3 }}>{a.mfa ? '🔐 2-step on' : '2-step off'}{a.providers?.length ? ` · ${a.providers.map((x) => (x === 'google' ? 'Google' : 'Microsoft')).join(', ')}` : ''}</div></td>
        <td className="small">{a.lastLoginAt ? when(a.lastLoginAt) : 'never'}</td>
        <td><div className="row" style={{ gap: 6 }}><button className="btn" onClick={() => void act(a, 'reset-link')}>Reset password link</button>{a.locked && <button className="btn" onClick={() => void act(a, 'unlock')}>Unlock</button>}{a.mfa && <button className="btn" onClick={() => { if (window.confirm(`Reset 2-step verification for ${a.email}? Use this only if they lost their phone and recovery codes — they will set it up again.`)) void act(a, 'reset-2fa'); }}>Reset 2-step</button>}{a.status === 'active' ? <button className="btn" onClick={() => void act(a, 'disable')}>Switch off</button> : <button className="btn" onClick={() => void act(a, 'enable')}>Switch on</button>}</div></td></tr>)}</tbody></table></div>}
  </div>;
}
