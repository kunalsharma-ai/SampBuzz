// Audience engine: panel profile attribute catalog, rule validation, MongoDB query compiler and
// an in-memory evaluator (tests, previews). Advertisers only ever see counts.
//
// Query shape (what the UI sends):
//   { sources: ['t2o','sc'], groups: [[rule, …], …], exclude: [rule, …] }
//   rule = { a: attrId, v: [values] , not?: bool } | { a:'age', lo, hi } | { a:'city'|'pin', txt: 'a, b' }
// Members match when they satisfy ALL rules of ANY group and NONE of the exclude rules, and have
// opted in to sponsored offers (plus explicit health consent if a health attribute is used).
const CONS = ['t2o', 'mfr'], PRO = ['b2b', 'sc', 't2o', 'mfr'], BB = ['b2b', 'sc'], HCP = ['mhoh'], PAT = ['mhop'];
export const SOURCES = { t2o: 'Turn2Opinion', mfr: 'MyFrequentRewards', b2b: 'B2B panel', mhoh: 'MHO · Healthcare professionals', mhop: 'MHO · Patients & caregivers', sc: 'SampConnect' };
export const MIN_AUDIENCE = 100, MIN_SENSITIVE = 500;

// [id, label, type, options | range, panels (null = all), sensitive]
const RAW = [
  ['Demographics', [['age', 'Age', 'range', [18, 80]], ['gen', 'Gender', 'multi', ['Female', 'Male', 'Non-binary']], ['mar', 'Marital status', 'multi', ['Married', 'Single', 'Divorced / separated', 'Widowed']], ['kids', 'Children at home', 'multi', ['None', 'Under 5', '6–12 years', '13–17 years']], ['hh', 'Household size', 'multi', ['1', '2', '3–4', '5+']], ['edu', 'Education', 'multi', ['School', 'Diploma', 'Graduate', 'Post-graduate', 'Doctorate']], ['inc', 'Household income (India)', 'multi', ['Under ₹3 L', '₹3–6 L', '₹6–12 L', '₹12–25 L', '₹25–50 L', '₹50 L+']], ['sec', 'NCCS / SEC class', 'multi', ['A1', 'A2', 'A3', 'B1', 'B2', 'C', 'D / E']], ['lang', 'Languages', 'multi', ['Hindi', 'English', 'Marathi', 'Bengali', 'Tamil', 'Telugu', 'Gujarati', 'Kannada', 'Malayalam', 'Punjabi']]]],
  ['Location', [['cty', 'Country', 'multi', ['India', 'USA', 'UK', 'UAE', 'Singapore', 'Germany', 'Canada', 'Australia']], ['st', 'State', 'multi', ['Maharashtra', 'Uttar Pradesh', 'Delhi', 'Karnataka', 'Tamil Nadu', 'Gujarat', 'West Bengal', 'Telangana', 'Haryana', 'Rajasthan', 'Kerala', 'Punjab']], ['tier', 'City tier', 'multi', ['Metro', 'Tier 1', 'Tier 2', 'Tier 3 & rural']], ['city', 'City', 'text'], ['pin', 'PIN / ZIP codes', 'text']]],
  ['Work & business (B2B)', [['emp', 'Employment', 'multi', ['Full-time', 'Self-employed', 'Business owner', 'Part-time', 'Student', 'Homemaker', 'Retired', 'Not working']], ['lvl', 'Job level', 'multi', ['C-suite / Owner', 'VP / Director', 'Manager', 'Senior individual contributor', 'Entry level'], PRO], ['fn', 'Job function', 'multi', ['IT', 'Sales', 'Operations', 'Finance', 'Marketing', 'HR', 'Procurement', 'Customer service', 'R&D', 'Legal'], PRO], ['ind', 'Industry', 'multi', ['IT & software', 'BFSI', 'Manufacturing', 'Retail & e-commerce', 'Healthcare & pharma', 'FMCG', 'Education', 'Telecom', 'Automotive', 'Government'], PRO], ['csz', 'Company size', 'multi', ['1–10', '11–50', '51–200', '201–1,000', '1,001–5,000', '5,000+'], BB], ['rev', 'Company revenue', 'multi', ['Under ₹10 Cr', '₹10–100 Cr', '₹100–1,000 Cr', '₹1,000 Cr+'], BB], ['dm', 'Decision maker for', 'multi', ['Software / SaaS', 'IT hardware', 'Cloud & security', 'Marketing services', 'HR & payroll tech', 'Travel', 'Office supplies', 'Fleet & vehicles'], BB]]],
  ['Healthcare professionals', [['hcp', 'Profession', 'multi', ['Physician', 'Nurse', 'Pharmacist', 'Surgeon', 'Dentist', 'Lab professional', 'Hospital administrator'], HCP], ['spc', 'Specialty', 'multi', ['General practice', 'Diabetology / Endocrinology', 'Cardiology', 'Pediatrics', 'Gynecology', 'Orthopedics', 'Dermatology', 'Oncology', 'Neurology', 'Psychiatry', 'Pulmonology', 'Nephrology'], HCP], ['yrs', 'Years in practice', 'multi', ['Under 5', '5–10', '11–20', '20+'], HCP], ['set', 'Practice setting', 'multi', ['Private hospital', 'Clinic / nursing home', 'Own practice', 'Government hospital', 'Pharmacy', 'Diagnostic lab'], HCP], ['ppw', 'Patients per week', 'multi', ['Under 50', '50–150', '151–300', '300+'], HCP]]],
  ['Health (sensitive)', [['cond', 'Self-reported condition', 'multi', ['Diabetes', 'Hypertension', 'Thyroid', 'Asthma / COPD', 'Arthritis', 'Migraine', 'PCOS', 'Heart disease', 'Skin condition', 'Allergies'], PAT, 1], ['care', 'Caregiver for', 'multi', ['Parent', 'Spouse', 'Child', 'Other relative'], PAT, 1], ['diag', 'Diagnosed', 'multi', ['Within 1 year', '1–5 years ago', '5+ years ago'], PAT, 1]]],
  ['Lifestyle & interests', [['hob', 'Interests', 'multi', ['Movies & OTT', 'Travel', 'Cricket', 'Music', 'Cooking', 'Fitness', 'Technology', 'Fashion', 'Gaming', 'Reading', 'Investing', 'Parenting']], ['diet', 'Diet', 'multi', ['Vegetarian', 'Non-vegetarian', 'Eggetarian', 'Vegan', 'Jain']], ['pet', 'Pets', 'multi', ['No pets', 'Dog', 'Cat', 'Other']], ['trv', 'Travelled in last 12 months', 'multi', ['Train', 'Domestic flight', 'Road trip', 'International trip', 'None']]]],
  ['Ownership & purchase intent', [['veh', 'Vehicle owned', 'multi', ['Two-wheeler', 'Hatchback', 'SUV', 'Sedan', 'Electric vehicle', 'None']], ['vint', 'Plans to buy in 12 months', 'multi', ['Smartphone', 'TV', 'Laptop', 'Two-wheeler', 'Car', 'Air conditioner', 'Insurance', 'Home']], ['ph', 'Smartphone', 'multi', ['Android', 'iPhone']], ['home', 'Home', 'multi', ['Own', 'Living with family', 'Rented']], ['fin', 'Financial products', 'multi', ['Health insurance', 'Credit card', 'Life insurance', 'Mutual funds / SIP', 'Stocks', 'Personal loan', 'Home loan']], ['shop', 'Shops online', 'multi', ['Weekly', 'Monthly', 'Rarely', 'Never']]]],
  ['Media & technology', [['soc', 'Social platforms used', 'multi', ['WhatsApp', 'YouTube', 'Instagram', 'Facebook', 'LinkedIn', 'Telegram', 'Snapchat', 'X']], ['ott', 'Streaming subscriptions', 'multi', ['JioHotstar', 'Prime Video', 'Netflix', 'Spotify', 'SonyLIV', 'Zee5']], ['dev', 'Main device', 'multi', ['Mobile', 'Laptop / desktop', 'Tablet']]]],
  ['Panel activity', [['act', 'Last active', 'multi', ['7 days', '30 days', '90 days']], ['svy', 'Surveys completed', 'multi', ['1–5', '6–20', '21–50', '50+']], ['ten', 'Member for', 'multi', ['Under 6 months', '6–12 months', '1–3 years', '3+ years']], ['ver', 'Verified', 'multi', ['Email', 'Mobile', 'Identity (KYC)']], ['pc', 'Profile completeness', 'multi', ['Basic', 'Detailed (80%+)']]]],
  ['Reach', [['rch', 'Reachable by', 'multi', ['Website / app', 'Email', 'WhatsApp', 'SMS', 'Push notification']]]],
];
export const CATALOG = RAW.map(([cat, attrs]) => ({ category: cat, attributes: attrs.map(([id, label, type, o, panels, sens]) => ({ id, label, type, ...(type === 'multi' ? { options: o } : type === 'range' ? { min: o[0], max: o[1] } : {}), panels: panels || null, sensitive: !!sens })) }));
export const ATTR = Object.fromEntries(CATALOG.flatMap((c) => c.attributes.map((a) => [a.id, a])));
export const catalogFor = (client) => (client ? CATALOG.map((c) => ({ ...c, attributes: c.attributes.filter((a) => !a.sensitive) })).filter((c) => c.attributes.length) : CATALOG);

const splitTxt = (t) => String(t || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 500);

// Throws a 400-style error for anything outside the catalog (prevents query injection).
export function validateQuery(q, { client = false } = {}) {
  const err = (m) => { const e = new Error(m); e.status = 400; throw e; };
  if (!q || typeof q !== 'object') err('query required');
  const sources = [...new Set(q.sources || [])];
  if (!sources.length || sources.some((s) => !SOURCES[s])) err('invalid sources');
  if (client && sources.includes('mhop')) err('patient panel is agency-only');
  const rule = (r) => {
    const a = ATTR[r?.a];
    if (!a) err(`unknown attribute ${r?.a}`);
    if (client && a.sensitive) err('sensitive attributes are agency-only');
    if (a.type === 'multi') {
      const v = [...new Set(r.v || [])];
      if (v.some((x) => !a.options.includes(x))) err(`invalid value for ${a.id}`);
      return { a: a.id, v, not: !!r.not };
    }
    if (a.type === 'range') { const lo = Math.max(a.min, Number(r.lo ?? a.min)), hi = Math.min(a.max, Number(r.hi ?? a.max)); if (!(lo <= hi)) err('invalid range'); return { a: a.id, lo, hi }; }
    return { a: a.id, txt: splitTxt(r.txt).join(', ') };
  };
  const groups = (q.groups || []).slice(0, 10).map((g) => (g || []).slice(0, 30).map(rule));
  const exclude = (q.exclude || []).slice(0, 30).map(rule);
  const all = [...groups.flat(), ...exclude];
  return { sources, groups, exclude, sensitive: all.some((r) => ATTR[r.a].sensitive) };
}

const ruleIncomplete = (r) => (ATTR[r.a].type === 'multi' ? !r.v.length : ATTR[r.a].type === 'text' ? !r.txt : false);
function ruleMongo(r) {
  const a = ATTR[r.a], f = `attrs.${a.id}`;
  if (a.type === 'range') return { [f]: { $gte: r.lo, $lte: r.hi } };
  if (a.type === 'text') return { [f]: { $in: splitTxt(r.txt) } };
  return r.not ? { [f]: { $nin: r.v } } : { [f]: { $in: r.v } };
}
// Compile a validated query into a MongoDB filter over ad_member_profiles.
export function compileQuery(workspaceId, q) {
  const filter = { workspaceId, source: { $in: q.sources }, 'consent.offers': true };
  if (q.sensitive) filter['consent.health'] = true;
  const groups = q.groups.map((g) => g.filter((r) => !ruleIncomplete(r))).filter((g) => g.length);
  const and = [];
  if (groups.length) and.push({ $or: groups.map((g) => (g.length === 1 ? ruleMongo(g[0]) : { $and: g.map(ruleMongo) })) });
  const ex = q.exclude.filter((r) => !ruleIncomplete(r));
  if (ex.length) and.push({ $nor: ex.map(ruleMongo) });
  if (and.length) filter.$and = and;
  return filter;
}

// Same semantics in JavaScript (memory store, previews, tests).
function ruleMatch(m, r) {
  const a = ATTR[r.a], val = m.attrs?.[a.id];
  if (a.type === 'range') return typeof val === 'number' && val >= r.lo && val <= r.hi;
  const arr = [].concat(val ?? []).map((x) => (a.type === 'text' ? String(x).toLowerCase() : x));
  if (a.type === 'text') return splitTxt(r.txt).some((x) => arr.includes(x));
  const hit = r.v.some((x) => arr.includes(x));
  return r.not ? !hit : hit;
}
export function memberMatches(m, q) {
  if (!q.sources.includes(m.source) || !m.consent?.offers) return false;
  if (q.sensitive && !m.consent?.health) return false;
  const groups = q.groups.map((g) => g.filter((r) => !ruleIncomplete(r))).filter((g) => g.length);
  if (groups.length && !groups.some((g) => g.every((r) => ruleMatch(m, r)))) return false;
  return !q.exclude.filter((r) => !ruleIncomplete(r)).some((r) => ruleMatch(m, r));
}

// What an advertiser is allowed to see: counts only, rounded, and hidden below the minimum size.
export function publicCount(raw, q) {
  const min = q.sensitive ? MIN_SENSITIVE : MIN_AUDIENCE;
  const round = (n) => (n < 1000 ? Math.round(n / 10) * 10 : n < 100000 ? Math.round(n / 100) * 100 : Math.round(n / 1000) * 1000);
  if (raw.total < min) return { total: null, below: min, web: null, email: null, wa: null };
  return { total: round(raw.total), below: null, web: round(raw.web), email: round(raw.email), wa: round(raw.wa) };
}
