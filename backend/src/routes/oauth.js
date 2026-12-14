// Phase 6: official OAuth connection flow with explicit account selection.
// 1) start → consent URL   2) provider callback → discover pages/channels   3) user selects which to connect.
import express from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { OAuthSession, SocialAccount, EncryptedCredential } from '../models/index.js';
import { canAccessOrg, can } from '../auth/rbac.js';
import { authorizeUrl, exchangeCode, pkcePair, PROVIDER_FOR } from '../connectors/http.js';
import { LinkedInConnector } from '../connectors/linkedin.js';
import { discoverMetaAccounts, ThreadsConnector } from '../connectors/meta.js';
import { YouTubeConnector, PinterestConnector, XConnector } from '../connectors/others.js';
import { wrap, audit } from './util.js';

async function discover(provider, tokens) {
  switch (provider) {
    case 'linkedin': return (await new LinkedInConnector(tokens).getAccounts()).map((a) => ({ ...a, platform: 'linkedin' }));
    case 'meta': return discoverMetaAccounts(tokens.accessToken);
    case 'threads': return (await new ThreadsConnector(tokens).getAccounts()).map((a) => ({ ...a, platform: 'threads' }));
    case 'youtube': return (await new YouTubeConnector(tokens).getAccounts()).map((a) => ({ ...a, platform: 'youtube' }));
    case 'pinterest': return (await new PinterestConnector(tokens).getAccounts()).map((a) => ({ ...a, platform: 'pinterest' }));
    case 'x': return (await new XConnector(tokens).getAccounts()).map((a) => ({ ...a, platform: 'x' }));
    default: return [];
  }
}

export function oauthRouters({ config, vault }) {
  const callbackUrl = (provider) => `${config.publicBaseUrl}/api/v1/oauth/callback/${provider}`;

  // Authenticated (mounted under the workspace router)
  const authed = express.Router();
  authed.post('/oauth/:platform/start', wrap(async (req, res) => {
    const provider = PROVIDER_FOR[req.params.platform];
    const orgId = req.body?.organizationId;
    if (!provider) return res.status(400).json({ error: 'unsupported_platform' });
    if (!orgId || !canAccessOrg(req.user, req.workspaceId, orgId) || !can(req.user, req.workspaceId, 'manageIntegrations')) return res.status(403).json({ error: 'forbidden' });
    const state = crypto.randomBytes(24).toString('base64url');
    const pk = pkcePair();
    await OAuthSession.create({ workspaceId: req.workspaceId, organizationId: orgId, userId: req.user.id, provider, state, codeVerifier: pk.verifier, expiresAt: new Date(Date.now() + 15 * 60000) });
    try { res.json({ url: authorizeUrl(provider, { redirectUri: callbackUrl(provider), state, codeChallenge: pk.challenge }) }); }
    catch (e) { res.status(409).json({ error: e.code || 'not_configured', message: e.message }); }
  }));
  authed.get('/oauth/sessions/:id', wrap(async (req, res) => {
    const s = await OAuthSession.findOne({ _id: req.params.id, workspaceId: req.workspaceId, userId: req.user.id }).lean();
    if (!s) return res.status(404).json({ error: 'expired_or_unknown' });
    res.json({ provider: s.provider, organizationId: s.organizationId, accounts: (s.discovered || []).map(({ pageToken, ...a }) => a) });
  }));
  authed.post('/oauth/sessions/:id/select', wrap(async (req, res) => {
    const body = z.object({ externalIds: z.array(z.string()).min(1) }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'select_at_least_one' });
    const s = await OAuthSession.findOne({ _id: req.params.id, workspaceId: req.workspaceId, userId: req.user.id });
    if (!s) return res.status(404).json({ error: 'expired_or_unknown' });
    const base = JSON.parse(vault.decrypt(s.credentialCipher));
    const created = [];
    for (const a of (s.discovered || []).filter((x) => body.data.externalIds.includes(x.externalId))) {
      const cred = await EncryptedCredential.create({ workspaceId: s.workspaceId, kind: 'oauth', keyId: config.vault.keyId, ciphertext: vault.encrypt(JSON.stringify({ ...base, pageToken: a.pageToken })) });
      const acc = await SocialAccount.findOneAndUpdate({ workspaceId: s.workspaceId, platform: a.platform, externalId: a.externalId },
        { organizationId: s.organizationId, name: a.name, url: a.url, status: 'connected', credentialId: cred._id, tokenExpiresAt: base.expiresAt, grantedScopes: (base.scope || '').split(/[ ,]/).filter(Boolean), connectedBy: s.userId, lastError: null, mode: 'api' },
        { upsert: true, new: true, projection: { credentialId: 0 } }).lean();
      created.push(acc);
    }
    await s.deleteOne();
    await audit(req, 'social_account.connect', null, { count: created.length, provider: s.provider });
    res.status(201).json(created);
  }));

  // Public browser redirect from the provider
  const pub = express.Router();
  pub.get('/oauth/callback/:provider', wrap(async (req, res) => {
    const s = await OAuthSession.findOne({ state: String(req.query.state || ''), provider: req.params.provider });
    const back = (q) => res.redirect(302, `${config.appBaseUrl}/accounts?${new URLSearchParams(q)}`);
    if (!s || s.expiresAt < new Date()) return back({ oauth_error: 'expired' });
    if (req.query.error) { await s.deleteOne(); return back({ oauth_error: String(req.query.error) }); }
    try {
      const tokens = await exchangeCode(s.provider, { code: String(req.query.code), redirectUri: callbackUrl(s.provider), codeVerifier: s.codeVerifier });
      s.discovered = await discover(s.provider, tokens);
      s.credentialCipher = vault.encrypt(JSON.stringify(tokens));
      s.codeVerifier = undefined;
      await s.save();
      back({ oauth_session: String(s._id) });
    } catch (e) { back({ oauth_error: e.code || 'exchange_failed' }); }
  }));
  return { authed, pub };
}
