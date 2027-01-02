// Built-in SampBuzz accounts (email + password) — used alongside, or instead of, SampGuard single sign-on.
import mongoose from 'mongoose';

const { Schema, model, models } = mongoose;
const id = Schema.Types.ObjectId;
const opts = { timestamps: true };
const mk = (name, schema, collection) => models[name] || model(name, schema, collection);

export const LocalAccount = mk('LocalAccount', new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: String, company: String, phone: String,
  kind: { type: String, enum: ['team', 'advertiser'], default: 'team' }, // what the person asked for at sign-up
  passHash: String, pv: { type: Number, default: 1 }, // password version — bumping it signs out every session
  emailVerified: { type: Boolean, default: false },
  status: { type: String, enum: ['pending', 'active', 'rejected', 'disabled'], default: 'pending', index: true },
  failed: { type: Number, default: 0 }, lockedUntil: Date, lastLoginAt: Date,
  workspaceId: id, // workspace the request is for (from sign-up settings)
  // 2-step verification: authenticator app (secret encrypted with the vault) and/or email codes, plus hashed recovery codes.
  mfa: { totp: { secret: String, pending: String, enabled: Boolean, lastStep: Number }, email: { enabled: Boolean }, recovery: [String] },
  // Google / Microsoft sign-ins linked to this account (subject = Google "sub" or Microsoft "tid:oid").
  identities: [{ _id: false, provider: String, subject: String, email: String, at: Date }],
  idKeys: { type: [String], index: true }, // "provider:subject" for fast, exact lookup
  note: String,
}, opts), 'auth_accounts');

// One-time tokens for email verification, password reset and invites. Only the SHA-256 hash is stored.
export const AuthToken = mk('AuthToken', new Schema({
  hash: { type: String, required: true, unique: true }, purpose: { type: String, enum: ['verify', 'reset', 'invite', 'social', 'mfa_email', 'email_setup'], required: true },
  accountId: id, email: { type: String, lowercase: true }, meta: Schema.Types.Mixed,
  expiresAt: { type: Date, required: true, index: { expires: 0 } }, usedAt: Date,
}, opts), 'auth_tokens');

export const AuthSettings = mk('AuthSettings', new Schema({
  key: { type: String, default: 'global', unique: true },
  signup: { type: String, enum: ['off', 'approval', 'open_advertiser'], default: 'approval' },
  verifyEmail: { type: Boolean, default: true },
  autoDomains: [String], autoLevel: { type: String, default: 'executive' }, // team sign-ups from these email domains join without approval
  workspaceId: id, brand: String, sso: { type: Boolean, default: true },
  mfa: { type: String, enum: ['optional', 'admins', 'everyone'], default: 'optional' },
  google: { type: Boolean, default: false }, microsoft: { type: Boolean, default: false },
}, opts), 'auth_settings');
