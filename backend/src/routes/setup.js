// Setup → Connect apps: admins paste app keys (Meta, LinkedIn, Google, WhatsApp, Razorpay, email,
// ad accounts), read the step-by-step guide, test the connection and approve paid APIs — no .env edits.
// Viewing needs super-workspace; changing keys or approving spend needs a Console Administrator.
import express from 'express';
import { z } from 'zod';
import { hasAtLeast } from '../auth/rbac.js';
import { PROVIDER, testProvider, currentEnv, randomSecret } from '../lib/appkeys.js';
import { sendEmail } from '../lib/mailer.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// paid = { get(workspaceId) → { [id]: bool }, set(workspaceId, id, bool) }; audit(req, action, target, meta)
export function setupRouter({ appKeys, config, paid, audit = async () => {}, fetchImpl = fetch }) {
  const r = express.Router();
  const view = (req, res, next) => (hasAtLeast(req.user, req.workspaceId, 'super_workspace') ? next() : res.status(403).json({ error: 'super_workspace_only' }));
  const admin = (req, res, next) => (req.user?.isConsoleAdmin ? next() : res.status(403).json({ error: 'console_admin_only', message: 'Only a Console Administrator can change app keys.' }));
  const known = (req, res, next) => (PROVIDER[req.params.id] ? next() : res.status(404).json({ error: 'unknown_app' }));

  r.get('/setup/apps', view, wrap(async (req, res) => {
    const approved = (await paid.get(req.workspaceId)) || {};
    const apps = (await appKeys.list(config.publicBaseUrl)).map((a) => ({ ...a, approved: a.paid ? !!approved[a.id] : true }));
    res.json({ canEdit: !!req.user?.isConsoleAdmin, apps });
  }));
  r.get('/setup/secret', view, (_req, res) => res.json({ value: randomSecret() }));
  r.put('/setup/apps/:id', admin, known, wrap(async (req, res) => {
    const s = z.object({ values: z.record(z.union([z.string().max(4000), z.null()])) }).safeParse(req.body);
    if (!s.success) return res.status(400).json({ error: 'validation_failed' });
    try { await appKeys.save(req.params.id, s.data.values, req.user.id); }
    catch (e) { if (e.status === 400) return res.status(400).json({ error: 'validation_failed', message: e.message }); throw e; }
    await audit(req, 'app_keys.update', req.params.id, { fields: Object.keys(s.data.values) }); // names only, never values
    res.json({ ok: true });
  }));
  r.delete('/setup/apps/:id', admin, known, wrap(async (req, res) => {
    await appKeys.remove(req.params.id);
    await audit(req, 'app_keys.clear', req.params.id);
    res.sendStatus(204);
  }));
  r.post('/setup/apps/:id/test', admin, known, wrap(async (req, res) => {
    const env = currentEnv();
    const sendMail = req.params.id === 'email' && req.user.email ? () => sendEmail(env, { to: req.user.email, subject: 'SampBuzz test email', text: 'Email sending from SampBuzz works.', html: '<p>Email sending from <b>SampBuzz</b> works.</p>', tag: 'setup-test' }, { fetchImpl }) : undefined;
    const result = await testProvider(req.params.id, env, { fetchImpl, sendMail });
    const lastTest = await appKeys.recordTest(req.params.id, result);
    await audit(req, 'app_keys.test', req.params.id, { ok: result.ok });
    res.json(lastTest);
  }));
  // Paid APIs stay restricted until a Console Administrator approves spend for this workspace.
  r.put('/setup/apps/:id/approval', admin, known, wrap(async (req, res) => {
    if (!PROVIDER[req.params.id].paid) return res.status(400).json({ error: 'not_a_paid_app' });
    const approved = !!req.body?.approved;
    await paid.set(req.workspaceId, req.params.id, approved);
    await audit(req, approved ? 'paid_api.approve' : 'paid_api.revoke', req.params.id);
    res.json({ id: req.params.id, approved });
  }));
  return r;
}
