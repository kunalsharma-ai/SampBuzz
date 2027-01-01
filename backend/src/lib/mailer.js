// Email sending with the keys set in Setup → Connect apps → Email.
// mailhub: POST JSON to the MailHub (or any HTTP mail API) send URL with a Bearer key.
// smtp: any SMTP server through nodemailer (STARTTLS on 587, SSL on 465).
import nodemailer from 'nodemailer';

let cached = { key: '', t: null };
function smtpTransport(env) {
  const key = [env.SMTP_HOST, env.SMTP_PORT, env.SMTP_USER, env.SMTP_PASS].join('|');
  if (cached.key !== key) {
    const port = Number(env.SMTP_PORT || 587);
    cached = { key, t: nodemailer.createTransport({ host: env.SMTP_HOST, port, secure: port === 465, auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined, pool: true, maxConnections: 3 }) };
  }
  return cached.t;
}

export function emailReady(env) {
  if (!env.EMAIL_FROM) return false;
  return env.EMAIL_MODE === 'smtp' ? !!env.SMTP_HOST : !!(env.EMAIL_API_URL && env.EMAIL_API_KEY);
}

// msg = { to, subject, html, text, headers, tag }
export async function sendEmail(env, msg, { fetchImpl = fetch } = {}) {
  if (!emailReady(env)) { const e = new Error('Email is not set up (Setup → Connect apps → Email)'); e.code = 'not_configured'; throw e; }
  const mail = { from: env.EMAIL_FROM, replyTo: env.EMAIL_REPLY_TO || undefined, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text, headers: msg.headers || {} };
  if (env.EMAIL_MODE === 'smtp') {
    const r = await smtpTransport(env).sendMail(mail);
    return { id: r.messageId };
  }
  const res = await fetchImpl(env.EMAIL_API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.EMAIL_API_KEY}` }, body: JSON.stringify({ ...mail, tag: msg.tag }) });
  const t = await res.text();
  if (!res.ok) throw new Error(`Mail API ${res.status}: ${t.slice(0, 160)}`);
  let j = {}; try { j = JSON.parse(t); } catch { /* plain text */ }
  return { id: j.id || j.messageId || null };
}
