// Central configuration. Every value comes from the environment; nothing secret is hard-coded.
const req = (k) => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing required environment variable ${k}`);
  return v;
};
const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

export function loadConfig(env = process.env) {
  return {
    env: env.NODE_ENV || 'development',
    port: Number(env.PORT || 4000),
    mongoUri: env.MONGO_URI || 'mongodb://mongo:27017/sampbuzz',
    redisUrl: env.REDIS_URL || 'redis://redis:6379',
    // SampGuard (OIDC) — tokens are verified against the issuer's JWKS
    oidc: {
      issuer: env.OIDC_ISSUER || '',
      audience: env.OIDC_AUDIENCE || 'sampbuzz',
      jwksUri: env.OIDC_JWKS_URI || '',
    },
    // AES-256-GCM key for platform tokens (base64, 32 bytes). Key id allows rotation.
    vault: { keyId: env.VAULT_KEY_ID || 'k1', key: env.VAULT_KEY || '' },
    // Secret used to derive the daily salt for privacy-safe unique visitor hashes
    trackingSecret: env.TRACKING_SECRET || '',
    publicBaseUrl: (env.PUBLIC_BASE_URL || 'https://buzz.frequentresearch.com').replace(/\/$/, ''), // API origin seen by browsers & OAuth providers
    appBaseUrl: (env.APP_BASE_URL || env.PUBLIC_BASE_URL || 'https://buzz.frequentresearch.com').replace(/\/$/, ''),
    mediaPublicBase: (env.MEDIA_PUBLIC_BASE || '').replace(/\/$/, ''), // public URL prefix for /m/ (Instagram/Threads/Pinterest fetch media from here)
    storageDir: env.STORAGE_DIR || '/data',
    shortLinkBase: env.SHORT_LINK_BASE || 'https://go.frequentresearch.com',
    corsOrigins: list(env.CORS_ORIGINS),
    publishing: {
      concurrency: Number(env.PUBLISH_CONCURRENCY || 4),
      attempts: Number(env.PUBLISH_ATTEMPTS || 3),
      backoffMs: Number(env.PUBLISH_BACKOFF_MS || 120000),
    },
  };
}
export { req };
