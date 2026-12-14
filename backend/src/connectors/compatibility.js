// Platform compatibility engine: checks one content variant against one platform's rules and
// returns specific, actionable issues instead of failing a whole campaign.
import { PLATFORMS, RULES } from './registry.js';

const URL_RE = /https?:\/\/\S+/g;

export function checkVariant(platform, variant, { approvedSpend = false } = {}) {
  const rules = RULES[platform];
  const meta = PLATFORMS[platform];
  if (!rules || !meta) return { platform, status: 'blocked', issues: [{ level: 'error', code: 'unknown_platform', message: `Unknown platform ${platform}` }] };
  const issues = [];
  const add = (level, code, message) => issues.push({ level, code, message });
  const text = variant.caption || '';
  const media = variant.media || [];

  if (meta.paid && !approvedSpend) add('error', 'paid_api_not_approved', `${meta.name} API is paid. A Console Administrator must approve spend before publishing.`);
  if (rules.templateOnly && !variant.templateName) add('error', 'template_required', 'WhatsApp needs an approved message template and opted-in recipients.');

  let len = [...text].length;
  if (rules.urlLength) len = [...text.replace(URL_RE, '')].length + (text.match(URL_RE) || []).length * rules.urlLength;
  if (rules.text && len > rules.text) add('error', 'text_too_long', `${len}/${rules.text} characters — shorten the caption for ${meta.name}.`);
  if (rules.hashtags) { const h = (text.match(/#\w+/g) || []).length; if (h > rules.hashtags) add('error', 'too_many_hashtags', `${h} hashtags; ${meta.name} allows ${rules.hashtags}.`); }
  if (rules.needsTitle && !variant.title) add('error', 'title_required', `${meta.name} needs a title.`);
  if (rules.title && variant.title && variant.title.length > rules.title) add('error', 'title_too_long', `Title is ${variant.title.length}/${rules.title} characters.`);
  if (rules.needsBoard && !variant.boardId) add('error', 'board_required', 'Choose a Pinterest board.');
  if (rules.needsLink && !variant.link) add('warning', 'link_recommended', 'Add a destination link so the Pin drives traffic.');
  if (rules.linksClickable === false && (variant.link || /https?:\/\/\S+/.test(text))) add('warning', 'links_not_clickable', 'Links in Instagram captions are not clickable — use the profile link or a short tracked URL.');

  if (media.length < rules.media.min) add('error', 'media_required', `${meta.name} needs at least ${rules.media.min} media file(s).`);
  if (media.length > rules.media.max) add('error', 'too_many_media', `${media.length} files; ${meta.name} accepts up to ${rules.media.max} in one post.`);
  const bad = media.filter((m) => !rules.media.types.includes(m.type));
  if (bad.length) add('error', 'unsupported_media', `${meta.name} does not accept ${[...new Set(bad.map((m) => m.type))].join(', ')} here.`);
  if (rules.mixImageVideo === false && media.some((m) => m.type === 'image') && media.some((m) => m.type === 'video')) add('error', 'mixed_media', `${meta.name} cannot mix images and video in one post.`);
  for (const m of media) {
    if (m.type === 'video' && rules.videoMaxSec && m.durationSec > rules.videoMaxSec) add('error', 'video_too_long', `Video is ${m.durationSec}s; limit is ${rules.videoMaxSec}s.`);
    if (rules.imageFormats && m.type === 'image' && m.format && !rules.imageFormats.includes(m.format)) add('warning', 'will_convert', `${m.format.toUpperCase()} will be converted to JPEG for ${meta.name}.`);
  }
  if (platform === 'youtube' && variant.asShort) {
    const v = media[0];
    if (v && v.durationSec > rules.shortMaxSec) add('error', 'short_too_long', `Shorts must be ${rules.shortMaxSec}s or less.`);
    if (v && v.width && v.height && v.width >= v.height) add('warning', 'short_not_vertical', 'Shorts should be vertical or square.');
  }
  if (platform === 'linkedin' && media.filter((m) => m.type === 'document').length > 1) add('error', 'one_document', 'LinkedIn document (carousel) posts take one PDF.');

  const status = issues.some((i) => i.level === 'error') ? 'blocked' : issues.length ? 'ready_with_warnings' : 'ready';
  return { platform, status, issues };
}

export function checkAll(platforms, variant, opts) {
  return platforms.map((p) => checkVariant(p, variant, opts));
}
