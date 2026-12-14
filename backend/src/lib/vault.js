// Credential vault: AES-256-GCM encryption for OAuth access/refresh tokens.
// Ciphertext format: <keyId>.<iv b64>.<tag b64>.<data b64>. Passwords are never stored.
import crypto from 'node:crypto';

export function createVault({ keyId, key }) {
  const raw = Buffer.from(key || '', 'base64');
  if (raw.length !== 32) throw new Error('VAULT_KEY must be 32 bytes, base64-encoded');
  return {
    encrypt(plain) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', raw, iv);
      const data = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
      return [keyId, iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join('.');
    },
    decrypt(payload) {
      const [kid, iv, tag, data] = String(payload).split('.');
      if (kid !== keyId) throw new Error(`Unknown vault key id ${kid}`);
      const d = crypto.createDecipheriv('aes-256-gcm', raw, Buffer.from(iv, 'base64'));
      d.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
    },
  };
}
