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
import { SignJWT, jwtVerify, decodeJwt } from 'jose';
import { hasAtLeast } from './rbac.js';
import { sendEmail, emailReady } from '../lib/mailer.js';
import { currentEnv } from '../lib/appkeys.js';

export const LOCAL_ISS = 'sampbuzz-local';
const LEVELS = ['executive', 'manager', 'organization', 'super_workspace'];
const HOUR = 3600e3;
const TTL = { verify: 48 * HOUR, reset: 0.5 * HOUR, invite: 7 * 24 * HOUR };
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
export function localAuth({ store, appBaseUrl, env = () => currentEnv(), audit = async () => {}, mail = sendEmail, now = () => Date.now(), attemptsPer15Min = 30 }) {
  const A = () => store.col('accounts'), T = () => store.col('authTokens'), S = () => store.col('authSettings');
  const key = () => authKey(env());
  const base = () => String(appBaseUrl || '').replace(/\/$/, '');
  const mailOn = () => emailReady(env());
  const settings = async () => ({ signup: 'approval', verifyEmail: true, autoDomains: [], autoLevel: 'executive', sso: true, brand: 'SampBuzz', ...((await S().findOne({ key: 'global' })) || {}) });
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
  async function session(acc, remember) {
    return new SignJWT({ email: acc.email, name: acc.name, email_verified: !!acc.emailVerified, pv: acc.pv || 1 })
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

  pub.get('/auth/config', wrap(async (_req, res) => { const s = effective(await settings()); res.json({ signup: s.signup, verifyEmail: s.verifyEmail, brand: s.brand || 'SampBuzz', sso: s.sso !== false, emailReady: mailOn() }); }));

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
    await A().update({ _id: acc._id }, { failed: 0, lockedUntil: null, lastLoginAt: new Date(now()) });
    await audit({ action: 'auth.login', target: acc.email });
    res.json({ token: await session(acc, !!p.data.remember), expiresIn: p.data.remember ? 30 * 86400 : 12 * 3600, user: { name: acc.name, email: acc.email } });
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
  const pub_ = (a) => ({ id: String(a._id), email: a.email, name: a.name, company: a.company, phone: a.phone, kind: a.kind, status: a.status, emailVerified: !!a.emailVerified, createdAt: a.createdAt, lastLoginAt: a.lastLoginAt, locked: !!(a.lockedUntil && new Date(a.lockedUntil).getTime() > now()), note: a.note });

  admin.get('/auth/admin/settings', sw, wrap(async (req, res) => { const s = await settings(); res.json({ ...s, _id: undefined, emailReady: mailOn(), effective: effective(s).signup, boundHere: !s.workspaceId || String(s.workspaceId) === String(req.workspaceId), links: { signup: `${base()}/signup`, advertiser: `${base()}/signup?as=advertiser`, login: `${base()}/` } }); }));
  admin.put('/auth/admin/settings', sw, wrap(async (req, res) => {
    const p = z.object({ signup: z.enum(['off', 'approval', 'open_advertiser']), verifyEmail: z.boolean(), autoDomains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Domains look like frequentresearch.com')).max(20), autoLevel: z.enum(['executive', 'manager']), brand: z.string().trim().max(60).optional(), sso: z.boolean().optional() }).safeParse(req.body);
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
  admin.post('/auth/admin/accounts/:id/:action(reject|disable|enable|unlock)', sw, wrap(async (req, res) => {
    const acc = await byId(req.params.id); if (!acc) return res.status(404).json({ error: 'not_found' });
    const patch = { reject: { status: 'rejected' }, disable: { status: 'disabled', pv: (acc.pv || 1) + 1 }, enable: { status: 'active' }, unlock: { failed: 0, lockedUntil: null } }[req.params.action];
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
    const p = z.object({ current: z.string().min(1).max(200), password: passwordZ }).safeParse(req.body); if (!p.success) return bad(res, p.error);
    const email = String(req.user.email || '').toLowerCase(); const acc = email && (await A().findOne({ email }));
    if (!acc) return res.status(400).json({ error: 'sso_account', message: 'You sign in with SampGuard — change your password there.' });
    if (!checkPassword(p.data.current, acc.passHash)) return res.status(400).json({ error: 'wrong_password', message: 'Your current password is not correct.' });
    await A().update({ _id: acc._id }, { passHash: hashPassword(p.data.password), pv: (acc.pv || 1) + 1 });
    await audit({ action: 'auth.change_password', target: acc.email });
    res.json({ ok: true, message: 'Password changed. Please sign in again.' });
  }));

  return { pub, admin, authed, verify, settings };
}
