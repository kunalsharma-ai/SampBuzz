// Builds the audience attribute catalog from the panels' "attributes and options" workbooks
// (exported from the Turn2Opinion, MyFrequentRewards and MyHealthOpinions question banks).
//
//   node scripts/build-audience-catalog.js --t2o T2O.xlsx --mfr MFR.xlsx --mho MHO.xlsx
//
// Output: src/ads/catalog/catalog.json (attributes), src/ads/catalog/lookups/*.json (long lists),
//         src/ads/catalog/excluded.json (every question left out, with the reason).
// Rules (see docs/ADS.md "Audience attributes"):
//  - Teen question banks are never used: targeted advertising to children is not allowed (DPDP Act).
//  - Protected characteristics (ethnicity, religion, disability) are never offered as filters.
//  - Personal data (names, e-mail, phone, address, documents) is never used; date of birth becomes an age range.
//  - Health, tobacco/alcohol and patient/caregiver health answers are sensitive: agency-only, explicit consent.
//  - Research-participation and consent questions are kept out so research data stays separate from marketing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '..', 'src', 'ads', 'catalog');
const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null; };
const FILES = { t2o: arg('t2o'), mfr: arg('mfr'), mho: arg('mho') };
if (!FILES.t2o || !FILES.mho) { console.error('Usage: --t2o <xlsx> --mfr <xlsx> --mho <xlsx>'); process.exit(1); }

const PANELS = [
  { panel: 't2o', file: 't2o', sheet: 'Adult attributes', group: 'Adults', label: 'Turn2Opinion' },
  { panel: 'mfr', file: 'mfr', sheet: 'Adult attributes (partial)', group: 'Adults', label: 'MyFrequentRewards' },
  { panel: 'mhoh', file: 'mho', sheet: 'Healthcare professionals', group: 'Healthcare professionals', label: 'MHO · Healthcare professionals' },
  { panel: 'mhop', file: 'mho', sheet: 'Patients', group: 'Patients', label: 'MHO · Patients' },
  { panel: 'mhoc', file: 'mho', sheet: 'Caregivers', group: 'Caregivers', label: 'MHO · Caregivers' },
];
const TEEN = [['t2o', 'Teen attributes'], ['mfr', 'Teen attributes'], ['mho', 'Teen patients']];
// Long lists and which attribute uses them (from each workbook's "Read me").
const LOOKUP_SHEETS = { t2o: { jobrole: 'Job role list', state: 'State list', 'org-state': 'State list' }, mho: { state: 'State list', 'state-of-practice': 'State of practice list' } };
const LOOKUP_BY_LABEL = { t2o: { 'What type of job are you interested in?': 'Jobs wanted list' }, mho: { 'What is your jobrole or designation in your organization': { mhop: 'Patient job role list', mhoc: 'Job role list', mhoh: 'Job role list' } } };
// Cross-panel filters built from MADP's suggested mapping.
const CANON = { 'Gender (self-reported)': ['gender', 'Gender'], Country: ['country', 'Country'], 'State / province': ['state', 'State / province'], City: ['city', 'City'], 'Urban / rural': ['area', 'Urban / rural area'], 'Relationship status': ['relationship', 'Relationship status'], 'Number of children': ['children', 'Children under 18 at home'], 'Personal income band': ['pincome', 'Personal income band'], 'Household income band': ['hincome', 'Household income band'], 'Employment status': ['employment', 'Employment status'] };
const PROTECTED = /ethnic(ity)?\??$|^ethnicity|religion|physically challenged|disabilit|caste|sexual orientation|political/i;
const EXCL_SECTIONS = /^(documents|documentation and verification|social media and reward reclaim|not in used \(switched off\)|screener|survey and rewards|survey participation and reward preferences profile|research participation & panel behavior|technology and survey participation|clinical research and market research experience|patient recruitment eligibility)$/i;
const RESEARCH_KEYS = /consent|survey|panel|recontact|focus-groups|research|notif|reward|payment|welcome|video-/i;
const SENS_SECTIONS = /^(health|health & wellness|tobacco\/nicotine\/ alcoholic)$/i;
const MHO_SAFE = /^(basic profile|educational profile|professional profile|professional address|food and lifestyle( profile)?|sports and physical fitness|technology and digital health profile|speciality and area of practice|experience|\(not on a profile page\))$/i;
const MAX_CHIPS = 80;
// Short, easy labels for filters: the full question stays as a tooltip.
const OVERRIDE = { gender: 'Gender', country: 'Country', state: 'State', city: 'City', zipcode: 'PIN code', relationship: 'Marital status', 'relationship-status': 'Marital status', 'children-num': 'Children', children: 'Children', empstat: 'Employment', 'doc-employment-status': 'Employment', industry: 'Industry', sector: 'Sector', department: 'Department', jobrole: 'Job title', orgsize: 'Company size', orgdecision: 'Decision role', orgspend: 'Buying authority', experience: 'Experience', 'organization-revenue': 'Company revenue', 'personal-income': 'Personal income', 'household-income': 'Household income', rural: 'Area type', 'org-country': 'Company country', 'org-state': 'Company state', 'doc-specialization': 'Specialty', 'doc-expertise': 'Expertise', 'doc-joblevel': 'Job level', 'facility-type': 'Facility type', 'facility-size': 'Facility size', 'patients-per-week': 'Patients / week', 'practice-location': 'Practice setting', 'teaching-hospital': 'Teaching hospital', 'doc-education': 'Education', 'state-of-practice': 'Practice state', 'country-of-practice': 'Practice country', pension: 'Pension', jobseeker: 'Job seeker', freelancer: 'Freelance role', hw: 'Homemaking role', orgoverseas: 'Overseas branches', 'preferred-language': 'Survey language', 'languages-spoken': 'Languages', nationality: 'Nationality', 'residence-country': 'Residence country', 'residence-years': 'Years in country' };
const STOP = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'for', 'to', 'and', 'or', 'with', 'at', 'by', 'from', 'that', 'this', 'these', 'those', 'you', 'your', 'yours', 'yourself', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'be', 'been', 'have', 'has', 'had', 'any', 'all', 'apply', 'following', 'currently', 'usually', 'generally', 'please', 'select', 'specify', 'choose', 'which', 'what', 'how', 'when', 'where', 'who', 'whom', 'whose', 'kind', 'type', 'types', 'best', 'describes', 'describe', 'like', 'most', 'often', 'anyone', 'family', 'home', 'at', 'if', 'yes', 'would', 'will', 'can', 'could', 'should', 'into', 'about', 'per', 'its', 'their', 'them', 'they', 'we', 'our', 'me', 'my', 'i', 'many', 'much', 'prefer', 'preferred', 'currently', 'past', 'last', 'use', 'using', 'used', 'own', 'owned', 'there', 'time', 'times', 'such', 'as', 'etc', 'maximum', 'any', 'one', 'more', 'number', 'approximately', 'average', 'primarily', 'regularly', 'frequently', 'undertaken', 'during', 'usually', 'typically', 'mostly', 'specifically', 'following', 'kinds', 'sort', 'sorts', 'sometimes']);
const KEEP = new Set(['own', 'use']);
function shortLabel(q, key, n = 3) {
  if (OVERRIDE[key]) return OVERRIDE[key];
  let s = String(q).replace(/\([^)]*\)/g, ' ').split('?')[0].replace(/[.:]/g, ' ').replace(/\s+/g, ' ').trim();
  const lower = s.toLowerCase();
  let verb = '';
  const m = /^(do|does|did|have|has|are|is|would|will)\s+(you|your|anyone)\b\s*(\w+)?/.exec(lower);
  if (m && m[3] && ['own', 'use', 'drink', 'smoke', 'eat', 'play', 'watch', 'travel', 'invest', 'buy', 'shop', 'plan', 'work', 'follow', 'visit', 'subscribe', 'drive'].includes(m[3])) verb = m[3];
  const words = s.split(' ').filter((w) => w && !STOP.has(w.toLowerCase()) && !/^\d+$/.test(w));
  let out = words.slice(0, verb ? n - 1 : n);
  if (verb && !out.map((w) => w.toLowerCase()).includes(verb)) out = [verb, ...out].slice(0, n);
  const t = out.join(' ').replace(/[^\p{L}\p{N}&/ '-]/gu, '').trim();
  const r = t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : key;
  return r.length > 34 ? r.slice(0, 34).replace(/\s\S*$/, '') : r;
}


async function readSheets(file, wanted) {
  const out = {};
  const wb = new ExcelJS.stream.xlsx.WorkbookReader(file, { sharedStrings: 'cache', worksheets: 'emit' });
  for await (const ws of wb) {
    const name = ws.name;
    if (!wanted.includes(name)) { for await (const _ of ws) { /* skip */ } continue; }
    const rows = [];
    for await (const r of ws) rows.push((r.values || []).slice(1).map((v) => (v && typeof v === 'object' && 'text' in v ? v.text : v ?? '')));
    out[name] = rows.slice(1);
  }
  return out;
}
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

const catalog = { generatedAt: new Date().toISOString(), note: 'Generated from the panel question-bank exports. Cross-panel ("common") filters use MADP\'s suggested mapping and work once the mapping is approved in MADP.', panels: {}, common: {}, attributes: [] };
const excluded = [];
const lookups = {};
const common = new Map();

for (const fkey of ['t2o', 'mfr', 'mho']) {
  if (!FILES[fkey]) continue;
  const sheetsWanted = ['Options', ...PANELS.filter((p) => p.file === fkey).map((p) => p.sheet), ...TEEN.filter(([f]) => f === fkey).map(([, s]) => s), ...new Set(Object.values(LOOKUP_SHEETS[fkey] || {}).concat(Object.values(LOOKUP_BY_LABEL[fkey] || {}).flatMap((v) => (typeof v === 'string' ? [v] : Object.values(v)))))];
  const S = await readSheets(FILES[fkey], sheetsWanted);
  const opts = new Map(); // key|group → [[label, saved, parent]]
  for (const [, key, asked, label, saved, parent] of S.Options || []) {
    for (const g of String(asked).split(',').map((x) => x.trim())) { const k = `${key}|${g}`; if (!opts.has(k)) opts.set(k, []); opts.get(k).push([String(label).trim(), String(saved ?? label).trim(), String(parent || '').trim()]); }
  }
  for (const [, teenSheet] of TEEN.filter(([f]) => f === fkey)) for (const r of S[teenSheet] || []) excluded.push({ panel: `${fkey}-teen`, key: r[2], label: r[1], reason: 'Teen panel — no targeted advertising to children' });
  for (const P of PANELS.filter((p) => p.file === fkey)) {
    catalog.panels[P.panel] = P.label;
    const seen = new Set();
    for (const [section, label, key, type, n, , shownAfter, madp] of S[P.sheet] || []) {
      if (!key || seen.has(key)) continue; seen.add(key);
      const x = (reason) => excluded.push({ panel: P.panel, key, label, reason });
      const sec = String(section || '');
      if (PROTECTED.test(label) || PROTECTED.test(String(madp))) { x('Protected characteristic — never used for ad targeting'); continue; }
      if (EXCL_SECTIONS.test(sec) || RESEARCH_KEYS.test(key) || /willing to|be willing|willingness|take part in (a|any) (study|test)/i.test(label)) { x('Research participation, consent or account data — kept separate from marketing'); continue; }
      let sensitive = SENS_SECTIONS.test(sec) || /smok|cigar|tobacco|alcohol|vap(e|ing)|nicotine|gluten|allerg|disease|diagnos|illness|surgery|medicat|prescription|hiv|pregnan|cancer|diabet/i.test(label) || ((P.panel === 'mhop' || P.panel === 'mhoc') && !MHO_SAFE.test(sec));
      let attr = { id: `${P.panel}.${key}`, key, panel: P.panel, section: sec === '(not on a profile page)' ? 'other' : sec, label: shortLabel(label, key), question: String(label).trim(), sensitive, dependsOn: shownAfter || undefined, madp: madp || undefined };
      if (type === 'Date' && /dob|birth/i.test(key + label)) attr = { ...attr, canonical: 'age' };
      else if (type === 'Number' && /^age$/i.test(String(label).trim())) attr = { ...attr, canonical: 'age' };
      else if (type === 'Typed text' && /^city$/i.test(key)) attr = { ...attr, type: 'text', canonical: 'city' };
      else if (type === 'Typed text' && /zip|pin/i.test(key) && !/org/i.test(key)) attr = { ...attr, type: 'text', canonical: 'pin' };
      else if (type === 'Single choice' || type === 'Multiple choice') {
        attr.multiple = type === 'Multiple choice';
        const lk = LOOKUP_SHEETS[fkey]?.[key] || (typeof LOOKUP_BY_LABEL[fkey]?.[label] === 'string' ? LOOKUP_BY_LABEL[fkey][label] : LOOKUP_BY_LABEL[fkey]?.[label]?.[P.panel]);
        if (/^city$|^org-city$/.test(key)) { attr.type = 'text'; if (key === 'city') attr.canonical = 'city'; }
        else if (lk && S[lk]) { const id = `${fkey}.${slug(lk)}`; lookups[id] = lookups[id] || S[lk].map(([l, v, p]) => [String(l).trim(), String(v ?? l).trim(), String(p || '').trim()]); attr.type = 'lookup'; attr.lookup = id; }
        else {
          let list = opts.get(`${key}|${P.group}`) || [];
          if (!list.length && /Same list as the Country/i.test(String(n) + String(shownAfter))) list = [];
          if (!list.length && key.includes('country')) attr.countryList = true;
          const bySaved = new Map();
          for (const [l, v, p] of list) { if (!bySaved.has(v)) bySaved.set(v, { labels: new Set(), parents: new Set() }); bySaved.get(v).labels.add(l); if (p) bySaved.get(v).parents.add(p); }
          const dedup = [...bySaved.entries()].map(([v, o]) => [o.labels.size > 1 ? v.replace(/^\d+-/, '').replace(/[-_]/g, ' ') : [...o.labels][0], v]);
          if (!dedup.length && !attr.countryList) { x('No options in the export'); continue; }
          if (dedup.length <= MAX_CHIPS) { attr.type = 'multi'; attr.options = dedup; }
          else { const id = `${P.panel}.${slug(key)}`; lookups[id] = list.map(([l, v, p]) => [l, v, p]); attr.type = 'lookup'; attr.lookup = id; }
          if (attr.countryList) { attr.type = 'lookup'; attr.lookup = 't2o.country'; }
        }
      } else { x(type === 'Typed text' || type === 'E-mail' || type === 'Phone number' || type === 'File upload' || type === 'Date' ? 'Personal or free-text data — never used for targeting' : `Answer type "${type}" is not filterable`); continue; }
      // Merge into a cross-panel filter where MADP suggests one
      const c = CANON[madp] || (attr.canonical ? { age: ['age', 'Age'], city: ['city', 'City'], pin: ['pin', 'PIN / ZIP code'] }[attr.canonical] : null);
      if (c && !sensitive) {
        const [cid, clabel] = c;
        const cur = common.get(cid) || { id: `c.${cid}`, key: cid, panel: 'common', section: 'Common (all panels)', label: clabel, sensitive: false, panels: [], mapping: 'suggested', sourceKeys: {} };
        cur.panels.push(P.panel); cur.sourceKeys[P.panel] = key;
        if (cid === 'age') { cur.type = 'range'; cur.min = 18; cur.max = 99; }
        else if (attr.type === 'text') cur.type = 'text';
        else if (attr.type === 'lookup') { cur.type = 'lookup'; cur.lookup = cur.lookup || attr.lookup; }
        else if (attr.type === 'multi') { cur.type = cur.type === 'lookup' ? 'lookup' : 'multi'; const have = new Map((cur.options || []).map((o) => [o[1], o])); for (const o of attr.options) if (!have.has(o[1])) have.set(o[1], o); cur.options = [...have.values()]; if (cur.options.length > MAX_CHIPS) { const id = `c.${cid}`; lookups[id] = cur.options.map(([l, v]) => [l, v, '']); cur.type = 'lookup'; cur.lookup = id; delete cur.options; } }
        cur.multiple = cur.multiple || attr.multiple;
        common.set(cid, cur);
        continue;
      }
      if (attr.canonical === 'age') continue; // sensitive-panel DOB: age comes from the common filter
      delete attr.canonical;
      catalog.attributes.push(attr);
    }
  }
}
for (const p of Object.keys(catalog.panels)) {
  const list = catalog.attributes.filter((a) => a.panel === p);
  for (let n = 4; n <= 6; n++) {
    const cnt = list.reduce((m, a) => ((m[a.label] = (m[a.label] || 0) + 1), m), {});
    const dups = list.filter((a) => cnt[a.label] > 1);
    if (!dups.length) break;
    for (const a of dups) a.label = shortLabel(a.question, '__', n);
  }
  const cnt = list.reduce((m, a) => ((m[a.label] = (m[a.label] || 0) + 1), m), {});
  for (const a of list.filter((x) => cnt[x.label] > 1)) a.label = `${a.label} · ${a.section.split(/[ &,]/)[0]}`;
}
catalog.common = [...common.values()].map((c) => ({ ...c, panels: [...new Set(c.panels)] }));
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'lookups'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog));
for (const [id, rows] of Object.entries(lookups)) fs.writeFileSync(path.join(OUT, 'lookups', `${id}.json`), JSON.stringify(rows));
fs.writeFileSync(path.join(OUT, 'excluded.json'), JSON.stringify(excluded, null, 1));
const by = (a, f) => a.reduce((m, x) => ((m[f(x)] = (m[f(x)] || 0) + 1), m), {});
console.log('common:', catalog.common.map((c) => `${c.label} [${c.panels.join(',')}] ${c.type}`).join(' | '));
console.log('attributes by panel:', by(catalog.attributes, (a) => a.panel), 'sensitive:', catalog.attributes.filter((a) => a.sensitive).length, 'lookups:', Object.keys(lookups).length);
console.log('excluded by reason:', by(excluded, (e) => e.reason));
