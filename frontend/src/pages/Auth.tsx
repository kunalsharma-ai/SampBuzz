// Public sign-in, sign-up, forgot/reset password, email confirmation and invite pages.
// Everything here talks to the built-in accounts API (/api/v1/auth/*); SampGuard is an extra button.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError } from '../api';
import { saveLocal, signInSso, ssoConfigured } from '../auth';
import { Logo } from '../shell';

type Cfg = { signup: 'off' | 'approval' | 'open_advertiser'; verifyEmail: boolean; brand: string; sso: boolean; emailReady: boolean; social?: { google: boolean; microsoft: boolean } };
type Mfa = { mfaToken: string; methods: string[]; email?: string; remember: boolean };
const msgOf = (e: unknown) => ((e as ApiError)?.body as { message?: string })?.message || 'Something went wrong. Please try again.';
const codeOf = (e: unknown) => ((e as ApiError)?.body as { error?: string })?.error || '';
const q = (k: string) => new URLSearchParams(window.location.search).get(k) || '';
const go = (p: string) => { window.location.href = p; };

function useCfg() {
  const [c, setC] = useState<Cfg | null>(null);
  useEffect(() => { api<Cfg>('/auth/config').then(setC).catch(() => setC({ signup: 'off', verifyEmail: false, brand: 'SampBuzz', sso: true, emailReady: false, social: { google: false, microsoft: false } })); }, []);
  return c;
}

// Only one logo is mounted at a time: the SVG's gradient ids break if a hidden copy comes first.
function useNarrow() {
  const mq = '(max-width: 860px)'; const [n, setN] = useState(() => window.matchMedia(mq).matches);
  useEffect(() => { const m = window.matchMedia(mq); const f = () => setN(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return n;
}
export function AuthShell({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  const narrow = useNarrow();
  return <div className="auth">
    <aside className="auth-side" aria-hidden="true">
      <div className="auth-brand">{!narrow && <Logo />}<div><b>SampBuzz</b><small>Marketing OS · by Sampledge</small></div></div>
      <div className="auth-pitch"><h2>All your marketing,<br />one calm place.</h2>
        <ul><li><i>✦</i>Post to every social page at once</li><li><i>✦</i>Design, resize and animate creatives</li><li><i>✦</i>Run ads on your sites, app, email and WhatsApp</li><li><i>✦</i>Clear reports, GST invoices and proof of ads</li></ul></div>
      <div className="auth-orbs"><span /><span /><span /></div>
      <small className="auth-foot">Secure sign-in · encrypted passwords · your own server</small>
    </aside>
    <main className="auth-main"><div className="auth-card">
      {narrow && <div className="auth-mlogo"><Logo /><b>SampBuzz</b></div>}
      <h1>{title}</h1>{sub && <p className="auth-sub">{sub}</p>}
      {children}
    </div></main>
  </div>;
}

const rules = (p: string) => [
  { ok: p.length >= 10, t: 'At least 10 characters' },
  { ok: /[a-zA-Z]/.test(p) && /[0-9\W_]/.test(p), t: 'Letters plus a number or symbol' },
  { ok: /[A-Z]/.test(p) && /[a-z]/.test(p), t: 'Upper and lower case (recommended)' },
];
export function PasswordField({ id, label, value, onChange, meter, auto }: { id: string; label: string; value: string; onChange: (v: string) => void; meter?: boolean; auto: string }) {
  const [show, setShow] = useState(false);
  const r = rules(value); const score = r.filter((x) => x.ok).length + (value.length >= 14 ? 1 : 0);
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="pw"><input id={id} type={show ? 'text' : 'password'} value={value} autoComplete={auto} required onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="pw-eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></div>
    {meter && value && <><div className="pw-meter" aria-hidden="true">{[0, 1, 2, 3].map((i) => <span key={i} className={i < score ? `on s${score}` : ''} />)}</div>
      <ul className="pw-rules">{r.map((x) => <li key={x.t} className={x.ok ? 'ok' : ''}>{x.ok ? '✓' : '•'} {x.t}</li>)}</ul></>}
  </div>;
}
const Alert = ({ kind, children }: { kind: 'ok' | 'err' | 'info'; children: ReactNode }) => <div className={`auth-alert ${kind}`} role={kind === 'err' ? 'alert' : 'status'}>{children}</div>;

const G_ICON = <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>;
const M_ICON = <svg viewBox="0 0 23 23" width="17" height="17" aria-hidden="true"><path fill="#f35325" d="M1 1h10v10H1z" /><path fill="#81bc06" d="M12 1h10v10H12z" /><path fill="#05a6f0" d="M1 12h10v10H1z" /><path fill="#ffba08" d="M12 12h10v10H12z" /></svg>;
function SocialButtons({ cfg, as, remember, verb }: { cfg: Cfg | null; as?: string; remember?: boolean; verb: string }) {
  if (!cfg?.social?.google && !cfg?.social?.microsoft) return null;
  const href = (p: string) => `/api/v1/auth/social/${p}/start?${new URLSearchParams({ ...(as ? { as } : {}), remember: remember ? '1' : '0' })}`;
  return <div className="social">
    {cfg.social.google && <a className="btn social-b" href={href('google')}>{G_ICON}<span>{verb} with Google</span></a>}
    {cfg.social.microsoft && <a className="btn social-b" href={href('microsoft')}>{M_ICON}<span>{verb} with Microsoft</span></a>}
    <div className="auth-or"><span>or use your email</span></div>
  </div>;
}

// Second step of sign-in: authenticator code, email code or a recovery code.
export function MfaStep({ m, onBack }: { m: Mfa; onBack: () => void }) {
  const first = m.methods.includes('totp') ? 'totp' : m.methods.includes('email') ? 'email' : 'recovery';
  const [method, setMethod] = useState(first); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [info, setInfo] = useState('');
  const sentOnce = useRef(false);
  const sendEmail = async () => { setErr(''); try { setInfo((await api<{ message: string }>('/auth/mfa/email-code', { json: { mfaToken: m.mfaToken } })).message); } catch (x) { setErr(msgOf(x)); } };
  useEffect(() => { if (method === 'email' && !sentOnce.current) { sentOnce.current = true; void sendEmail(); } }, [method]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const r = await api<{ token: string; expiresIn: number; recoveryLeft?: number }>('/auth/mfa/verify', { json: { mfaToken: m.mfaToken, method, code } }); saveLocal(r.token, r.expiresIn, m.remember); go(q('next') || '/'); }
    catch (x) { setErr(msgOf(x)); if (codeOf(x) === 'mfa_expired') setTimeout(onBack, 1500); } finally { setBusy(false); }
  };
  const label = { totp: 'Code from your authenticator app', email: `Code we emailed to ${m.email || 'you'}`, recovery: 'One of your recovery codes' }[method];
  return <AuthShell title="2-step verification" sub="One more step to keep your account safe.">
    <div className="mfa-ico" aria-hidden="true">🔐</div>
    <form onSubmit={submit} className="auth-form">
      {err && <Alert kind="err">{err}</Alert>}{info && method === 'email' && <Alert kind="ok">{info}</Alert>}
      <div className="field"><label htmlFor="mfa-code">{label}</label>
        <input id="mfa-code" className={method === 'recovery' ? '' : 'otp'} inputMode={method === 'recovery' ? 'text' : 'numeric'} autoComplete="one-time-code" autoFocus required value={code} maxLength={method === 'recovery' ? 12 : 6} placeholder={method === 'recovery' ? 'abcd-efgh' : '••••••'} onChange={(e) => setCode(method === 'recovery' ? e.target.value : e.target.value.replace(/\D/g, ''))} /></div>
      <button className="btn p auth-btn" disabled={busy}>{busy ? 'Checking…' : 'Verify'}</button>
    </form>
    <div className="mfa-alt">
      {m.methods.includes('totp') && method !== 'totp' && <button className="linkb" onClick={() => { setMethod('totp'); setCode(''); }}>Use authenticator app</button>}
      {m.methods.includes('email') && method !== 'email' && <button className="linkb" onClick={() => { setMethod('email'); setCode(''); }}>Email me a code</button>}
      {method === 'email' && <button className="linkb" onClick={() => void sendEmail()}>Send the code again</button>}
      {m.methods.includes('recovery') && method !== 'recovery' && <button className="linkb" onClick={() => { setMethod('recovery'); setCode(''); }}>Use a recovery code</button>}
    </div>
    <p className="auth-alt small muted">Lost your phone and recovery codes? Ask your administrator to reset your 2-step verification.</p>
    <p className="auth-alt"><button className="linkb" onClick={onBack}>← Back to sign in</button></p>
  </AuthShell>;
}

// ── Sign in ─────────────────────────────────────────────────────────────────
export function Login() {
  const cfg = useCfg();
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [code, setCode] = useState(''); const [info, setInfo] = useState('');
  const [mfa, setMfa] = useState<Mfa | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(''); setInfo('');
    try { const r = await api<{ token?: string; expiresIn?: number; mfa?: boolean; mfaToken?: string; methods?: string[]; email?: string }>('/auth/login', { json: { email, password: pw, remember } });
      if (r.mfa && r.mfaToken) { setMfa({ mfaToken: r.mfaToken, methods: r.methods || [], email: r.email, remember }); return; }
      saveLocal(r.token!, r.expiresIn!, remember); go(q('next') || '/'); }
    catch (x) { setErr(msgOf(x)); setCode(codeOf(x)); } finally { setBusy(false); }
  };
  if (mfa) return <MfaStep m={mfa} onBack={() => { setMfa(null); setPw(''); }} />;
  const resend = async () => { try { const r = await api<{ message: string }>('/auth/resend', { json: { email } }); setInfo(r.message); setErr(''); } catch (x) { setErr(msgOf(x)); } };
  return <AuthShell title="Welcome back" sub="Sign in to continue to SampBuzz.">
    <SocialButtons cfg={cfg} remember={remember} verb="Continue" />
    <form onSubmit={submit} className="auth-form">
      {err && <Alert kind="err">{err}{code === 'verify_email' && <> <button type="button" className="linkb" onClick={() => void resend()}>Send the link again</button></>}{code === 'locked' && <> <a href="/forgot">Reset password</a></>}</Alert>}
      {info && <Alert kind="ok">{info}</Alert>}
      <div className="field"><label htmlFor="li-email">Email</label><input id="li-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" /></div>
      <PasswordField id="li-pw" label="Password" value={pw} onChange={setPw} auto="current-password" />
      <div className="auth-row"><label className="chk"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Keep me signed in</label><a href="/forgot">Forgot password?</a></div>
      <button className="btn p auth-btn" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
    {ssoConfigured() && cfg?.sso !== false && <><div className="auth-or"><span>or</span></div><button className="btn auth-btn" onClick={() => void signInSso()}>Sign in with SampGuard (SSO)</button></>}
    {cfg && cfg.signup !== 'off' && <p className="auth-alt">New to SampBuzz? <a href="/signup">Create an account</a></p>}
    {cfg?.signup === 'off' && <p className="auth-alt muted">Need access? Ask your administrator for an invite.</p>}
  </AuthShell>;
}

// ── Sign up ─────────────────────────────────────────────────────────────────
export function Signup() {
  const cfg = useCfg();
  const [kind, setKind] = useState<'advertiser' | 'team'>(q('as') === 'team' ? 'team' : q('as') === 'advertiser' ? 'advertiser' : 'advertiser');
  const [f, setF] = useState({ name: '', email: '', company: '', phone: '', website: '' }); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    if (pw !== pw2) return setErr('The two passwords do not match.');
    setBusy(true);
    try { const r = await api<{ message: string }>('/auth/signup', { json: { ...f, company: f.company || undefined, phone: f.phone || undefined, website: f.website || undefined, password: pw, kind } }); setDone(r.message); }
    catch (x) { setErr(msgOf(x)); } finally { setBusy(false); }
  };
  if (cfg?.signup === 'off') return <AuthShell title="Sign-up is closed" sub="New accounts are added by invite."><Alert kind="info">Ask your SampBuzz administrator to send you an invite link.</Alert><p className="auth-alt"><a href="/">Back to sign in</a></p></AuthShell>;
  if (done) return <AuthShell title="Almost there!" sub={null}><div className="auth-done"><div className="auth-tick">✓</div><p>{done}</p></div><p className="auth-alt"><a href="/">Back to sign in</a></p></AuthShell>;
  const approval = cfg && (cfg.signup === 'approval' || kind === 'team');
  return <AuthShell title="Create your account" sub={approval ? 'An administrator approves new accounts — you’ll get an email when yours is ready.' : 'Start running and tracking your ads in minutes.'}>
    <div className="seg" role="tablist" aria-label="Account type">
      <button type="button" role="tab" aria-selected={kind === 'advertiser'} className={kind === 'advertiser' ? 'on' : ''} onClick={() => setKind('advertiser')}><b>I want to advertise</b><small>Run ads, see reports, pay online</small></button>
      <button type="button" role="tab" aria-selected={kind === 'team'} className={kind === 'team' ? 'on' : ''} onClick={() => setKind('team')}><b>I’m on the team</b><small>Staff, agency or freelancer</small></button>
    </div>
    <SocialButtons cfg={cfg} as={kind} remember verb="Sign up" />
    <form onSubmit={submit} className="auth-form">
      {err && <Alert kind="err">{err}</Alert>}
      <div className="auth-2"><div className="field"><label htmlFor="su-name">Full name</label><input id="su-name" autoComplete="name" required minLength={2} value={f.name} onChange={set('name')} /></div>
        <div className="field"><label htmlFor="su-phone">Mobile <span className="muted">(optional)</span></label><input id="su-phone" type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} placeholder="+91" /></div></div>
      <div className="field"><label htmlFor="su-email">Work email</label><input id="su-email" type="email" autoComplete="email" required value={f.email} onChange={set('email')} placeholder="you@company.com" /></div>
      <div className="field"><label htmlFor="su-co">{kind === 'advertiser' ? 'Company / brand name' : 'Company'} {kind === 'team' && <span className="muted">(optional)</span>}</label><input id="su-co" autoComplete="organization" required={kind === 'advertiser'} value={f.company} onChange={set('company')} /></div>
      <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set('website')} name="website" />
      <PasswordField id="su-pw" label="Password" value={pw} onChange={setPw} meter auto="new-password" />
      <PasswordField id="su-pw2" label="Confirm password" value={pw2} onChange={setPw2} auto="new-password" />
      <button className="btn p auth-btn" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
    </form>
    <p className="auth-alt">Already have an account? <a href="/">Sign in</a></p>
  </AuthShell>;
}

// ── Forgot / reset ──────────────────────────────────────────────────────────
export function Forgot() {
  const [email, setEmail] = useState(''); const [busy, setBusy] = useState(false); const [res, setRes] = useState<{ message: string; emailReady: boolean } | null>(null); const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setErr(''); try { setRes(await api('/auth/forgot', { json: { email } })); } catch (x) { setErr(msgOf(x)); } finally { setBusy(false); } };
  return <AuthShell title="Forgot your password?" sub="No problem. Enter your email and we’ll send you a link to choose a new one.">
    {res ? <><Alert kind={res.emailReady ? 'ok' : 'info'}>{res.message}</Alert>
      <ol className="auth-steps"><li>Open the email from SampBuzz.</li><li>Click <b>Choose a new password</b> (the link works for 30 minutes).</li><li>Sign in with your new password.</li></ol>
      <button className="btn auth-btn" onClick={() => setRes(null)}>Send again</button></>
      : <form onSubmit={submit} className="auth-form">{err && <Alert kind="err">{err}</Alert>}
        <div className="field"><label htmlFor="fg-email">Email</label><input id="fg-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" /></div>
        <button className="btn p auth-btn" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button></form>}
    <p className="auth-alt"><a href="/">Back to sign in</a></p>
  </AuthShell>;
}
export function Reset() {
  const token = q('token'); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState('');
  const submit = async (e: FormEvent) => { e.preventDefault(); setErr(''); if (pw !== pw2) return setErr('The two passwords do not match.'); setBusy(true); try { setDone((await api<{ message: string }>('/auth/reset', { json: { token, password: pw } })).message); } catch (x) { setErr(msgOf(x)); } finally { setBusy(false); } };
  if (!token) return <AuthShell title="Link is incomplete"><Alert kind="err">Open the full link from your email, or ask for a new one.</Alert><p className="auth-alt"><a href="/forgot">Get a new link</a></p></AuthShell>;
  if (done) return <AuthShell title="Password changed"><div className="auth-done"><div className="auth-tick">✓</div><p>{done}</p></div><a className="btn p auth-btn" href="/">Sign in</a></AuthShell>;
  return <AuthShell title="Choose a new password" sub="Make it something only you know. Other signed-in devices will be signed out.">
    <form onSubmit={submit} className="auth-form">{err && <Alert kind="err">{err}{/expired|used/.test(err) && <> <a href="/forgot">Get a new link</a></>}</Alert>}
      <PasswordField id="rs-pw" label="New password" value={pw} onChange={setPw} meter auto="new-password" />
      <PasswordField id="rs-pw2" label="Confirm new password" value={pw2} onChange={setPw2} auto="new-password" />
      <button className="btn p auth-btn" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button></form>
  </AuthShell>;
}

// ── Email confirmation ──────────────────────────────────────────────────────
export function Verify() {
  const [r, setR] = useState<{ ok: boolean; message: string } | null>(null); const ran = useRef(false);
  useEffect(() => { if (ran.current) return; ran.current = true; api<{ message: string }>('/auth/verify', { json: { token: q('token') } }).then((x) => setR({ ok: true, message: x.message })).catch((x) => setR({ ok: false, message: msgOf(x) })); }, []);
  return <AuthShell title={r ? (r.ok ? 'Email confirmed' : 'Link problem') : 'Confirming your email…'}>
    {!r ? <div className="auth-spin" aria-label="Loading" /> : r.ok ? <div className="auth-done"><div className="auth-tick">✓</div><p>{r.message}</p></div> : <Alert kind="err">{r.message}</Alert>}
    {r && <a className="btn p auth-btn" href="/">Go to sign in</a>}
  </AuthShell>;
}

// ── Invite ──────────────────────────────────────────────────────────────────
export function Invite() {
  const token = q('token');
  const [info, setInfo] = useState<{ email: string; name: string; as: string; hasAccount: boolean } | null>(null); const [err, setErr] = useState(''); const [done, setDone] = useState('');
  const [name, setName] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ email: string; name: string; as: string; hasAccount: boolean }>(`/auth/invite/${encodeURIComponent(token)}`).then((x) => { setInfo(x); setName(x.name); }).catch((x) => setErr(msgOf(x))); }, [token]);
  const submit = async (e: FormEvent) => { e.preventDefault(); setErr(''); if (!info?.hasAccount && pw !== pw2) return setErr('The two passwords do not match.'); setBusy(true); try { setDone((await api<{ message: string }>('/auth/invite/accept', { json: { token, name: name || undefined, password: pw || undefined } })).message); } catch (x) { setErr(msgOf(x)); } finally { setBusy(false); } };
  if (done) return <AuthShell title="Welcome aboard!"><div className="auth-done"><div className="auth-tick">✓</div><p>{done}</p></div><a className="btn p auth-btn" href="/">Sign in</a></AuthShell>;
  if (!info) return <AuthShell title={err ? 'Invite problem' : 'Opening your invite…'}>{err ? <Alert kind="err">{err}</Alert> : <div className="auth-spin" aria-label="Loading" />}</AuthShell>;
  return <AuthShell title="You’re invited" sub={<>Join SampBuzz {info.as === 'advertiser' ? 'to run and track your ads' : 'as part of the team'} with <b>{info.email}</b>.</>}>
    <form onSubmit={submit} className="auth-form">{err && <Alert kind="err">{err}</Alert>}
      {info.hasAccount ? <Alert kind="info">You already have an account — accept to add this access, then sign in with your usual password.</Alert> : <>
        <div className="field"><label htmlFor="iv-name">Full name</label><input id="iv-name" autoComplete="name" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <PasswordField id="iv-pw" label="Choose a password" value={pw} onChange={setPw} meter auto="new-password" />
        <PasswordField id="iv-pw2" label="Confirm password" value={pw2} onChange={setPw2} auto="new-password" /></>}
      <button className="btn p auth-btn" disabled={busy}>{busy ? 'Joining…' : 'Accept invite'}</button></form>
  </AuthShell>;
}

// Landing page after Google / Microsoft: the result comes in the URL fragment (never sent to servers or logs).
export function AuthDone() {
  const f = Object.fromEntries(new URLSearchParams(window.location.hash.slice(1)));
  const [mfa, setMfa] = useState<Mfa | null>(f.mfa ? { mfaToken: f.mfa, methods: (f.methods || '').split(',').filter(Boolean), email: f.email, remember: true } : null);
  useEffect(() => {
    history.replaceState(null, '', '/auth/done');
    if (f.token) { saveLocal(f.token, Number(f.exp) || 43200, f.remember === '1'); go('/'); }
    if (f.linked) setTimeout(() => go('/?security=1'), 1200);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (mfa) return <MfaStep m={mfa} onBack={() => { setMfa(null); go('/'); }} />;
  if (f.token) return <AuthShell title="Signing you in…"><div className="auth-spin" aria-label="Loading" /></AuthShell>;
  if (f.linked) return <AuthShell title="Connected"><div className="auth-done"><div className="auth-tick">✓</div><p>Your {f.linked === 'google' ? 'Google' : 'Microsoft'} account is connected. Taking you back…</p></div></AuthShell>;
  if (f.pending) return <AuthShell title={f.pending === 'verify' ? 'Confirm your email' : 'Almost there!'}><div className="auth-done"><div className="auth-tick">✓</div><p>{f.pending === 'verify' ? 'We sent you a link to confirm your email. Open it to continue.' : 'Your account was created. An administrator will approve it — you will get an email when it is ready.'}</p></div><a className="btn p auth-btn" href="/">Back to sign in</a></AuthShell>;
  return <AuthShell title="Sign-in problem"><Alert kind="err">{f.error || 'Something went wrong. Please try again.'}</Alert><a className="btn p auth-btn" href="/">Back to sign in</a></AuthShell>;
}

export const PUBLIC_AUTH: Record<string, () => JSX.Element> = { '/auth/done': AuthDone, '/signup': Signup, '/forgot': Forgot, '/reset': Reset, '/verify': Verify, '/invite': Invite };
