// Optional self-hosted AI tools: off unless the workspace switched them on; calls only our own model services.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose';
import { createApp } from '../src/app.js';
import { createTokenVerifier } from '../src/auth/oidc.js';
import { createMemoryRepo } from '../src/repo/memory.js';
import { createMemoryAdsStore } from '../src/ads/store.js';
import { aiRouter, parseHeadlines } from '../src/routes/ai.js';
import { designsRouter } from '../src/routes/designs.js';
import { setOverlay } from '../src/lib/appkeys.js';

const ISS = 'https://sampguard.test', AUD = 'sampbuzz';
const USERS = { adm: { id: 'u1', isConsoleAdmin: false, memberships: [{ workspaceId: 'w1', level: 'super_workspace', organizationIds: [] }] } };
const seen = [];
const fakeFetch = async (url, opts = {}) => {
  const u = String(url); seen.push(u);
  const j = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
  if (u === 'http://ai-rembg:7000/api/remove') return new Response(Buffer.from('89504e470d0a1a0a', 'hex'), { status: 200 });
  if (u === 'http://ai-rembg:7000/api') return new Response('ok');
  if (u === 'http://ai-llm:11434/api/tags') return j({ models: [{ name: 'qwen2.5:3b' }] });
  if (u === 'http://ai-llm:11434/api/generate') return j({ response: 'Here are some headlines:\n1. Earn rewards for your opinion\n2. "Your voice, paid weekly"\n- Surveys that fit your day\n3. Earn rewards for your opinion' });
  if (u === 'http://ai-translate:5000/languages') return j([{ code: 'hi' }]);
  if (u === 'http://ai-translate:5000/translate') { const b = JSON.parse(opts.body); return j({ translatedText: `[${b.target}] ${b.q}` }); }
  throw new Error('connect ECONNREFUSED');
};
let server, base, store; const tokens = {};
before(async () => {
  setOverlay({});
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 't', alg: 'RS256' };
  tokens.adm = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 't' }).setSubject('adm').setIssuer(ISS).setAudience(AUD).setExpirationTime('5m').sign(privateKey);
  store = createMemoryAdsStore();
  const app = createApp({ config: { trackingSecret: 's'.repeat(32) }, repo: createMemoryRepo(), verifyToken: createTokenVerifier({ issuer: ISS, audience: AUD, keySet: createLocalJWKSet({ keys: [jwk] }) }), resolveUser: async (c) => USERS[c.sub], extra: { workspace: [designsRouter({ store }), aiRouter({ store, fetchImpl: fakeFetch })] } });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const call = (p, body, method) => fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', 'x-workspace-id': 'w1', authorization: `Bearer ${tokens.adm}` }, body: body ? JSON.stringify(body) : undefined });

test('ai: off by default — nothing is sent to any model until an admin switches AI on', async () => {
  const r = await call('/api/v1/ai/headlines', { topic: 'paid surveys in India' });
  assert.equal(r.status, 403); assert.equal((await r.json()).error, 'ai_off');
  assert.ok(!seen.some((u) => u.includes('/api/generate')));
});

test('ai: status, background removal, headline ideas and translation call only our own services', async () => {
  await call('/api/v1/designs/settings', { aiEnabled: true }, 'PUT');
  const st = await (await call('/api/v1/ai/status')).json();
  assert.deepEqual([st.rembg, st.llm, st.translate], [true, true, true]);
  const bg = await (await call('/api/v1/ai/remove-bg', { dataUrl: 'data:image/png;base64,' + Buffer.from('x').toString('base64') })).json();
  assert.match(bg.dataUrl, /^data:image\/png;base64,iVBORw0KGgo/);
  const h = await (await call('/api/v1/ai/headlines', { topic: 'paid surveys in India', tone: 'bold' })).json();
  assert.deepEqual(h.headlines, ['Earn rewards for your opinion', 'Your voice, paid weekly', 'Surveys that fit your day']);
  const t = await (await call('/api/v1/ai/translate', { texts: ['Join free', ''], target: 'hi' })).json();
  assert.deepEqual(t.texts, ['[hi] Join free', '']);
  assert.ok(seen.every((u) => /^http:\/\/ai-(rembg|llm|translate):/.test(u)));
});

test('ai: a model that is not running gives a clear message', async () => {
  setOverlay({ AI_TRANSLATE_URL: 'http://nowhere:1' });
  const r = await call('/api/v1/ai/translate', { texts: ['Hi'], target: 'hi' });
  assert.equal(r.status, 503); assert.match((await r.json()).message, /deploy-ai\.sh/);
  setOverlay({});
});

test('ai: headline parser drops chatter, numbering, duplicates and over-long lines', () => {
  assert.deepEqual(parseHeadlines('Sure! Here you go:\n1) One great line\n2. One great line\n* ' + 'x'.repeat(120) + '\n- Another good one'), ['One great line', 'Another good one']);
});
