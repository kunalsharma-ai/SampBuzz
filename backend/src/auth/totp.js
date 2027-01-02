// Authenticator-app codes (TOTP, RFC 6238: SHA-1, 6 digits, 30 s) — works with Google Authenticator,
// Microsoft Authenticator, Authy, 1Password and others. No outside service is called.
import crypto from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, ''); const out = [];
  let bits = 0, val = 0;
  for (const c of clean) { val = (val << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export const newSecret = () => base32Encode(crypto.randomBytes(20));
export function hotp(secret, counter) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(c).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
export const stepOf = (ms = Date.now()) => Math.floor(ms / 30000);
// Returns the matching time step (±1 step for clock drift) or -1. Callers reject steps already used.
export function verifyTotp(secret, code, { now = Date.now(), window = 1, after = -1 } = {}) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return -1;
  const s = stepOf(now);
  for (let d = -window; d <= window; d++) {
    const st = s + d;
    if (st <= after) continue;
    const exp = hotp(secret, st);
    if (crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(c))) return st;
  }
  return -1;
}
export const otpauthUri = (secret, account, issuer = 'SampBuzz') => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
// Ten one-time recovery codes like "k7qm-3xdr"; only their hashes are stored.
export function recoveryCodes(n = 10) {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: n }, () => { const b = crypto.randomBytes(8); const s = [...b].map((x) => a[x % a.length]).join(''); return `${s.slice(0, 4)}-${s.slice(4)}`; });
}
export const hashCode = (c) => crypto.createHash('sha256').update(String(c).toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex');
