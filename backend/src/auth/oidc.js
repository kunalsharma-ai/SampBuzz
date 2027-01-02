// SampGuard single sign-on. The SPA signs in with OIDC Authorization Code + PKCE against SampGuard;
// the API only accepts SampGuard-issued access tokens (JWT), verified against the issuer's JWKS.
import { createRemoteJWKSet, jwtVerify } from 'jose';

export function createTokenVerifier({ issuer, audience, jwksUri, keySet }) {
  const jwks = keySet || (jwksUri ? createRemoteJWKSet(new URL(jwksUri)) : null);
  if (!jwks || !issuer) throw new Error('OIDC_ISSUER and OIDC_JWKS_URI must be configured');
  return async (token) => (await jwtVerify(token, jwks, { issuer, audience })).payload;
}

// resolveUser(claims) maps the token subject to a SampBuzz user + memberships (no duplicate accounts).
export function requireAuth(verify, resolveUser) {
  return async (req, res, next) => {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return res.status(401).json({ error: 'auth_required' });
    try {
      const claims = await verify(h.slice(7));
      req.claims = claims;
      req.user = await resolveUser(claims);
      if (!req.user) return res.status(403).json({ error: 'no_sampbuzz_access' });
      next();
    } catch {
      res.status(401).json({ error: 'invalid_token' });
    }
  };
}
