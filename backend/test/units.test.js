import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createVault } from '../src/lib/vault.js';
import { buildDestination, isAllowedDestination, classifyRequest, visitorHash, deviceCategory } from '../src/lib/tracking.js';
import { checkVariant } from '../src/connectors/compatibility.js';
import { aggregateStatus, idempotencyKey, backoffDelays, zonedToUtc, canTransition } from '../src/publishing/status.js';
import { canAccessOrg, can } from '../src/auth/rbac.js';

test('vault round-trips and detects tampering', () => {
  const v = createVault({ keyId: 'k1', key: crypto.randomBytes(32).toString('base64') });
  const c = v.encrypt('{"access_token":"abc"}');
  assert.equal(v.decrypt(c), '{"access_token":"abc"}');
  assert.notEqual(v.encrypt('x'), v.encrypt('x'));
  const parts = c.split('.'); parts[3] = Buffer.from('evil').toString('base64');
  assert.throws(() => v.decrypt(parts.join('.')));
  assert.throws(() => createVault({ keyId: 'k1', key: 'short' }));
});

test('UTM building and open-redirect protection', () => {
  const u = buildDestination('https://frequentresearch.com/services/?a=1', { utm_source: 'linkedin', utm_campaign: 'b2b' });
  assert.equal(u, 'https://frequentresearch.com/services/?a=1&utm_source=linkedin&utm_campaign=b2b');
  assert.throws(() => buildDestination('javascript:alert(1)'));
  assert.ok(isAllowedDestination('https://www.frequentresearch.com/x', ['frequentresearch.com']));
  assert.ok(!isAllowedDestination('https://frequentresearch.com.evil.io/x', ['frequentresearch.com']));
});

test('bot and link-scanner filtering', () => {
  assert.equal(classifyRequest({ userAgent: 'LinkedInBot/1.0 (compatible; Mozilla/5.0)' }), 'bot');
  assert.equal(classifyRequest({ userAgent: 'facebookexternalhit/1.1' }), 'bot');
  assert.equal(classifyRequest({ method: 'HEAD', userAgent: 'Mozilla/5.0' }), 'scanner');
  assert.equal(classifyRequest({ userAgent: '' }), 'bot');
  assert.equal(classifyRequest({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile Safari' }), 'human');
  assert.equal(deviceCategory('Mozilla/5.0 (iPhone) Mobile'), 'mobile');
});

test('visitor hash is stable within a day and rotates across days', () => {
  const d1 = new Date('2026-12-04T10:00:00Z'), d1b = new Date('2026-12-04T22:00:00Z'), d2 = new Date('2026-12-05T01:00:00Z');
  const s = 'x'.repeat(32);
  assert.equal(visitorHash(s, '1.2.3.4', 'ua', d1), visitorHash(s, '1.2.3.4', 'ua', d1b));
  assert.notEqual(visitorHash(s, '1.2.3.4', 'ua', d1), visitorHash(s, '1.2.3.4', 'ua', d2));
  assert.ok(!visitorHash(s, '1.2.3.4', 'ua', d1).includes('1.2.3.4'));
});

test('compatibility engine gives per-platform, actionable results', () => {
  const caption = 'a'.repeat(300) + ' https://frequentresearch.com/x';
  assert.equal(checkVariant('linkedin', { caption }).status, 'ready');
  const x = checkVariant('x', { caption });
  assert.ok(x.issues.some((i) => i.code === 'text_too_long'));
  assert.ok(x.issues.some((i) => i.code === 'paid_api_not_approved'));
  const ig = checkVariant('instagram', { caption: 'hi', media: [] });
  assert.ok(ig.issues.some((i) => i.code === 'media_required'));
  const igOk = checkVariant('instagram', { caption: 'hi', link: 'https://x.com', media: [{ type: 'image', format: 'png' }] });
  assert.equal(igOk.status, 'ready_with_warnings');
  assert.ok(checkVariant('youtube', { caption: 'd', media: [{ type: 'image' }] }).issues.some((i) => i.code === 'title_required'));
  assert.ok(checkVariant('youtube', { title: 't', asShort: true, media: [{ type: 'video', durationSec: 240, width: 1080, height: 1920 }] }).issues.some((i) => i.code === 'short_too_long'));
  assert.ok(checkVariant('facebook', { media: [{ type: 'image' }, { type: 'video' }] }).issues.some((i) => i.code === 'mixed_media'));
  assert.ok(checkVariant('linkedin', { media: [{ type: 'document' }, { type: 'document' }] }).issues.some((i) => i.code === 'one_document'));
  assert.equal(checkVariant('x', { caption: 'short' }, { approvedSpend: true }).status, 'ready');
});

test('publishing status aggregation keeps partial success', () => {
  assert.equal(aggregateStatus(['queued', 'queued']), 'scheduled');
  assert.equal(aggregateStatus(['succeeded', 'running']), 'publishing');
  assert.equal(aggregateStatus(['succeeded', 'succeeded']), 'published');
  assert.equal(aggregateStatus(['succeeded', 'failed']), 'partially_published');
  assert.equal(aggregateStatus(['failed', 'failed']), 'failed');
  assert.equal(aggregateStatus(['manual_required', 'failed']), 'partially_published');
  assert.equal(aggregateStatus(['cancelled']), 'cancelled');
  assert.equal(idempotencyKey({ contentItemId: 'c1', targetId: 'a1', version: 2 }), 'c1:a1:v2');
  assert.deepEqual(backoffDelays(1000, 3), [1000, 4000]);
});

test('time-zone aware scheduling', () => {
  assert.equal(zonedToUtc('2026-12-10', '10:30', 'Asia/Kolkata').toISOString(), '2026-12-10T05:00:00.000Z');
  assert.equal(zonedToUtc('2026-07-01', '09:00', 'America/New_York').toISOString(), '2026-07-01T13:00:00.000Z');
  assert.equal(zonedToUtc('2026-12-01', '09:00', 'America/New_York').toISOString(), '2026-12-01T14:00:00.000Z');
  assert.ok(canTransition('approved', 'scheduled'));
  assert.ok(!canTransition('draft', 'scheduled'));
});

test('RBAC isolates organizations and workspaces', () => {
  const exec = { memberships: [{ workspaceId: 'w1', level: 'executive', organizationIds: ['o1'], permissions: { publish: true } }] };
  assert.ok(canAccessOrg(exec, 'w1', 'o1'));
  assert.ok(!canAccessOrg(exec, 'w1', 'o2'));
  assert.ok(!canAccessOrg(exec, 'w2', 'o1'));
  assert.ok(can(exec, 'w1', 'publish'));
  assert.ok(!can(exec, 'w1', 'approve'));
  const mgr = { memberships: [{ workspaceId: 'w1', level: 'manager', organizationIds: ['o1'] }] };
  assert.ok(can(mgr, 'w1', 'approve'));
});
