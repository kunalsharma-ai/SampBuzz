// Audience engine: panel attribute catalog, rule validation, MongoDB query compiler and an
// in-memory evaluator (tests, previews). Advertisers only ever see counts.
//
// The catalog is generated from the panels' question-bank exports by
// scripts/build-audience-catalog.js → src/ads/catalog/ (see docs/ADS.md, "Audience attributes").
// Attribute ids: "c.<key>" for cross-panel filters (gender, age, country…), "<panel>.<question key>"
// for panel questions. Member profiles store answers under the same ids (saved values).
//
// Query shape: { sources: ['t2o','mhoh'], groups: [[rule, …], …], exclude: [rule, …] }
//   rule = { a, v: [saved values], not? } | { a:'c.age', lo, hi } | { a:'c.city'|'c.pin', txt: 'a, b' }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'catalog');
const RAWCAT = JSON.parse(fs.readFileSync(path.join(DIR, 'catalog.json'), 'utf8'));
export const SOURCES = { t2o: 'Turn2Opinion', mfr: 'MyFrequentRewards', mhoh: 'MHO · Healthcare professionals', mhop: 'MHO · Patients', mhoc: 'MHO · Caregivers', scnet: 'SampConnect network', own: 'Own members' };
// scnet = people who joined SampConnect through a client company's workspace; they are part of the
//         SampConnect network unless they opt out (only the basic profile: gender, age, location). own = a SampConnect client's own members — only that
//         client's workspace can target them.
// SampConnect has no question bank of its own: every panel member gets a SampConnect account and their
// SampConnect profile is filled from the same panel answers (T2O / MFR / MHO). So SampConnect is not a
// separate audience source — targeting a panel already covers those people, with no double counting.
export const CLIENT_SOURCES = ['t2o', 'mfr', 'mhoh', 'scnet'];
// Clients never see our panel brands. These neutral names are shown in the client portal instead
// (admins can rename them in Self-serve control → Audience names).
export const CLIENT_NAMES = { t2o: 'Consumer & Professional Audience', mfr: 'Rewards Audience', mhoh: 'Healthcare Professional Audience', scnet: 'Community Audience', own: 'Own members' };
const CLIENT_GROUP = { t2o: 'Profile', mfr: 'Profile', mhoh: 'Healthcare professionals', mhop: 'Patients', mhoc: 'Caregivers', scnet: 'Profile' }; // patient/caregiver panel membership is itself health data
export const MIN_AUDIENCE = 100, MIN_SENSITIVE = 500;

const title = (s) => String(s || 'other').replace(/\b\w/g, (c) => c.toUpperCase());
const ALL = [
  ...RAWCAT.common.map((c) => ({ ...c, section: 'Common (all panels)' })),
  // MyFrequentRewards adults answer the same question bank as Turn2Opinion (confirmed Jan 2027), so every
  // Turn2Opinion attribute also targets MFR members (their answers are synced under the same t2o.* ids).
  ...RAWCAT.attributes.map((a) => ({ ...a, panels: a.panel === 't2o' ? ['t2o', 'mfr'] : [a.panel] })),
];
for (const c of ALL) if (c.id.startsWith('c.') && ['c.gender', 'c.country', 'c.state', 'c.city', 'c.pin', 'c.age'].includes(c.id)) c.panels = [...new Set([...c.panels, 'mfr', 'scnet', 'own'])];
export const ATTR = Object.fromEntries(ALL.map((a) => [a.id, a]));

// Catalog for the UI, grouped: Common first, then each panel's sections.
function grouped(client, only = null) {
  const groups = new Map();
  for (const a of ALL) {
    if (client && (a.sensitive || !a.panels.some((p) => CLIENT_SOURCES.includes(p)))) continue;
    if (only && !a.panels.some((p) => only.includes(p))) continue;
    const g = a.id.startsWith('c.') ? (client ? 'Basics' : 'Common (all panels)') : `${client ? CLIENT_GROUP[a.panel] || 'Profile' : a.panel === 't2o' ? 'Turn2Opinion & MyFrequentRewards' : SOURCES[a.panel]} · ${title(a.section)}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push({ id: a.id, label: a.label, question: a.question || a.label, type: a.type, multiple: !!a.multiple, options: a.type === 'multi' ? a.options : undefined, min: a.min, max: a.max, panels: a.panels, sensitive: !!a.sensitive, lookup: a.type === 'lookup' ? true : undefined, dependsOn: a.dependsOn, mapping: client ? undefined : a.mapping });
  }
  return [...groups.entries()].map(([category, attributes]) => ({ category, attributes }));
}
const CAT_AGENCY = grouped(false), CAT_CLIENT = grouped(true), CAT_OWN = grouped(false, ['own']);
const NETWORK_SOURCES = Object.keys(SOURCES).filter((k) => k !== 'own');
// kind: 'network' (the panel network workspace) or 'sc_client' (a company that bought a SampConnect workspace)
export const allowedSources = (kind = 'network', client = false) => (kind === 'sc_client' ? ['own'] : client ? CLIENT_SOURCES : NETWORK_SOURCES);
export const catalogFor = (client, kind = 'network') => (kind === 'sc_client' ? CAT_OWN : client ? CAT_CLIENT : CAT_AGENCY);
export const sourcesFor = (client, kind = 'network', names = {}) => Object.fromEntries(allowedSources(kind, client).map((k) => [k, client ? names[k] || CLIENT_NAMES[k] || 'Audience' : SOURCES[k]]));

// Long option lists (states, job titles, income bands…) are searched on demand.
const LOOKUP_CACHE = new Map();
function lookupRows(a) {
  if (a.type !== 'lookup') return null;
  if (!LOOKUP_CACHE.has(a.lookup)) {
    const f = path.join(DIR, 'lookups', `${a.lookup}.json`);
    const rows = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : [];
    const seen = new Set();
    LOOKUP_CACHE.set(a.lookup, { rows: rows.filter((r) => (seen.has(r[1]) ? false : seen.add(r[1]))), values: new Set(rows.map((r) => r[1])) });
  }
  return LOOKUP_CACHE.get(a.lookup);
}
export function searchOptions(id, q = '', parent = '', { client = false, limit = 50 } = {}) {
  const a = ATTR[id];
  if (!a || a.type !== 'lookup' || (client && a.sensitive)) return null;
  const { rows } = lookupRows(a);
  const s = String(q).toLowerCase().trim(), ps = String(parent).split(',').map((x) => x.trim()).filter(Boolean);
  return rows.filter((r) => (!s || r[0].toLowerCase().includes(s)) && (!ps.length || !r[2] || ps.some((p) => r[2].split(',').map((x) => x.trim()).includes(p)))).slice(0, limit).map(([l, v]) => [l, v]);
}

const splitTxt = (t) => String(t || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 500);

// Throws a 400-style error for anything outside the catalog (prevents query injection).
export function validateQuery(q, { client = false, allowed = null } = {}) {
  const err = (m) => { const e = new Error(m); e.status = 400; throw e; };
  if (!q || typeof q !== 'object') err('query required');
  const sources = [...new Set(q.sources || [])];
  if (!sources.length || sources.some((s) => !SOURCES[s])) err('invalid sources');
  if (allowed && sources.some((s) => !allowed.includes(s))) err('this audience source is not available in this workspace');
  if (!allowed && client && sources.some((s) => !CLIENT_SOURCES.includes(s))) err('patient and caregiver panels are agency-only');
  const rule = (r) => {
    const a = ATTR[r?.a];
    if (!a) err(`unknown attribute ${r?.a}`);
    if (client && a.sensitive) err('sensitive attributes are agency-only');
    if (a.type === 'multi' || a.type === 'lookup') {
      const v = [...new Set((r.v || []).map(String))].slice(0, 500);
      const ok = a.type === 'multi' ? new Set(a.options.map((o) => o[1])) : lookupRows(a).values;
      if (v.some((x) => !ok.has(x))) err(`invalid value for ${a.label}`);
      return { a: a.id, v, not: !!r.not };
    }
    if (a.type === 'range') { const lo = Math.max(a.min, Number(r.lo ?? a.min)), hi = Math.min(a.max, Number(r.hi ?? a.max)); if (!(lo <= hi)) err('invalid range'); return { a: a.id, lo, hi }; }
    return { a: a.id, txt: splitTxt(r.txt).join(', ') };
  };
  const groups = (q.groups || []).slice(0, 10).map((g) => (g || []).slice(0, 30).map(rule));
  const exclude = (q.exclude || []).slice(0, 30).map(rule);
  const all = [...groups.flat(), ...exclude];
  return { sources, groups, exclude, sensitive: all.some((r) => ATTR[r.a].sensitive) || sources.some((s) => s === 'mhop' || s === 'mhoc') };
}

const incomplete = (r) => { const t = ATTR[r.a].type; return t === 'multi' || t === 'lookup' ? !r.v.length : t === 'text' ? !r.txt : false; };
const field = (a) => `attrs.${a.id.replace(/\./g, '_')}`; // Mongo keys cannot contain dots
export const storeKey = (id) => id.replace(/\./g, '_');
function ruleMongo(r) {
  const a = ATTR[r.a], f = field(a);
  let cond;
  if (a.type === 'range') cond = { [f]: { $gte: r.lo, $lte: r.hi } };
  else if (a.type === 'text') cond = { [f]: { $in: splitTxt(r.txt) } };
  else cond = r.not ? { [f]: { $nin: r.v } } : { [f]: { $in: r.v } };
  return a.panels?.length && !a.id.startsWith('c.') ? { $and: [{ source: { $in: a.panels } }, cond] } : cond;
}
// Compile a validated query into a MongoDB filter over ad_member_profiles.
export function compileQuery(workspaceId, q) {
  const filter = { workspaceId, source: { $in: q.sources }, 'consent.offers': true };
  if (q.sensitive) filter['consent.health'] = true;
  const groups = q.groups.map((g) => g.filter((r) => !incomplete(r))).filter((g) => g.length);
  const and = [];
  if (groups.length) and.push({ $or: groups.map((g) => (g.length === 1 ? ruleMongo(g[0]) : { $and: g.map(ruleMongo) })) });
  const ex = q.exclude.filter((r) => !incomplete(r));
  if (ex.length) and.push({ $nor: ex.map(ruleMongo) });
  if (and.length) filter.$and = and;
  return filter;
}

// Same semantics in JavaScript (memory store, previews, tests).
function ruleMatch(m, r) {
  const a = ATTR[r.a], val = m.attrs?.[storeKey(a.id)];
  if (!a.id.startsWith('c.') && a.panels?.length && !a.panels.includes(m.source)) return false;
  if (a.type === 'range') return typeof val === 'number' && val >= r.lo && val <= r.hi;
  const arr = [].concat(val ?? []).map((x) => (a.type === 'text' ? String(x).toLowerCase() : String(x)));
  if (a.type === 'text') return splitTxt(r.txt).some((x) => arr.includes(x));
  const hit = r.v.some((x) => arr.includes(x));
  return r.not ? !hit : hit;
}
export function memberMatches(m, q) {
  if (!q.sources.includes(m.source) || !m.consent?.offers) return false;
  if (q.sensitive && !m.consent?.health) return false;
  const groups = q.groups.map((g) => g.filter((r) => !incomplete(r))).filter((g) => g.length);
  if (groups.length && !groups.some((g) => g.every((r) => ruleMatch(m, r)))) return false;
  return !q.exclude.filter((r) => !incomplete(r)).some((r) => ruleMatch(m, r));
}

// Normalise an imported member's answers: known attribute ids only, stored under Mongo-safe keys.
export function normaliseAttrs(attrs) {
  const out = {};
  for (const [id, v] of Object.entries(attrs || {})) {
    const a = ATTR[id];
    if (!a) { const e = new Error(`unknown attribute ${id}`); e.status = 400; throw e; }
    out[storeKey(id)] = a.type === 'text' ? [].concat(v).map((x) => String(x).toLowerCase()) : a.type === 'range' ? Number(v) : [].concat(v).map(String);
  }
  return out;
}

// What an advertiser is allowed to see: counts only, rounded, and hidden below the minimum size.
export function publicCount(raw, q) {
  const min = q.sensitive ? MIN_SENSITIVE : MIN_AUDIENCE;
  const round = (n) => (n < 1000 ? Math.round(n / 10) * 10 : n < 100000 ? Math.round(n / 100) * 100 : Math.round(n / 1000) * 1000);
  if (raw.total < min) return { total: null, below: min, web: null, email: null, wa: null };
  return { total: round(raw.total), below: null, web: round(raw.web), email: round(raw.email), wa: round(raw.wa) };
}
export const catalogInfo = { generatedAt: RAWCAT.generatedAt, note: RAWCAT.note };
