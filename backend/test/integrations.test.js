// WordPress connector against a local HTTP stand-in for the WP REST API (no live site was available),
// and BullMQ duplicate-prevention against a real Redis when REDIS_URL is reachable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WordPressConnector } from '../src/connectors/wordpress.js';
import { getConnector } from '../src/connectors/index.js';

test('WordPress connector publishes once and deduplicates retries', async () => {
  const posts = [];
  const srv = http.createServer((req, res) => {
    const auth = req.headers.authorization;
    if (auth !== 'Basic ' + Buffer.from('editor:app pass').toString('base64')) { res.writeHead(401); return res.end('{"code":"rest_not_logged_in"}'); }
    const u = new URL(req.url, 'http://x');
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (u.pathname.endsWith('/users/me')) return res.end(JSON.stringify({ name: 'Editor', capabilities: { publish_posts: true } }));
      if (u.pathname.endsWith('/posts') && req.method === 'GET') return res.end(JSON.stringify(posts.filter((p) => p.slug === u.searchParams.get('slug'))));
      if (u.pathname.endsWith('/posts') && req.method === 'POST') { const p = { id: posts.length + 1, ...JSON.parse(body), link: 'https://site/p/' + (posts.length + 1) }; posts.push(p); return res.end(JSON.stringify(p)); }
      res.writeHead(404); res.end('{}');
    });
  });
  await new Promise((r) => srv.listen(0, r));
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;
  const wp = new WordPressConnector({ baseUrl, username: 'editor', appPassword: 'app pass' });
  assert.equal((await wp.testConnection()).ok, true);
  const a = await wp.publish({ title: 'Panel news', html: '<p>Hi</p>', idempotencyKey: 'c1:w1:v1' });
  const b = await wp.publish({ title: 'Panel news', html: '<p>Hi</p>', idempotencyKey: 'c1:w1:v1' });
  assert.equal(a.externalId, b.externalId);
  assert.equal(b.deduplicated, true);
  assert.equal(posts.length, 1);
  const bad = new WordPressConnector({ baseUrl, username: 'editor', appPassword: 'wrong' });
  await assert.rejects(bad.publish({ title: 't', html: 'x' }), (e) => e.retryable === false && e.status === 401);
  srv.close();
});

test('restricted platforms fall back to manual export; paid X needs approval', async () => {
  assert.equal(getConnector('x', {}).constructor.name, 'ManualExportConnector');
  assert.equal(getConnector('x', { approvedSpend: true }, { accessToken: 't' }).constructor.name, 'XConnector');
  assert.equal(getConnector('whatsapp').constructor.name, 'ManualExportConnector');
  const m = await getConnector('x', { mode: 'manual' }).publish({ caption: 'Hi', link: 'https://go/r/a', media: [{ id: 'm1', type: 'image', url: 'u' }] });
  assert.equal(m.manual, true);
  assert.equal(m.exportPackage.media.length, 1);
});

test('BullMQ queue ignores duplicate idempotency keys (needs Redis)', { skip: !process.env.REDIS_URL && 'set REDIS_URL to run' }, async () => {
  const { createConnection, createPublishQueue, enqueuePublish } = await import('../src/publishing/queue.js');
  const conn = createConnection(process.env.REDIS_URL);
  const q = createPublishQueue(conn);
  await q.obliterate({ force: true }).catch(() => {});
  const runAt = new Date(Date.now() + 3600_000);
  await enqueuePublish(q, { idempotencyKey: 'c9:a9:v1', runAt, payload: {} });
  await enqueuePublish(q, { idempotencyKey: 'c9:a9:v1', runAt, payload: {} });
  assert.equal(await q.getDelayedCount(), 1);
  await q.obliterate({ force: true });
  await q.close(); await conn.quit();
});
