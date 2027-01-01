// First-run bootstrap: creates (or updates) the first Console Administrator and the first workspace,
// so nobody has to type into the mongo shell. Safe to run again — it never duplicates anything.
//
// Built-in login (no SampGuard needed) — prints a one-time link to choose the password:
//   docker compose exec api node scripts/create-admin.js --email you@frequentresearch.com --name "Kunal Sharma"
// SampGuard single sign-on instead:
//   docker compose exec api node scripts/create-admin.js --sub <SampGuard sub> --email you@x.com --name "Kunal Sharma"
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { User, Workspace, OrganizationMember } from '../src/models/index.js';
import { LocalAccount, AuthToken, AuthSettings } from '../src/models/auth.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const email = String(arg('email', '')).toLowerCase(), name = arg('name', 'Administrator'), wsName = arg('workspace', 'Frequent Research');
let sub = arg('sub');
if (!email) { console.error('Usage: node scripts/create-admin.js --email <email> [--name "Full Name"] [--workspace "Name"] [--sub <SampGuard sub>]'); process.exit(2); }
const slug = wsName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

await mongoose.connect(process.env.MONGO_URI);
const ws = await Workspace.findOneAndUpdate({ slug }, { $setOnInsert: { name: wsName, slug } }, { upsert: true, new: true });
let link = '';
if (!sub) { // built-in account + one-time "choose your password" link (no password ever typed in the shell)
  const acc = await LocalAccount.findOneAndUpdate({ email }, { $set: { name, status: 'active', emailVerified: true, workspaceId: ws._id, kind: 'team' }, $setOnInsert: { pv: 1 } }, { upsert: true, new: true });
  sub = `local:${acc._id}`;
  const raw = crypto.randomBytes(32).toString('base64url');
  await AuthToken.create({ hash: crypto.createHash('sha256').update(raw).digest('hex'), purpose: 'reset', accountId: acc._id, email, expiresAt: new Date(Date.now() + 24 * 3600e3) });
  link = `${String(process.env.APP_BASE_URL || 'https://buzz.<your-domain>').replace(/\/$/, '')}/reset?token=${raw}`;
  await AuthSettings.updateOne({ key: 'global' }, { $setOnInsert: { key: 'global', signup: 'approval', verifyEmail: true, workspaceId: ws._id, brand: 'SampBuzz' } }, { upsert: true });
}
const user = await User.findOneAndUpdate({ sub }, { $set: { email, name, isConsoleAdmin: true } }, { upsert: true, new: true });
await OrganizationMember.updateOne({ workspaceId: ws._id, userId: user._id }, { $set: { level: 'super_workspace' }, $setOnInsert: { organizationIds: [], permissions: {} } }, { upsert: true });
console.log(`OK — ${email} is Console Administrator and Super Workspace admin of "${ws.name}" (${ws._id}).`);
if (link) console.log(`\nOpen this link within 24 hours to choose your password (works once):\n${link}\n`);
await mongoose.disconnect();
