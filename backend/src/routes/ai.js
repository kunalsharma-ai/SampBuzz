// Optional AI tools for the Design Editor, running on open-source models on your own server
// (the separate ai stack: ai/compose.yml, reached over the ai-stack Docker network). No paid AI API is ever called. Every call checks that a super-workspace
// admin switched AI on for the workspace; with AI off the editor stays fully usable (AI-free tools).
//   Background removal → rembg (U²-Net)          AI_REMBG_URL      default http://ai-rembg:7000
//   Headline ideas      → Ollama (small LLM)      AI_LLM_URL        default http://ai-llm:11434, AI_LLM_MODEL default qwen2.5:3b
//   Translation         → LibreTranslate (Argos)  AI_TRANSLATE_URL  default http://ai-translate:5000
import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { currentEnv } from '../lib/appkeys.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bad = (res, e) => res.status(400).json({ error: 'validation_failed', details: e.issues ?? String(e.message ?? e) });
export const aiUrls = (env = currentEnv()) => ({ rembg: (env.AI_REMBG_URL || env.REMBG_URL || 'http://ai-rembg:7000').replace(/\/$/, ''), llm: (env.AI_LLM_URL || env.OLLAMA_URL || 'http://ai-llm:11434').replace(/\/$/, ''), model: env.AI_LLM_MODEL || 'qwen2.5:3b', translate: (env.AI_TRANSLATE_URL || env.TRANSLATE_URL || 'http://ai-translate:5000').replace(/\/$/, '') });
export const LANGS = { hi: 'Hindi', en: 'English', ar: 'Arabic', fr: 'French', de: 'German', es: 'Spanish', pt: 'Portuguese', ja: 'Japanese', zh: 'Chinese', ru: 'Russian', id: 'Indonesian' };

async function timed(fetchImpl, url, opts = {}, ms = 60000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { return await fetchImpl(url, { ...opts, signal: ac.signal }); } finally { clearTimeout(t); }
}
// Headline list from the model's reply: one per line, numbering/quotes removed, short and unique.
export function parseHeadlines(text, n = 6) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const s = raw.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').replace(/^["“'`]+|["”'`]+$/g, '').replace(/\*\*/g, '').trim();
    if (s.length >= 8 && s.length <= 90 && !/^(here|sure|headline)/i.test(s) && !out.includes(s)) out.push(s);
    if (out.length >= n) break;
  }
  return out;
}

export function aiRouter({ store, fetchImpl = fetch }) {
  const r = express.Router();
  const limit = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false, keyGenerator: (req) => `ai:${req.workspaceId}` });
  const on = async (req, res, next) => ((await store.col('designPrefs').findOne({ workspaceId: req.workspaceId }))?.aiEnabled ? next() : res.status(403).json({ error: 'ai_off', message: 'AI tools are switched off for this workspace. A super-workspace admin can switch them on.' }));
  const down = (res, what, e) => res.status(503).json({ error: 'ai_service_unavailable', message: `The ${what} model is not running on the server. Start it with: ./scripts/deploy-ai.sh`, detail: String(e?.message || e).slice(0, 120) });

  // Which models are installed and answering (used by the editor and by Connect apps → AI).
  r.get('/ai/status', wrap(async (_req, res) => {
    const u = aiUrls(); const ping = async (url, check) => { try { const x = await timed(fetchImpl, url, {}, 4000); return x.ok ? await check(x) : false; } catch { return false; } };
    const [rembg, llm, translate] = await Promise.all([
      ping(`${u.rembg}/api`, async () => true),
      ping(`${u.llm}/api/tags`, async (x) => ((await x.json()).models || []).some((m) => m.name === u.model || m.name.startsWith(`${u.model}:`) || m.model === u.model)),
      ping(`${u.translate}/languages`, async () => true),
    ]);
    res.json({ rembg, llm, translate, model: u.model, langs: LANGS });
  }));

  r.post('/ai/remove-bg', limit, on, express.json({ limit: '12mb' }), wrap(async (req, res) => {
    const s = z.object({ dataUrl: z.string().regex(/^data:image\/(png|jpeg|webp);base64,/) }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const buf = Buffer.from(s.data.dataUrl.split(',')[1], 'base64');
    if (buf.length > 10 * 1024 * 1024) return bad(res, new Error('Image must be under 10 MB'));
    const form = new FormData(); form.append('file', new Blob([buf]), 'image');
    let out; try { out = await timed(fetchImpl, `${aiUrls().rembg}/api/remove`, { method: 'POST', body: form }, 120000); } catch (e) { return down(res, 'background removal', e); }
    if (!out.ok) return down(res, 'background removal', `status ${out.status}`);
    res.json({ dataUrl: `data:image/png;base64,${Buffer.from(await out.arrayBuffer()).toString('base64')}` });
  }));

  r.post('/ai/headlines', limit, on, wrap(async (req, res) => {
    const s = z.object({ topic: z.string().min(3).max(300), brand: z.string().max(60).optional(), tone: z.enum(['friendly', 'bold', 'professional', 'playful', 'urgent']).default('friendly'), lang: z.enum(Object.keys(LANGS)).default('en') }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const u = aiUrls();
    const prompt = `Write 6 short ${s.data.tone} advertising headlines in ${LANGS[s.data.lang]} for: ${s.data.topic}.${s.data.brand ? ` Brand: ${s.data.brand}.` : ''} Each under 60 characters. No hashtags, no emojis, no false claims or guarantees of income. One headline per line, nothing else.`;
    let out; try { out = await timed(fetchImpl, `${u.llm}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: u.model, prompt, stream: false, options: { temperature: 0.8, num_predict: 300 } }) }, 90000); } catch (e) { return down(res, 'headline', e); }
    if (!out.ok) return down(res, 'headline', `status ${out.status}`);
    const headlines = parseHeadlines((await out.json()).response);
    res.json({ headlines, model: u.model, note: 'AI suggestions — check facts and claims before publishing.' });
  }));

  r.post('/ai/translate', limit, on, wrap(async (req, res) => {
    const s = z.object({ texts: z.array(z.string().max(2000)).min(1).max(40), target: z.enum(Object.keys(LANGS)), source: z.string().max(5).default('auto') }).safeParse(req.body);
    if (!s.success) return bad(res, s.error);
    const u = aiUrls(); const texts = [];
    try {
      for (const q of s.data.texts) {
        if (!q.trim()) { texts.push(q); continue; }
        const x = await timed(fetchImpl, `${u.translate}/translate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, source: s.data.source, target: s.data.target, format: 'text' }) }, 60000);
        if (!x.ok) throw new Error(`status ${x.status}`);
        texts.push((await x.json()).translatedText || q);
      }
    } catch (e) { return down(res, 'translation', e); }
    res.json({ texts, target: s.data.target });
  }));
  return r;
}
