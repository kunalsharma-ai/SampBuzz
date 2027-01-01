// "My security": password, 2-step verification (authenticator app / email codes / recovery codes)
// and Google / Microsoft sign-in. Also used full-screen when an admin rule requires 2-step setup.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { saveLocal, signOut, usingLocal } from '../auth';
import { Err, errText } from '../ui';
import { AuthShell, PasswordField } from './Auth';

type St = { totp: boolean; email: boolean; recoveryLeft: number; required: boolean; emailReady: boolean; hasPassword: boolean; identities: { provider: string; email: string; at: string }[]; social: { google: boolean; microsoft: boolean } };
const PROV: Record<string, string> = { google: 'Google', microsoft: 'Microsoft' };
const keep = (r: { token?: string; expiresIn?: number }) => { if (r.token && r.expiresIn) saveLocal(r.token, r.expiresIn, !!localStorage.getItem('sb_token')); };

function Codes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = `SampBuzz recovery codes (each works once)\n\n${codes.join('\n')}`;
  return <div className="codes"><b>Save your recovery codes</b><p className="small muted">If you lose your phone, each of these codes signs you in once. Keep them somewhere safe — they won’t be shown again.</p>
    <ol className="codes-grid">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ol>
    <div className="row" style={{ gap: 6 }}><button className="btn" onClick={() => void navigator.clipboard.writeText(text)}>Copy</button><a className="btn" download="sampbuzz-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}>Download</a><button className="btn p" onClick={onDone}>I saved them</button></div></div>;
}

function TotpSetup({ onDone }: { onDone: (codes: string[] | null) => void }) {
  const [d, setD] = useState<{ secret: string; qrSvg: string } | null>(null); const [code, setCode] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ secret: string; qrSvg: string }>('/auth/2fa/totp/start', { json: {} }).then(setD).catch((e) => setErr(errText(e))); }, []);
  const confirm = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setErr(''); try { const r = await api<{ recoveryCodes: string[] | null; token?: string; expiresIn?: number }>('/auth/2fa/totp/confirm', { json: { code } }); keep(r); onDone(r.recoveryCodes); } catch (x) { setErr(errText(x)); } finally { setBusy(false); } };
  return <form className="totp" onSubmit={confirm}><Err e={err} />
    <ol className="totp-steps">
      <li>Install an authenticator app on your phone — <b>Google Authenticator</b>, <b>Microsoft Authenticator</b> or <b>Authy</b> (all free).</li>
      <li>In the app, tap <b>+</b> and scan this QR code.{d && <div className="qr" dangerouslySetInnerHTML={{ __html: d.qrSvg }} />}{d && <div className="small muted">Can’t scan? Enter this key: <code>{d.secret}</code></div>}</li>
      <li>Type the 6-digit code the app shows:<input className="otp" inputMode="numeric" autoComplete="one-time-code" aria-label="6-digit code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="••••••" /></li>
    </ol>
    <button className="btn p" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Turn on'}</button></form>;
}

function EmailSetup({ onDone }: { onDone: (codes: string[] | null) => void }) {
  const [sent, setSent] = useState(''); const [code, setCode] = useState(''); const [err, setErr] = useState('');
  const start = async () => { setErr(''); try { setSent((await api<{ message: string }>('/auth/2fa/email/start', { json: {} })).message); } catch (x) { setErr(errText(x)); } };
  const confirm = async (e: FormEvent) => { e.preventDefault(); setErr(''); try { const r = await api<{ recoveryCodes: string[] | null; token?: string; expiresIn?: number }>('/auth/2fa/email/confirm', { json: { code } }); keep(r); onDone(r.recoveryCodes); } catch (x) { setErr(errText(x)); } };
  return <form className="totp" onSubmit={confirm}><Err e={err} />
    {!sent ? <><p className="small">We’ll send a 6-digit code to your email each time you sign in.</p><button type="button" className="btn p" onClick={() => void start()}>Send a test code</button></> : <>
      <p className="small">{sent}</p><input className="otp" inputMode="numeric" autoComplete="one-time-code" aria-label="6-digit code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="••••••" />
      <div className="row" style={{ gap: 6, marginTop: 8 }}><button className="btn p" disabled={code.length !== 6}>Turn on</button><button type="button" className="btn" onClick={() => void start()}>Send again</button></div></>}</form>;
}

function TwoStep({ st, reload, onCodes }: { st: St; reload: () => void; onCodes?: (open: boolean) => void }) {
  const [open, setOpen] = useState<'' | 'totp' | 'email'>(''); const [codes, setCodes] = useState<string[] | null>(null); const [err, setErr] = useState(''); const [off, setOff] = useState<'' | 'totp' | 'email'>(''); const [pw, setPw] = useState('');
  const done = (c: string[] | null) => { setOpen(''); if (c) { setCodes(c); onCodes?.(true); } reload(); };
  const disable = async (e: FormEvent) => { e.preventDefault(); setErr(''); try { await api('/auth/2fa/disable', { json: { method: off, password: st.hasPassword ? pw : undefined, code: st.hasPassword ? undefined : pw } }); setOff(''); setPw(''); reload(); } catch (x) { setErr(errText(x)); } };
  const regen = async () => { setErr(''); try { setCodes((await api<{ recoveryCodes: string[] }>('/auth/2fa/recovery', { json: {} })).recoveryCodes); reload(); } catch (x) { setErr(errText(x)); } };
  if (codes) return <Codes codes={codes} onDone={() => { setCodes(null); onCodes?.(false); }} />;
  const row = (k: 'totp' | 'email', icon: string, title: string, sub: string, on: boolean, can = true) => <div className="mrow">
    <span className="mico" aria-hidden="true">{icon}</span><div style={{ flex: 1 }}><b>{title}</b> {on && <span className="badge b-ok">on</span>}<div className="small muted">{sub}</div></div>
    {on ? <button className="btn" onClick={() => { setOff(k); setPw(''); }}>Turn off</button> : can ? <button className="btn p" onClick={() => setOpen(k)}>Set up</button> : <span className="small muted">Email not set up</span>}
  </div>;
  return <div><Err e={err} />
    {st.required && !st.totp && !st.email && <div className="sug" style={{ marginBottom: 10 }}>Your administrator requires 2-step verification. Set up at least one method.</div>}
    {open === 'totp' ? <TotpSetup onDone={done} /> : open === 'email' ? <EmailSetup onDone={done} /> : <>
      {row('totp', '📱', 'Authenticator app', 'Most secure. Works offline — a new 6-digit code every 30 seconds.', st.totp)}
      {row('email', '✉️', 'Email codes', 'A 6-digit code is emailed to you when you sign in.', st.email, st.emailReady)}
      {(st.totp || st.email) && <div className="mrow"><span className="mico" aria-hidden="true">🔑</span><div style={{ flex: 1 }}><b>Recovery codes</b><div className="small muted">{st.recoveryLeft} of 10 left — use one if you lose your phone.</div></div><button className="btn" onClick={() => void regen()}>Make new codes</button></div>}
    </>}
    {off && <form className="totp" onSubmit={disable}><b className="small">Turn off {off === 'totp' ? 'the authenticator app' : 'email codes'}</b>
      {st.hasPassword ? <PasswordField id="off-pw" label="Confirm with your password" value={pw} onChange={setPw} auto="current-password" /> : <div className="field"><label htmlFor="off-code">Confirm with an authenticator or recovery code</label><input id="off-code" value={pw} onChange={(e) => setPw(e.target.value)} /></div>}
      <div className="row" style={{ gap: 6 }}><button className="btn p">Turn off</button><button type="button" className="btn" onClick={() => setOff('')}>Cancel</button></div></form>}
  </div>;
}

function Linked({ st, reload }: { st: St; reload: () => void }) {
  const [err, setErr] = useState('');
  const link = async (p: string) => { setErr(''); try { window.location.assign((await api<{ url: string }>(`/auth/social/${p}/link`, { json: {} })).url); } catch (x) { setErr(errText(x)); } };
  const unlink = async (p: string) => { setErr(''); try { await api(`/auth/social/${p}/unlink`, { json: {} }); reload(); } catch (x) { setErr(errText(x)); } };
  const list = (['google', 'microsoft'] as const).filter((p) => st.social[p] || st.identities.some((i) => i.provider === p));
  if (!list.length) return <p className="small muted">Your administrator has not switched on Google or Microsoft sign-in.</p>;
  return <div><Err e={err} />{list.map((p) => { const i = st.identities.find((x) => x.provider === p); return <div key={p} className="mrow"><span className="mico" aria-hidden="true">{p === 'google' ? 'G' : '⊞'}</span><div style={{ flex: 1 }}><b>{PROV[p]}</b>{i && <span className="badge b-ok" style={{ marginLeft: 6 }}>connected</span>}<div className="small muted">{i ? i.email : `Sign in with one click using your ${PROV[p]} account.`}</div></div>{i ? <button className="btn" onClick={() => void unlink(p)}>Disconnect</button> : <button className="btn p" onClick={() => void link(p)}>Connect</button>}</div>; })}</div>;
}

function Password({ st }: { st: St }) {
  const [cur, setCur] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState('');
  const save = async (e: FormEvent) => { e.preventDefault(); setErr(''); if (pw !== pw2) return setErr('The two passwords do not match.'); setBusy(true); try { setDone((await api<{ message: string }>('/auth/change-password', { json: { current: cur, password: pw } })).message); setTimeout(() => void signOut(), 1800); } catch (x) { setErr(errText(x)); } finally { setBusy(false); } };
  if (done) return <div className="sug">{done}</div>;
  return <form onSubmit={save}><Err e={err} />
    {st.hasPassword ? <PasswordField id="cp-cur" label="Current password" value={cur} onChange={setCur} auto="current-password" /> : <p className="small muted">You sign in with Google/Microsoft. Set a password to also sign in with your email.</p>}
    <PasswordField id="cp-new" label={st.hasPassword ? 'New password' : 'Password'} value={pw} onChange={setPw} meter auto="new-password" />
    <PasswordField id="cp-new2" label="Confirm password" value={pw2} onChange={setPw2} auto="new-password" />
    <button className="btn p" disabled={busy}>{busy ? 'Saving…' : st.hasPassword ? 'Change password' : 'Set password'}</button></form>;
}

function useSt() { const [st, setSt] = useState<St | null>(null); const [err, setErr] = useState(''); const reload = () => { api<St>('/auth/2fa').then(setSt).catch((e) => setErr(errText(e))); }; useEffect(reload, []); return { st, err, reload }; }

export function Security({ onClose }: { onClose: () => void }) {
  const { st, err, reload } = useSt(); const [tab, setTab] = useState<'pw' | 'mfa' | 'link'>('mfa');
  const body: ReactNode = !usingLocal() ? <p className="muted">You signed in with SampGuard — your password and 2-step verification are managed there.</p> : err ? <Err e={err} /> : !st ? <p className="muted">Loading…</p> : tab === 'pw' ? <Password st={st} /> : tab === 'mfa' ? <TwoStep st={st} reload={reload} /> : <Linked st={st} reload={reload} />;
  // Portal: the top bar uses a backdrop blur, which would trap a fixed-position dialog inside it.
  return createPortal(<div className="dmodal" role="dialog" aria-modal="true" aria-label="My security" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="dmbox" style={{ maxWidth: 560 }}><div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>My security</h2><button className="btn" onClick={onClose}>Close</button></div>
      {usingLocal() && <div className="seg small-seg" role="tablist" style={{ gridTemplateColumns: 'repeat(3,1fr)', marginTop: 12 }}>{([['mfa', '2-step verification'], ['pw', 'Password'], ['link', 'Google / Microsoft']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><b>{l}</b></button>)}</div>}
      {body}</div></div>, document.body);
}

// Full-screen when an admin rule requires 2-step verification and it isn't set up yet.
export function ForcedMfa() {
  const { st, err, reload } = useSt(); const [codesOpen, setCodesOpen] = useState(false);
  return <AuthShell title="Secure your account" sub="Your administrator asks everyone to use 2-step verification. It takes about a minute.">
    {err ? <Err e={err} /> : !st ? <div className="auth-spin" aria-label="Loading" /> : (st.totp || st.email) && !codesOpen ? <><div className="auth-done"><div className="auth-tick">✓</div><p>All set! Your account is protected.</p></div><a className="btn p auth-btn" href="/">Continue</a></> : <TwoStep st={st} reload={reload} onCodes={setCodesOpen} />}
    <p className="auth-alt"><button className="linkb" onClick={() => void signOut()}>Sign out</button></p>
  </AuthShell>;
}
