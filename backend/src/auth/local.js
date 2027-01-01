// Built-in sign-up, sign-in and forgot-password for SampBuzz — no developer needed to add people.
// Admins choose the sign-up mode in the app (Sign-up & login): off, approval by an admin, or open for
// advertisers. Passwords: scrypt. Sessions: short HS256 JWTs (iss "sampbuzz-local") carrying a password
// version, so a password reset signs out every old session. One-time links (verify, reset, invite) are
// random 32-byte tokens; only their SHA-256 hash is stored, they expire and work once.
// Works alongside SampGuard: the API accepts either token (see combinedVerifier).
import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { SignJWT, jwtVerify, decodeJwt, createRemoteJWKSet } from 'jose';
import QRCode from 'qrcode';
import { newSecret, verifyTotp, otpauthUri, recoveryCodes, hashCode } from './totp.js';
import { hasAtLeast } from './rbac.js';
import { sendEmail, emailReady } from '../lib/mailer.js';
import { currentEnv } from '../lib/appkeys.js';

export const LOCAL_ISS = 'sampbuzz-local';
const LEVELS = ['executive', 'manager', 'organization', 'super_workspace'];
const HOUR = 3600e3;
const TTL = { verify: 48 * HOUR, reset: 0.5 * HOUR, invite: 7 * 24 * HOUR, social: HOUR / 6, mfa_email: HOUR / 6, email_setup: HOUR / 6 };
const MSA_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad'; // personal Microsoft accounts (emails are verified)
const bad = (res, e) => res.status(400).json({ error: 'validation_failed', message: e.issues?.[0]?.message || 'Please check the form', details: e.issues });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ── Passwords ────────────────────────────────────────────────────────────────
const COMMON = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'iloveyou', 'admin123', 'welcome123', 'sampbuzz123', 'letmein123', 'abc12345', '11111111', '00000000']);
export const passwordZ = z.string().min(10, 'Password must be at least 10 characters').max(128, 'Password is too long')
  .refine((p) => /[a-zA-Z]/.test(p) && /[0-9\W_]/.test(p), 'Use letters and at least one number or symbol')
  .refine((p) => !COMMON.has(p.toLowerCase()), 'This password is too common — choose another');
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `s1$${salt.toString('base64')}$${key.toString('base64')}`;
}
export function checkPassword(pw, stored) {
  const [v, s, h] = String(stored || '').split('$');
  const salt = v === 's1' ? Buffer.from(s, 'base64') : crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }); // same work even for unknown emails
  return v === 's1' && crypto.timingSafeEqual(key, Buffer.from(h, 'base64'));
}
// Session signing key: AUTH_SECRET if set, otherwise derived from VAULT_KEY (so no extra setting is needed).
export function authKey(env = process.env) {
  if (env.AUTH_SECRET && env.AUTH_SECRET.length >= 32) return new TextEncoder().encode(env.AUTH_SECRET);
  if (!env.VAULT_KEY) throw new Error('Set VAULT_KEY (or AUTH_SECRET) for built-in sign-in');
  return new Uint8Array(crypto.hkdfSync('sha256', Buffer.from(env.VAULT_KEY, 'base64'), Buffer.from('sampbuzz'), Buffer.from('local-auth-v1'), 32));
}

// Accepts built-in tokens and, when configured, SampGuard tokens.
export function combinedVerifier({ local, oidc }) {
  return async (token) => {
    let iss; try { iss = decodeJwt(token).iss; } catch { throw new Error('bad token'); }
    if (iss === LOCAL_ISS) return local(token);
    if (!oidc) throw new Error('SampGuard sign-in is not configured');
    return oidc(token);
  };
}

const emailLayout = (brand, title, body, cta, url, foot) => `<!doctype html><html><body style="margin:0;background:#f1f4fb;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:linear-gradient(120deg,#4f46e5,#2563eb,#06b6d4);background-color:#4f46e5;padding:22px 28px;color:#fff;font-size:20px;font-weight:700">${esc(brand)}</td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 12px;font-size:22px">${esc(title)}</h1><div style="font-size:15px;line-height:1.6;color:#334155">${body}</div>
${cta ? `<p style="margin:26px 0"><a href="${esc(url)}" style="background:#4f46e5;color:#fff;text-decoration:none;padding:13px 22px;border-radius:10px;font-weight:700;display:inline-block">${esc(cta)}</a></p><p style="font-size:12.5px;color:#64748b">Or paste this link in your browser:<br><span style="word-break:break-all">${esc(url)}</span></p>` : ''}
<p style="font-size:12.5px;color:#64748b;margin-top:22px">${foot}</p></td></tr></table></td></tr></table></body></html>`;

// store: col(name) for accounts, authTokens, authSettings, users, orgMembers, advertisers, advUsers.
export function localAuth({ store, appBaseUrl, publicBaseUrl, vault, env = () => currentEnv(), audit = async () => {}, mail = sendEmail, now = () => Date.now(), attemptsPer15Min = 30, fetchImpl = fetch, jwks = {} }) {
  const A = () => store.col('accounts'), T = () => store.col('authTokens'), S = () => store.col('authSettings');
  const key = () => authKey(env());
  const base = () => String(appBaseUrl || '').replace(/\/$/, '');
  const mailOn = () => emailReady(env());
  const settings = async () => ({ signup: 'approval', verifyEmail: true, autoDomains: [], autoLevel: 'executive', sso: true, brand: 'SampBuzz', mfa: 'optional', google: false, microsoft: false, ...((await S().findOne({ key: 'global' })) || {}) });
  // Without working email nobody can confirm an address, so open sign-ups fall back to admin approval.
  const effective = (s) => ({ ...s, verifyEmail: s.verifyEmail && mailOn(), signup: s.signup === 'open_advertiser' && !mailOn() ? 'approval' : s.signup });

  async function newToken(purpose, data) {
    const raw = crypto.randomBytes(32).toString('base64url');
    await T().create({ hash: sha(raw), purpose, expiresAt: new Date(now() + TTL[purpose]), ...data });
    return raw;
  }
  // Single use: the first request that marks the token used wins.
  async function useToken(raw, purpose) {
    if (!raw || typeof raw !== 'string') return null;
    const t = await T().findOne({ hash: sha(raw), purpose });
    if (!t || t.usedAt || new Date(t.expiresAt).getTime() < now()) return null;
    return T().update({ _id: t._id, usedAt: { $exists: false } }, { usedAt: new Date(now()) });
  }
  async function send(to, subject, title, body, cta, url, foot = 'If you did not ask for this, you can ignore this email.') {
    if (!mailOn()) return false;
    const s = await settings();
    try { await mail(env(), { to, subject, html: emailLayout(s.brand || 'SampBuzz', title, body, cta, url, foot), text: `${title}\n\n${body.replace(/<[^>]+>/g, '')}\n\n${url || ''}`, tag: 'auth' }); return true; } catch { return false; }
  }
  async function session(acc, remember, extra = {}) {
    return new SignJWT({ email: acc.email, name: acc.name, email_verified: !!acc.emailVerified, pv: acc.pv || 1, ...extra })
      .setProtectedHeader({ alg: 'HS256' }).setSubject(`local:${acc._id}`).setIssuer(LOCAL_ISS).setAudience('sampbuzz')
      .setIssuedAt().setExpirationTime(remember ? '30d' : '12h').sign(key());
  }
  async function verify(token) {
    const { payload } = await jwtVerify(token, key(), { issuer: LOCAL_ISS, audience: 'sampbuzz' });
    const acc = await A().findOne({ _id: String(payload.sub).slice(6) });
    if (!acc || acc.status !== 'active' || (acc.pv || 1) !== payload.pv) throw new Error('session ended');
    return { ...payload, email: acc.email, name: acc.name, email_verified: !!acc.emailVerified };
  }

  // Gives an account its SampBuzz access: the user record (same one resolveUser uses), plus a workspace
  // membership (team) or an advertiser with portal access.
  async function ensureUser(acc) {
    const sub = `local:${acc._id}`;
    return (await store.col('users').findOne({ sub })) || store.col('users').create({ sub, email: acc.email, name: acc.name, isConsoleAdmin: false });
  }
  async function grantTeam(acc, workspaceId, level, organizationIds = []) {
    const u = await ensureUser(acc);
    const M = store.col('orgMembers'); const have = await M.findOne({ workspaceId, userId: u._id });
    if (have) await M.update({ _id: have._id }, { level, organizationIds }); else await M.create({ workspaceId, userId: u._id, level, organizationIds, permissions: {} });
  }
  async function grantAdvertiser(acc, workspaceId, advertiserId, role = 'owner') {
    const u = await ensureUser(acc);
    let advId = advertiserId;
    if (!advId) advId = (await store.col('advertisers').create({ workspaceId, name: acc.company || acc.name || acc.email, billingEmail: acc.email, house: false, walletMicros: 0, lifetimeSpendMicros: 0, status: 'active', plan: 'free', trusted: false, freeTrialLeft: 0, defaultModel: 'CPM' }))._id;
    const U = store.col('advUsers'); const have = await U.findOne({ advertiserId: advId, email: acc.email });
    if (have) await U.update({ _id: have._id }, { userId: u._id, role }); else await U.create({ workspaceId, advertiserId: advId, email: acc.email, userId: u._id, role });
    return advId;
  }
  // After the email is confirmed (or straight away when confirmation is off): auto-approve if the rules allow it.
  async function afterVerified(acc) {
    const s = effective(await settings());
    if (acc.status !== 'pending' || !s.workspaceId) return acc;
    const domain = acc.email.split('@')[1];
    if (acc.kind === 'team' && (s.autoDomains || []).map((d) => d.toLowerCase()).includes(domain)) {
      await grantTeam(acc, s.workspaceId, LEVELS.includes(s.autoLevel) ? s.autoLevel : 'executive');
      return A().update({ _id: acc._id }, { status: 'active', note: `auto-approved (${domain})` });
    }
    if (acc.kind === 'advertiser' && s.signup === 'open_advertiser' && acc.emailVerified) {
      await grantAdvertiser(acc, s.workspaceId);
      return A().update({ _id: acc._id }, { status: 'active', note: 'self sign-up (advertiser)' });
    }
    await notifyAdmins(acc, s);
    return acc;
  }
  async function notifyAdmins(acc, s) {
    if (!mailOn() || !s.workspaceId) return;
    const mem = await store.col('orgMembers').find({ workspaceId: s.workspaceId, level: 'super_workspace' });
    const users = [...(mem.length ? await store.col('users').find({ _id: { $in: mem.map((m) => m.userId) } }) : []), ...(await store.col('users').find({ isConsoleAdmin: true }))];
    const to = users.map((u) => u.email).filter(Boolean);
    for (const e of [...new Set(to)].slice(0, 10)) await send(e, `New SampBuzz sign-up: ${acc.name || acc.email}`, 'Someone asked for access', `<b>${esc(acc.name)}</b> (${esc(acc.email)})${acc.company ? ` from <b>${esc(acc.company)}</b>` : ''} signed up as <b>${acc.kind === 'advertiser' ? 'an advertiser' : 'a team member'}</b>.`, 'Review the request', `${base()}/access`, 'You get this because you are an administrator of this workspace.');
  }

  // ── Public routes ───────────────────────────────────────────────────────────
  const pub = express.Router();
  const limit = rateLimit({ windowMs: 15 * 60e3, limit: attemptsPer15Min, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'too_many', message: 'Too many attempts. Please wait a few minutes and try again.' } });
  const emailZ = z.string().trim().toLowerCase().email('Enter a valid email address').max(160);

  pub.get('/auth/config', wrap(async (_req, res) => { const s = effective(await settings()); res.json({ signup: s.signup, verifyEmail: s.verifyEmail, brand: s.brand || 'SampBuzz', sso: s.sso !== false, emailReady: mailOn(), social: { google: socialOn('google', s), microsoft: socialOn('microsoft', s) } }); }));

  pub.post('/auth/signup', limit, wrap(async (req, res) => {
    const p = z.object({ name: z.string().trim().min(2, 'Enter your name').max(80), email: emailZ, password: passwordZ, company: z.string().trim().max(120).optional(), phone: z.string().trim().max(20).optional(), kind: z.enum(['team', 'advertiser']).default('team'), website: z.string().max(0).optional() }).safeParse(req.body);
    if (!p.success) return bad(res, p.error);
    const s = effective(await settings());
    if (s.signup === 'off') return res.status(403).json({ error: 'signup_off', message: 'Sign-up is closed. Ask an administrator for an invite.' });
    const d = p.data; const ok = { ok: true, verify: s.verifyEmail, message: s.verifyEmail ? `We sent a confirmation link to ${d.email}. Open it to continue.` : 'Thanks! An administrator will approve your account — you will be able to sign in after that.' };
    const existing = await A().findOne({ email: d.email });
    if (existing) { // same answer as a new sign-up, so nobody can test which emails have accounts
      const raw = await newToken('reset', { accountId: existing._id, email: existing.email });
      await send(existing.email, 'You already have a SampBuzz account', 'You already have an account', 'Someone (hopefully you) tried to sign up with this email. You can sign in, or set a new password with the button below.', 'Set a new password', `${base()}/reset?token=${raw}`);
      return res.status(201).json(ok);
    }
    let acc = await A().create({ email: d.email, name: d.name, company: d.company, phone: d.phone, kind: d.kind, passHash: hashPassword(d.password), pv: 1, emailVerified: false, status: 'pending', failed: 0, workspaceId: s.workspaceId });
    await audit({ action: 'auth.signup', target: d.email, meta: { kind: d.kind } });
    if (s.verifyEmail) {
      const raw = await newToken('verify', { accountId: acc._id, email: acc.email });
      await send(acc.email, 'Confirm your email for SampBuzz', `Welcome, ${d.name.split(' ')[0]}!`, 'Please confirm your email address to finish signing up.', 'Confirm my email', `${base()}/verify?token=${raw}`, 'This link works once and expires in 48 hours.');
    } else acc = await afterVerified(acc);
    res.status(201).json(acc.status === 'active' ? { ...ok, message: 'Your account is ready — you can sign in now.' } : ok);
  }));

  pub.post('/auth/verify', limit, wrap(async (req, res) => {
    const t = await useToken(req.body?.token, 'verify');
    if (!t) return res.status(400).json({ error: 'link_invalid', message: 'This link has expired or was already used. Sign in, or ask for a new confirmation email.' });
    let acc = await A().update({ _id: t.accountId }, { emailVerified: true });
    if (!acc) return res.status(400).json({ error: 'link_invalid', message: 'Account not found.' });
    acc = await afterVerified(acc);
    res.json({ ok: true, status: acc.status, message: acc.status === 'active' ? 'Email confirmed — your account is ready. Sign in to continue.' : 'Email confirmed. An administrator will approve your account; you will get an email when it is ready.' });
  }));

  pub.post('/auth/resend', limit, wrap(async (req, res) => {
    const e = emailZ.safeParse(req.body?.email); if (!e.success) return bad(res, e.error);
    const acc = await A().findOne({ email: e.data });
    if (acc && !acc.emailVerified && acc.status === 'pending') { const raw = await newToken('verify', { accountId: acc._id, email: acc.email }); await send(acc.email, 'Confirm your email for SampBuzz', 'Confirm your email', 'Here is your new confirmation link.', 'Confirm my email', `${base()}/verify?token=${raw}`); }
    res.json({ ok: true, message: 'If that account is waiting for confirmation, a new link is on its way.' });
  }));

  pub.post('/auth/login', limit, wrap(async (req, res) => {
    const p = z.object({ email: emailZ, password: z.string().min(1).max(200), remember: z.boolean().optional() }).safeParse(req.body);
    if (!p.success) return bad(res, p.error);
    const acc = await A().findOne({ email: p.data.email });
    const wrong = () => res.status(401).json({ error: 'wrong_credentials', message: 'Email or password is not correct.' });
    if (acc?.lockedUntil && new Date(acc.lockedUntil).getTime() > now()) return res.status(429).json({ error: 'locked', message: 'Too many wrong passwords. Try again in 15 minutes, or reset your password.' });
    const good = checkPassword(p.data.password, acc?.passHash);
    if (!acc || !good) {
      if (acc) { const f = (acc.failed || 0) + 1; await A().update({ _id: acc._id }, f >= 5 ? { failed: 0, lockedUntil: new Date(now() + 15 * 60e3) } : { failed: f }); }
      return wrong();
    }
    const s = effective(await settings());
    if (s.verifyEmail && !acc.emailVerified && acc.status === 'pending') return res.status(403).json({ error: 'verify_email', message: 'Please confirm your email first — check your inbox for the link.', canResend: true });
    if (acc.status === 'pending') return res.status(403).json({ error: 'pending_approval', message: 'Your account is waiting for an administrator to approve it.' });
    if (acc.status !== 'active') return res.status(403).json({ error: 'account_disabled', message: 'This account is switched off. Contact your administrator.' });
    await A().update({ _id: acc._id }, { failed: 0, lockedUntil: null });
    res.json(await finishLogin(acc, !!p.data.remember, 'password'));
  }));

  pub.post('/auth/forgot', limit, wrap(async (req, res) => {
    const e = emailZ.safeParse(req.body?.email); if (!e.success) return bad(res, e.error);
    const acc = await A().findOne({ email: e.data });
    if (acc && acc.status !== 'disabled' && acc.status !== 'rejected') {
      const raw = await newToken('reset', { accountId: acc._id, email: acc.email });
      await send(acc.email, 'Reset your SampBuzz password', 'Reset your password', 'We got a request to reset your password. The button below lets you choose a new one.', 'Choose a new password', `${base()}/reset?token=${raw}`, 'This link works once and expires in 30 minutes. If you did not ask for it, ignore this email — your password stays the same.');
      await audit({ action: 'auth.forgot', target: acc.email });
    }
    res.json({ ok: true, emailReady: mailOn(), message: mailOn() ? 'If an account exists for that email, a reset link is on its way. Check your inbox (and spam).' : 'Email is not set up yet, so we cannot send a link. Ask your administrator for a reset link.' });
  }));

  pub.post('/auth/reset', limit, wrap(async (req, res) => {
    const p = z.object({ token: z.string().min(20).max(100), password: passwordZ }).safeParse(req.body);
    if (!p.success) return bad(res, p.error);
    const t = await useToken(p.data.token, 'reset');
    if (!t) return res.status(400).json({ error: 'link_invalid', message: 'This reset link has expired or was already used. Ask for a new one.' });
    const acc = await A().findOne({ _id: t.accountId });
    if (!acc) return res.status(400).json({ error: 'link_invalid', message: 'Account not found.' });
    let upd = await A().update({ _id: acc._id }, { passHash: hashPassword(p.data.password), pv: (acc.pv || 1) + 1, failed: 0, lockedUntil: null, emailVerified: true });
    if (upd.status === 'pending') upd = await afterVerified(upd);
    await audit({ action: 'auth.reset', target: acc.email });
    await send(acc.email, 'Your SampBuzz password was changed', 'Password changed', 'Your password was just changed and all other sessions were signed out. If this was not you, reset it again now and tell your administrator.', null, null, '');
    res.json({ ok: true, message: upd.status === 'active' ? 'Password changed. You can sign in with the new password.' : 'Password changed. Your account is still waiting for approval.' });
  }));

  pub.get('/auth/invite/:token', wrap(async (req, res) => {
    const t = await T().findOne({ hash: sha(req.params.token), purpose: 'invite' });
    if (!t || t.usedAt || new Date(t.expiresAt).getTime() < now()) return res.status(404).json({ error: 'link_invalid', message: 'This invite has expired or was already used. Ask for a new one.' });
    res.json({ email: t.email, name: t.meta?.name || '', as: t.meta?.as, hasAccount: !!(await A().findOne({ email: t.email })) });
  }));
  pub.post('/auth/invite/accept', limit, wrap(async (req, res) => {
    const p = z.object({ token: z.string().min(20).max(100), name: z.string().trim().min(2).max(80).optional(), password: z.string().max(128).optional() }).safeParse(req.body);
    if (!p.success) return bad(res, p.error);
    const pre = await T().findOne({ hash: sha(p.data.token), purpose: 'invite' });
    let acc = pre && (await A().findOne({ email: pre.email }));
    if (pre && !acc) { const pw = passwordZ.safeParse(p.data.password || ''); if (!pw.success) return bad(res, pw.error); if (!p.data.name) return res.status(400).json({ error: 'validation_failed', message: 'Enter your name' }); }
    const t = await useToken(p.data.token, 'invite');
    if (!t) return res.status(400).json({ error: 'link_invalid', message: 'This invite has expired or was already used. Ask for a new one.' });
    if (!acc) acc = await A().create({ email: t.email, name: p.data.name, kind: t.meta.as === 'advertiser' ? 'advertiser' : 'team', passHash: hashPassword(p.data.password), pv: 1, emailVerified: true, status: 'active', failed: 0, workspaceId: t.meta.workspaceId });
    else acc = await A().update({ _id: acc._id }, { status: 'active', emailVerified: true });
    if (t.meta.as === 'advertiser') await grantAdvertiser(acc, t.meta.workspaceId, t.meta.advertiserId, t.meta.role || 'owner');
    else await grantTeam(acc, t.meta.workspaceId, t.meta.level, t.meta.organizationIds || []);
    await audit({ action: 'auth.invite_accepted', target: acc.email });
    res.json({ ok: true, message: 'You are in! Sign in with your email and password.' });
  }));

  // ── Admin routes (in a workspace) ───────────────────────────────────────────
  const admin = express.Router();
  const byId = (i) => (/^[a-f0-9]{24}$/i.test(String(i)) ? A().findOne({ _id: i }) : null);
  const sw = (req, res, next) => (hasAtLeast(req.user, req.workspaceId, 'super_workspace') ? next() : res.status(403).json({ error: 'super_workspace_only', message: 'Only a Super Workspace administrator can manage sign-ups.' }));
  const pub_ = (a) => ({ id: String(a._id), email: a.email, name: a.name, company: a.company, phone: a.phone, kind: a.kind, status: a.status, emailVerified: !!a.emailVerified, createdAt: a.createdAt, lastLoginAt: a.lastLoginAt, locked: !!(a.lockedUntil && new Date(a.lockedUntil).getTime() > now()), note: a.note, mfa: !!(a.mfa?.totp?.enabled || a.mfa?.email?.enabled), providers: (a.identities || []).map((i) => i.provider), hasPassword: !!a.passHash });

  admin.get('/auth/admin/settings', sw, wrap(async (req, res) => { const s = await settings(); res.json({ ...s, _id: undefined, emailReady: mailOn(), keys: { google: keysFor('google'), microsoft: keysFor('microsoft') }, effective: effective(s).signup, boundHere: !s.workspaceId || String(s.workspaceId) === String(req.workspaceId), links: { signup: `${base()}/signup`, advertiser: `${base()}/signup?as=advertiser`, login: `${base()}/` } }); }));
  admin.put('/auth/admin/settings', sw, wrap(async (req, res) => {
    const p = z.object({ signup: z.enum(['off', 'approval', 'open_advertiser']), verifyEmail: z.boolean(), autoDomains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Domains look like frequentresearch.com')).max(20), autoLevel: z.enum(['executive', 'manager']), brand: z.string().trim().max(60).optional(), sso: z.boolean().optional(), mfa: z.enum(['optional', 'admins', 'everyone']).default('optional'), google: z.boolean().default(false), microsoft: z.boolean().default(false) }).safeParse(req.body);
    if (!p.success) return bad(res, p.error);
    const cur = await S().findOne({ key: 'global' }); const doc = { ...p.data, workspaceId: req.workspaceId };
    if (cur) await S().update({ _id: cur._id }, doc); else await S().create({ key: 'global', ...doc });
    await audit({ action: 'auth.settings', workspaceId: req.workspaceId, userId: req.user.id, meta: p.data });
    res.json({ ok: true });
  }));
  admin.get('/auth/admin/accounts', sw, wrap(async (req, res) => {
    const list = await A().find({}, { sort: { createdAt: -1 }, limit: 500 });
    res.json(list.filter((a) => !a.workspaceId || String(a.workspaceId) === String(req.workspaceId) || req.user.isConsoleAdmin).map(pub_));
  }));
  admin.post('/auth/admin/accounts/:id/approve', sw, wrap(async (req, res) => {
    const p = z.object({ as: z.enum(['team', 'advertiser']), level: z.enum(LEVELS).default('executive'), organizationIds: z.array(z.string()).default([]), advertiserId: z.string().optional() }).safeParse(req.body);
    if (!p.success) return bad(res, p.error);
    const acc = await byId(req.params.id); if (!acc) return res.status(404).json({ error: 'not_found' });
    if (p.data.as === 'advertiser') await grantAdvertiser(acc, req.workspaceId, p.data.advertiserId); else await grantTeam(acc, req.workspaceId, p.data.level, p.data.organizationIds);
    await A().update({ _id: acc._id }, { status: 'active', emailVerified: true, note: `approved as ${p.data.as === 'advertiser' ? 'advertiser' : p.data.level}` });
    await audit({ action: 'auth.approve', workspaceId: req.workspaceId, userId: req.user.id, target: acc.email, meta: p.data });
    await send(acc.email, 'Your SampBuzz account is ready', 'You’re approved!', 'An administrator approved your account. Sign in with your email and password.', 'Sign in', `${base()}/`, '');
    res.json({ ok: true });
  }));
  admin.post('/auth/admin/accounts/:id/:action(reject|disable|enable|unlock|reset-2fa)', sw, wrap(async (req, res) => {
    const acc = await byId(req.params.id); if (!acc) return res.status(404).json({ error: 'not_found' });
    const patch = { reject: { status: 'rejected' }, disable: { status: 'disabled', pv: (acc.pv || 1) + 1 }, enable: { status: 'active' }, unlock: { failed: 0, lockedUntil: null }, 'reset-2fa': { mfa: { totp: {}, email: {}, recovery: [] }, pv: (acc.pv || 1) + 1 } }[req.params.action];
    await A().update({ _id: acc._id }, patch);
    await audit({ action: `auth.${req.params.action}`, workspaceId: req.workspaceId, userId: req.user.id, target: acc.email });
    res.json({ ok: true });
  }));
  // Reset link an admin can share (WhatsApp, chat) when email isn't set up, or send by email.
  admin.post('/auth/admin/accounts/:id/reset-link', sw, wrap(async (req, res) => {
    const acc = await byId(req.params.id); if (!acc) return res.status(404).json({ error: 'not_found' });
    const raw = await newToken('reset', { accountId: acc._id, email: acc.email }); const url = `${base()}/reset?token=${raw}`;
    const emailed = await send(acc.email, 'Reset your SampBuzz password', 'Reset your password', 'Your administrator sent you a link to choose a new password.', 'Choose a new password', url, 'This link works once and expires in 30 minutes.');
    await audit({ action: 'auth.admin_reset_link', workspaceId: req.workspaceId, userId: req.user.id, target: acc.email });
    res.json({ url, emailed, expiresInMinutes: 30 });
  }));
  admin.post('/auth/admin/invite', sw, wrap(async (req, res) => {
    const p = z.object({ email: emailZ, name: z.string().trim().max(80).optional(), as: z.enum(['team', 'advertiser']).default('team'), level: z.enum(LEVELS).default('executive'), organizationIds: z.array(z.string()).default([]), advertiserId: z.string().optional(), role: z.enum(['owner', 'viewer']).default('owner') }).safeParse(req.body);
    if (!p.success) return bad(res, p.error);
    const d = p.data; const raw = await newToken('invite', { email: d.email, meta: { ...d, workspaceId: req.workspaceId } });
    const url = `${base()}/invite?token=${raw}`;
    const emailed = await send(d.email, 'You are invited to SampBuzz', `You’re invited${d.name ? `, ${d.name.split(' ')[0]}` : ''}!`, `${esc(req.user.name || 'An administrator')} invited you to SampBuzz ${d.as === 'advertiser' ? 'to run and track your ads' : 'to join the marketing team'}. Set your password to get started.`, 'Accept the invite', url, 'This invite works once and expires in 7 days.');
    await audit({ action: 'auth.invite', workspaceId: req.workspaceId, userId: req.user.id, target: d.email, meta: { as: d.as, level: d.level } });
    res.status(201).json({ url, emailed, expiresInDays: 7 });
  }));
  // Signed-in users with a built-in account (team or advertiser) can change their own password.
  const authed = express.Router();
  authed.post('/auth/change-password', wrap(async (req, res) => {
    const p = z.object({ current: z.string().max(200).default(''), password: passwordZ }).safeParse(req.body); if (!p.success) return bad(res, p.error);
    const acc = await accountFor(req);
    if (!acc) return res.status(400).json({ error: 'sso_account', message: 'You sign in with SampGuard — change your password there.' });
    if (acc.passHash && !checkPassword(p.data.current, acc.passHash)) return res.status(400).json({ error: 'wrong_password', message: 'Your current password is not correct.' });
    await A().update({ _id: acc._id }, { passHash: hashPassword(p.data.password), pv: (acc.pv || 1) + 1 });
    await audit({ action: 'auth.change_password', target: acc.email });
    res.json({ ok: true, message: 'Password changed. Please sign in again.' });
  }));


  // ── 2-step verification & Google / Microsoft sign-in ───────────────────────
  const enc = (x) => (vault ? vault.encrypt(x) : x), dec = (x) => (vault && x ? vault.decrypt(x) : x);
  const mfaOn = (a) => !!(a?.mfa?.totp?.enabled || a?.mfa?.email?.enabled);
  const methodsOf = (a) => [a?.mfa?.totp?.enabled && 'totp', a?.mfa?.email?.enabled && 'email', a?.mfa?.recovery?.length && 'recovery'].filter(Boolean);
  async function accountFor(req) {
    const sub = String(req.claims?.sub || '');
    if (sub.startsWith('local:')) { const i = sub.slice(6); return /^[a-f0-9]{24}$/i.test(i) ? A().findOne({ _id: i }) : null; }
    return null;
  }
  async function mfaRequired(acc, s) {
    if (s.mfa === 'everyone') return true;
    if (s.mfa !== 'admins') return false;
    const u = await store.col('users').findOne({ sub: `local:${acc._id}` }); if (!u) return false;
    if (u.isConsoleAdmin) return true;
    return (await store.col('orgMembers').find({ userId: u._id })).some((m) => ['organization', 'super_workspace'].includes(m.level));
  }
  const mfaKey = () => key();
  const ttlOf = (remember) => (remember ? 30 * 86400 : 12 * 3600);
  // Every way of signing in ends here: 2-step check, or "set it up first" when the rules require it.
  async function finishLogin(acc, remember, via) {
    if (mfaOn(acc)) {
      const mfaToken = await new SignJWT({ pv: acc.pv || 1, remember: !!remember, via }).setProtectedHeader({ alg: 'HS256' }).setSubject(`local:${acc._id}`).setIssuer(LOCAL_ISS).setAudience('sampbuzz-mfa').setExpirationTime('10m').sign(mfaKey());
      return { mfa: true, mfaToken, methods: methodsOf(acc), email: acc.email.replace(/^(.).*(@.*)$/, '$1•••$2') };
    }
    const setup = await mfaRequired(acc, effective(await settings()));
    await A().update({ _id: acc._id }, { lastLoginAt: new Date(now()) });
    await audit({ action: 'auth.login', target: acc.email, meta: { via } });
    return { token: await session(acc, remember, setup ? { mfa_setup: true } : {}), expiresIn: ttlOf(remember), mfaSetupRequired: setup, user: { name: acc.name, email: acc.email } };
  }
  async function readMfaToken(t) {
    const { payload } = await jwtVerify(String(t || ''), mfaKey(), { issuer: LOCAL_ISS, audience: 'sampbuzz-mfa' });
    const acc = await A().findOne({ _id: String(payload.sub).slice(6) });
    if (!acc || acc.status !== 'active' || (acc.pv || 1) !== payload.pv) throw new Error('expired');
    return { acc, payload };
  }
  async function emailCode(acc, purpose, subject) {
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    await T().create({ hash: sha(`${acc._id}:${purpose}:${crypto.randomBytes(8).toString('hex')}`), purpose, accountId: acc._id, email: acc.email, meta: { code: hashCode(code), attempts: 0 }, expiresAt: new Date(now() + TTL[purpose]) });
    return send(acc.email, subject, `Your code: ${code}`, `Enter this 6-digit code in SampBuzz: <b style="font-size:22px;letter-spacing:4px">${code}</b><br>It expires in 10 minutes. Never share it with anyone — SampBuzz staff will never ask for it.`, null, null, 'If you did not try to sign in, change your password.');
  }
  async function checkEmailCode(acc, purpose, code) {
    const list = await T().find({ accountId: acc._id, purpose }, { sort: { createdAt: -1 }, limit: 1 });
    const t = list[0];
    if (!t || t.usedAt || new Date(t.expiresAt).getTime() < now() || (t.meta?.attempts || 0) >= 5) return false;
    const good = crypto.timingSafeEqual(Buffer.from(t.meta.code), Buffer.from(hashCode(code)));
    if (!good) { await T().update({ _id: t._id }, { meta: { ...t.meta, attempts: (t.meta.attempts || 0) + 1 } }); return false; }
    return !!(await T().update({ _id: t._id, usedAt: { $exists: false } }, { usedAt: new Date(now()) }));
  }
  async function checkSecondFactor(acc, method, code) {
    if (method === 'totp' && acc.mfa?.totp?.enabled) {
      const st = verifyTotp(dec(acc.mfa.totp.secret), code, { now: now(), after: acc.mfa.totp.lastStep ?? -1 });
      if (st < 0) return false;
      await A().update({ _id: acc._id }, { mfa: { ...acc.mfa, totp: { ...acc.mfa.totp, lastStep: st } } }); return true;
    }
    if (method === 'email' && acc.mfa?.email?.enabled) return checkEmailCode(acc, 'mfa_email', code);
    if (method === 'recovery') {
      const h = hashCode(code); const rest = (acc.mfa?.recovery || []).filter((x) => x !== h);
      if (rest.length === (acc.mfa?.recovery || []).length) return false;
      await A().update({ _id: acc._id }, { mfa: { ...acc.mfa, recovery: rest } }); return true;
    }
    return false;
  }

  pub.post('/auth/mfa/email-code', limit, wrap(async (req, res) => {
    let r; try { r = await readMfaToken(req.body?.mfaToken); } catch { return res.status(401).json({ error: 'mfa_expired', message: 'This sign-in took too long. Please start again.' }); }
    if (!r.acc.mfa?.email?.enabled) return res.status(400).json({ error: 'no_email_method', message: 'Email codes are not switched on for this account.' });
    const sent = await emailCode(r.acc, 'mfa_email', 'Your SampBuzz sign-in code');
    res.json({ ok: sent, message: sent ? 'We emailed you a 6-digit code.' : 'Email could not be sent. Use your authenticator app or a recovery code.' });
  }));
  pub.post('/auth/mfa/verify', limit, wrap(async (req, res) => {
    const p = z.object({ mfaToken: z.string().max(2000), method: z.enum(['totp', 'email', 'recovery']), code: z.string().trim().min(6).max(20) }).safeParse(req.body);
    if (!p.success) return bad(res, p.error);
    let r; try { r = await readMfaToken(p.data.mfaToken); } catch { return res.status(401).json({ error: 'mfa_expired', message: 'This sign-in took too long. Please start again.' }); }
    const { acc, payload } = r;
    if (acc.lockedUntil && new Date(acc.lockedUntil).getTime() > now()) return res.status(429).json({ error: 'locked', message: 'Too many wrong codes. Try again in 15 minutes.' });
    if (!(await checkSecondFactor(acc, p.data.method, p.data.code))) {
      const f = (acc.failed || 0) + 1; await A().update({ _id: acc._id }, f >= 5 ? { failed: 0, lockedUntil: new Date(now() + 15 * 60e3) } : { failed: f });
      return res.status(401).json({ error: 'wrong_code', message: p.data.method === 'recovery' ? 'That recovery code is not valid or was already used.' : 'That code is not right. Check the latest code and try again.' });
    }
    const fresh = await A().update({ _id: acc._id }, { failed: 0, lockedUntil: null, lastLoginAt: new Date(now()) });
    await audit({ action: 'auth.login', target: acc.email, meta: { via: payload.via, mfa: p.data.method } });
    res.json({ token: await session(fresh, payload.remember, { mfa: true }), expiresIn: ttlOf(payload.remember), user: { name: acc.name, email: acc.email }, recoveryLeft: fresh.mfa?.recovery?.length ?? 0 });
  }));

  // Signed-in user: manage 2-step verification and linked sign-ins.
  const local = async (req, res) => { const a = await accountFor(req); if (!a) res.status(400).json({ error: 'sso_account', message: 'You sign in with SampGuard — security settings are managed there.' }); return a; };
  const newSession = async (req, acc) => ({ token: await session(acc, false, { mfa: true }), expiresIn: ttlOf(false) });
  authed.get('/auth/2fa', wrap(async (req, res) => {
    const a = await local(req, res); if (!a) return;
    const s = effective(await settings());
    res.json({ totp: !!a.mfa?.totp?.enabled, email: !!a.mfa?.email?.enabled, recoveryLeft: a.mfa?.recovery?.length || 0, required: await mfaRequired(a, s), emailReady: mailOn(), hasPassword: !!a.passHash, identities: (a.identities || []).map((i) => ({ provider: i.provider, email: i.email, at: i.at })), social: { google: socialOn('google', s), microsoft: socialOn('microsoft', s) } });
  }));
  authed.post('/auth/2fa/totp/start', wrap(async (req, res) => {
    const a = await local(req, res); if (!a) return;
    const secret = newSecret(); const s = await settings();
    await A().update({ _id: a._id }, { mfa: { ...(a.mfa || {}), totp: { ...(a.mfa?.totp || {}), pending: enc(secret) } } });
    const uri = otpauthUri(secret, a.email, s.brand || 'SampBuzz');
    res.json({ secret: secret.replace(/(.{4})/g, '$1 ').trim(), uri, qrSvg: await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) });
  }));
  const giveCodes = async (acc) => { if (acc.mfa?.recovery?.length) return null; const codes = recoveryCodes(); return { codes, patch: codes.map(hashCode) }; };
  authed.post('/auth/2fa/totp/confirm', wrap(async (req, res) => {
    const a = await local(req, res); if (!a) return;
    const pending = a.mfa?.totp?.pending; if (!pending) return res.status(400).json({ error: 'no_setup', message: 'Start the setup again.' });
    const st = verifyTotp(dec(pending), req.body?.code, { now: now() });
    if (st < 0) return res.status(400).json({ error: 'wrong_code', message: 'That code is not right. Make sure the phone’s time is automatic and try the newest code.' });
    const rc = await giveCodes(a);
    const upd = await A().update({ _id: a._id }, { mfa: { ...(a.mfa || {}), totp: { secret: pending, enabled: true, lastStep: st }, recovery: rc ? rc.patch : a.mfa.recovery } });
    await audit({ action: 'auth.2fa_on', target: a.email, meta: { method: 'totp' } });
    await send(a.email, '2-step verification is on', '2-step verification is on', 'Your SampBuzz account now asks for a code from your authenticator app when you sign in. If this was not you, reset your password now and tell your administrator.', null, null, '');
    res.json({ ok: true, recoveryCodes: rc?.codes || null, ...(await newSession(req, upd)) });
  }));
  authed.post('/auth/2fa/email/start', wrap(async (req, res) => {
    const a = await local(req, res); if (!a) return;
    if (!mailOn()) return res.status(400).json({ error: 'email_not_ready', message: 'Email is not set up on this server yet. Use an authenticator app instead.' });
    await emailCode(a, 'email_setup', 'Confirm email codes for SampBuzz'); res.json({ ok: true, message: `We sent a 6-digit code to ${a.email}.` });
  }));
  authed.post('/auth/2fa/email/confirm', wrap(async (req, res) => {
    const a = await local(req, res); if (!a) return;
    if (!(await checkEmailCode(a, 'email_setup', String(req.body?.code || '')))) return res.status(400).json({ error: 'wrong_code', message: 'That code is not right or has expired.' });
    const rc = await giveCodes(a);
    const upd = await A().update({ _id: a._id }, { mfa: { ...(a.mfa || {}), email: { enabled: true }, recovery: rc ? rc.patch : a.mfa.recovery } });
    await audit({ action: 'auth.2fa_on', target: a.email, meta: { method: 'email' } });
    res.json({ ok: true, recoveryCodes: rc?.codes || null, ...(await newSession(req, upd)) });
  }));
  authed.post('/auth/2fa/recovery', wrap(async (req, res) => {
    const a = await local(req, res); if (!a) return;
    if (!mfaOn(a)) return res.status(400).json({ error: 'mfa_off', message: 'Switch on 2-step verification first.' });
    const codes = recoveryCodes(); await A().update({ _id: a._id }, { mfa: { ...a.mfa, recovery: codes.map(hashCode) } });
    await audit({ action: 'auth.recovery_codes', target: a.email }); res.json({ recoveryCodes: codes });
  }));
  authed.post('/auth/2fa/disable', wrap(async (req, res) => {
    const a = await local(req, res); if (!a) return;
    const p = z.object({ method: z.enum(['totp', 'email']), password: z.string().max(200).optional(), code: z.string().max(20).optional() }).safeParse(req.body); if (!p.success) return bad(res, p.error);
    const proven = a.passHash ? checkPassword(p.data.password || '', a.passHash) : (await checkSecondFactor(a, a.mfa?.totp?.enabled ? 'totp' : 'recovery', p.data.code || ''));
    if (!proven) return res.status(400).json({ error: 'wrong_password', message: a.passHash ? 'Your password is not correct.' : 'That code is not right.' });
    const next = { ...(a.mfa || {}), [p.data.method]: { enabled: false } };
    const left = next.totp?.enabled || next.email?.enabled;
    if (!left && (await mfaRequired(a, effective(await settings())))) return res.status(400).json({ error: 'mfa_required', message: 'Your administrator requires 2-step verification, so keep at least one method.' });
    if (!left) next.recovery = [];
    await A().update({ _id: a._id }, { mfa: next });
    await audit({ action: 'auth.2fa_off', target: a.email, meta: { method: p.data.method } });
    res.json({ ok: true });
  }));

  // ── Google / Microsoft (OpenID Connect, Authorization Code + PKCE, id_token checked against their keys)
  const SOCIAL = {
    google: { name: 'Google', id: 'GOOGLE_LOGIN_CLIENT_ID', secret: 'GOOGLE_LOGIN_CLIENT_SECRET', auth: () => 'https://accounts.google.com/o/oauth2/v2/auth', token: () => 'https://oauth2.googleapis.com/token', jwks: () => 'https://www.googleapis.com/oauth2/v3/certs' },
    microsoft: { name: 'Microsoft', id: 'MS_LOGIN_CLIENT_ID', secret: 'MS_LOGIN_CLIENT_SECRET', tenant: () => env().MS_LOGIN_TENANT || 'common', auth: (t) => `https://login.microsoftonline.com/${encodeURIComponent(t)}/oauth2/v2.0/authorize`, token: (t) => `https://login.microsoftonline.com/${encodeURIComponent(t)}/oauth2/v2.0/token`, jwks: () => 'https://login.microsoftonline.com/common/discovery/v2.0/keys' },
  };
  const keysFor = (p) => !!(env()[SOCIAL[p].id] && env()[SOCIAL[p].secret]);
  const socialOn = (p, s) => !!s[p] && keysFor(p);
  const redirectFor = (p) => `${String(publicBaseUrl || appBaseUrl || '').replace(/\/$/, '')}/api/v1/auth/social/${p}/callback`;
  const keySets = {};
  const keySet = (p) => jwks[p] || (keySets[p] ||= createRemoteJWKSet(new URL(SOCIAL[p].jwks())));
  async function startSocial(p, meta) {
    const P = SOCIAL[p]; const t = P.tenant?.() || '';
    const state = crypto.randomBytes(24).toString('base64url'), nonce = crypto.randomBytes(16).toString('base64url'), verifier = crypto.randomBytes(48).toString('base64url');
    await T().create({ hash: sha(state), purpose: 'social', meta: { ...meta, provider: p, nonce, verifier }, expiresAt: new Date(now() + TTL.social) });
    const q = new URLSearchParams({ client_id: env()[P.id], response_type: 'code', redirect_uri: redirectFor(p), scope: 'openid email profile', state, nonce, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' });
    return `${P.auth(t)}?${q}`;
  }
  // Checks the id_token and returns { subject, email, trusted } — "trusted" means the provider vouches for the email.
  async function identityFrom(p, idToken, nonce) {
    const P = SOCIAL[p]; const e = env();
    const { payload: c } = await jwtVerify(idToken, keySet(p), { audience: e[P.id] });
    if (c.nonce !== nonce) throw new Error('nonce');
    if (p === 'google') {
      if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss)) throw new Error('issuer');
      return { subject: String(c.sub), email: String(c.email || '').toLowerCase(), name: c.name, trusted: c.email_verified === true };
    }
    if (c.iss !== `https://login.microsoftonline.com/${c.tid}/v2.0`) throw new Error('issuer');
    const t = P.tenant(); const single = !['common', 'organizations', 'consumers'].includes(t.toLowerCase());
    if (single && /^[0-9a-f-]{36}$/i.test(t) && c.tid !== t) throw new Error('tenant');
    return { subject: `${c.tid}:${c.oid || c.sub}`, email: String(c.email || c.preferred_username || '').toLowerCase(), name: c.name, trusted: c.tid === MSA_TENANT || single };
  }
  const back = (res, frag) => res.redirect(302, `${base()}/auth/done#${new URLSearchParams(frag)}`);

  pub.get('/auth/social/:p(google|microsoft)/start', limit, wrap(async (req, res) => {
    const p = req.params.p; const s = effective(await settings());
    if (!socialOn(p, s)) return back(res, { error: `Sign in with ${SOCIAL[p].name} is not switched on.` });
    res.redirect(302, await startSocial(p, { as: req.query.as === 'team' ? 'team' : 'advertiser', remember: req.query.remember === '1' }));
  }));
  authed.post('/auth/social/:p(google|microsoft)/link', wrap(async (req, res) => {
    const a = await local(req, res); if (!a) return;
    if (!keysFor(req.params.p)) return res.status(400).json({ error: 'not_configured', message: 'This sign-in is not set up by your administrator.' });
    res.json({ url: await startSocial(req.params.p, { linkAccountId: String(a._id) }) });
  }));
  authed.post('/auth/social/:p(google|microsoft)/unlink', wrap(async (req, res) => {
    const a = await local(req, res); if (!a) return;
    const rest = (a.identities || []).filter((i) => i.provider !== req.params.p);
    if (!a.passHash && !rest.length) return res.status(400).json({ error: 'last_login', message: 'Set a password first (Forgot password on the sign-in page), so you can still sign in.' });
    await A().update({ _id: a._id }, { identities: rest, idKeys: rest.map((i) => `${i.provider}:${i.subject}`) }); await audit({ action: 'auth.unlink', target: a.email, meta: { provider: req.params.p } });
    res.json({ ok: true });
  }));
  pub.get('/auth/social/:p(google|microsoft)/callback', limit, wrap(async (req, res) => {
    const p = req.params.p; const P = SOCIAL[p]; const e = env();
    const st = await useToken(String(req.query.state || ''), 'social');
    if (!st || st.meta?.provider !== p) return back(res, { error: 'This sign-in link expired. Please try again.' });
    if (req.query.error) return back(res, { error: `${P.name} sign-in was cancelled.` });
    let who;
    try {
      const r = await fetchImpl(P.token(P.tenant?.() || ''), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code || ''), redirect_uri: redirectFor(p), client_id: e[P.id], client_secret: e[P.secret], code_verifier: st.meta.verifier }).toString() });
      const j = await r.json(); if (!r.ok || !j.id_token) throw new Error(j.error_description || j.error || 'no id_token');
      who = await identityFrom(p, j.id_token, st.meta.nonce);
    } catch { return back(res, { error: `${P.name} sign-in could not be completed. Please try again.` }); }
    if (!who.email) return back(res, { error: `${P.name} did not share an email address.` });
    const idKey = `${p}:${who.subject}`;
    const linked = await A().findOne({ idKeys: idKey });
    const ident = { provider: p, subject: who.subject, email: who.email, at: new Date(now()) };
    // Linking from the Security settings of a signed-in user.
    if (st.meta.linkAccountId) {
      if (linked && String(linked._id) !== st.meta.linkAccountId) return back(res, { error: `This ${P.name} account is already connected to another SampBuzz login.` });
      const a = await A().findOne({ _id: st.meta.linkAccountId }); if (!a) return back(res, { error: 'Account not found.' });
      if (!linked) { const ids = [...(a.identities || []).filter((i) => i.provider !== p), ident]; await A().update({ _id: a._id }, { identities: ids, idKeys: ids.map((i) => `${i.provider}:${i.subject}`) }); }
      await audit({ action: 'auth.link', target: a.email, meta: { provider: p } });
      return back(res, { linked: p });
    }
    let acc = linked || (await A().findOne({ email: who.email }));
    if (acc && !linked) {
      if (!who.trusted) return back(res, { error: `An account with ${who.email} already exists. Sign in with your password, then connect ${P.name} under Security.` });
      const ids = [...(acc.identities || []), ident]; acc = await A().update({ _id: acc._id }, { identities: ids, idKeys: ids.map((i) => `${i.provider}:${i.subject}`), emailVerified: true });
    }
    if (!acc) {
      const s = effective(await settings());
      if (s.signup === 'off') return back(res, { error: 'Sign-up is invite-only. Ask your administrator for an invite.' });
      acc = await A().create({ email: who.email, name: who.name || who.email, kind: st.meta.as, pv: 1, emailVerified: who.trusted, status: 'pending', failed: 0, workspaceId: s.workspaceId, identities: [ident], idKeys: [idKey], note: `signed up with ${P.name}` });
      await audit({ action: 'auth.signup', target: who.email, meta: { via: p } });
      if (who.trusted) acc = await afterVerified(acc);
      else if (s.verifyEmail) { const raw = await newToken('verify', { accountId: acc._id, email: acc.email }); await send(acc.email, 'Confirm your email for SampBuzz', 'Confirm your email', 'Please confirm your email address to finish signing up.', 'Confirm my email', `${base()}/verify?token=${raw}`); }
    }
    if (acc.status === 'pending') return back(res, { pending: acc.emailVerified ? 'approval' : 'verify' });
    if (acc.status !== 'active') return back(res, { error: 'This account is switched off. Contact your administrator.' });
    const out = await finishLogin(acc, !!st.meta.remember, p);
    return back(res, out.mfa ? { mfa: out.mfaToken, methods: out.methods.join(','), email: out.email } : { token: out.token, exp: String(out.expiresIn), remember: st.meta.remember ? '1' : '0', setup: out.mfaSetupRequired ? '1' : '0' });
  }));

  return { pub, admin, authed, verify, settings };
}
