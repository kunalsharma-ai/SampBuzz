// First-run bootstrap: creates (or updates) the first Console Administrator and the first workspace,
// so nobody has to type into the mongo shell. Safe to run again — it never duplicates anything.
//   docker compose exec api node scripts/create-admin.js --sub <SampGuard sub> --email you@x.com --name "Kunal Sharma" --workspace "Frequent Research"
import mongoose from 'mongoose';
import { User, Workspace, OrganizationMember } from '../src/models/index.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const sub = arg('sub'), email = arg('email'), name = arg('name', 'Administrator'), wsName = arg('workspace', 'Frequent Research');
if (!sub || !email) { console.error('Usage: node scripts/create-admin.js --sub <SampGuard sub> --email <email> [--name "Full Name"] [--workspace "Name"]'); process.exit(2); }
const slug = wsName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

await mongoose.connect(process.env.MONGO_URI);
const user = await User.findOneAndUpdate({ sub }, { $set: { email, name, isConsoleAdmin: true } }, { upsert: true, new: true });
const ws = await Workspace.findOneAndUpdate({ slug }, { $setOnInsert: { name: wsName, slug } }, { upsert: true, new: true });
await OrganizationMember.updateOne({ workspaceId: ws._id, userId: user._id }, { $set: { level: 'super_workspace' }, $setOnInsert: { organizationIds: [], permissions: {} } }, { upsert: true });
console.log(`OK — ${email} is Console Administrator and Super Workspace admin of "${ws.name}" (${ws._id}).`);
await mongoose.disconnect();
