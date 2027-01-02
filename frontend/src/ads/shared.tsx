// Shared types and widgets for the Ads module (agency screens and the client portal).
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';

export const inr = (n: number | null | undefined) => (n == null ? '—' : '₹' + (n >= 1e7 ? (n / 1e7).toFixed(2) + ' Cr' : n >= 1e5 ? (n / 1e5).toFixed(2) + ' L' : n.toLocaleString('en-IN', { maximumFractionDigits: 2 })));
export const micros = (m?: number) => (m || 0) / 1e6;

export interface Attr { id: string; label: string; question?: string; type: 'multi' | 'range' | 'text' | 'lookup'; multiple?: boolean; options?: [string, string][]; min?: number; max?: number; panels: string[] | null; sensitive: boolean; lookup?: boolean; dependsOn?: string; mapping?: string }
export interface Catalog { sources: Record<string, string>; catalog: { category: string; attributes: Attr[] }[] }
export type Rule = { a: string; v?: string[]; vl?: Record<string, string>; not?: boolean; lo?: number; hi?: number; txt?: string };
export interface AudQuery { sources: string[]; groups: Rule[][]; exclude: Rule[] }
export interface Counts { total: number | null; below?: number | null; web: number | null; email: number | null; wa: number | null }

export interface Advertiser { _id: string; name: string; industry?: string; category?: string; house: boolean; billingEmail?: string; walletMicros: number; lifetimeSpendMicros?: number; status: string; plan: string; trusted: boolean; freeTrialLeft?: number; defaultModel?: string }
export interface Creative { _id: string; advertiserId: string; name: string; type: string; assetUrl?: string; width?: number; height?: number; durationSec?: number; headline?: string; body?: string; cta?: string; clickUrl?: string; status: string; rejectReason?: string; source?: string }
export interface PaidSocial { platform: 'meta' | 'linkedin' | 'google'; dailyBudget: number; countries: string[]; ageMin?: number; ageMax?: number; genders?: string; keywords?: string[]; objective?: string; cta?: string; primaryText?: string; marginPct?: number; ext?: Record<string, string>; state?: string; error?: string; syncedAt?: string }
export interface Msg { subject?: string; preheader?: string; text?: string; waTemplate?: string; waLang?: string; waParams?: string[]; waButtonParam?: string }
export interface AdCampaign { _id: string; advertiserId: string; name: string; model: string; rate: number; budgetMicros: number; dailyCapMicros: number; goalImpressions: number; startAt?: string; endAt?: string; pacing: string; priority: string; targeting: { websiteIds: string[]; zones: string[]; devices: string[]; daypart: string[]; audienceId?: string; freqCapPerDay: number }; channels: string[]; creativeIds: string[]; message?: Msg; paidSocial?: PaidSocial; status: string; pauseReason?: string; rejectReason?: string; source: string; delivered: { impressions: number; clicks: number; completes: number }; spentMicros: number }
export interface Zone { enabled: boolean; formats: string[]; devices: string[]; skip: { mode: string; sec: number }; delaySec: number; durationSec: number; freqPerDay: number; label: boolean; fallbackCreativeIds: string[] }
export interface Placement { _id?: string; websiteId: string; page: string; name?: string; maxAds: number; zones: Record<string, Zone>; blockedCategories: string[]; active: boolean }
export interface AdSite { _id: string; name?: string; url: string; kind?: 'site' | 'app'; adsEnabled: boolean; trackingKey?: string }
export interface Meta { zones: string[]; zoneFormats: Record<string, string[]>; overlay: string[]; skipModes: string[] }
export interface ReportSet { totals: Record<string, number>; byCampaign: Row[]; byZone: Row[]; byWebsite: Row[]; byDay: Row[] }
export type Row = { key: string; impressions?: number; views?: number; clicks?: number; completes?: number; skips?: number; spendMicros?: number; q25?: number; q50?: number; q75?: number };

export const ZONE_LABEL: Record<string, [string, string]> = { topbar: ['Top strip', 'Above navigation'], hbanner: ['Header banner', 'Below navigation'], hero: ['After hero', 'Full width'], inline1: ['In-content 1', 'After section 1'], inline2: ['In-content 2', 'After section 2'], sideL: ['Left sidebar', 'Desktop only'], sideR: ['Right sidebar', 'Desktop only'], footer: ['Above footer', 'Full width'], sticky: ['Sticky bottom', 'Stays on screen'], corner: ['Floating corner', 'Video or image'], popup: ['Center popup', 'After a delay'], inter: ['Full-screen', 'Before the page'], app_feed: ['Feed card', 'Between posts in the feed'], app_chat: ['Chat-list banner', 'Top of the chats list'], app_story: ['Story ad', 'Full-screen, between stories'], app_open: ['App-open ad', 'When the app opens'] };
export const SKIP_LABEL: Record<string, string> = { none: 'No skip (closes itself)', after: 'Skip after N seconds', full: 'Watch full, then close', any: 'Close any time' };

export function Switch({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return <button type="button" className={`sw ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={onClick} />;
}
export function Chips({ options, value, onChange, labels }: { options: string[]; value: string[]; onChange: (v: string[]) => void; labels?: Record<string, string> }) {
  return <div className="row" style={{ gap: 6 }}>{options.map((o) => <button type="button" key={o} className={`chip ${value.includes(o) ? 'on' : ''}`} aria-pressed={value.includes(o)} onClick={() => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o])}>{labels?.[o] || o}</button>)}</div>;
}
export function Kpis({ items }: { items: [string, string | number][] }) {
  return <div className="grid g4" style={{ marginBottom: 16 }}>{items.map(([k, v]) => <div key={k} className="card kpi"><small>{k}</small><b>{v}</b></div>)}</div>;
}

// ── Audience builder (agency and client portal) ───────────────────────────────
// Short labels from the panel question banks; the full question is the tooltip. Long lists are searched.
function LookupPicker({ attr, rule, optionsPath, onChange }: { attr: Attr; rule: Rule; optionsPath: string; onChange: (v: string[], vl: Record<string, string>) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<[string, string][]>([]);
  useEffect(() => { const t = window.setTimeout(() => { api<[string, string][]>(`${optionsPath}/${encodeURIComponent(attr.id)}?q=${encodeURIComponent(q)}`).then(setHits).catch(() => setHits([])); }, 250); return () => window.clearTimeout(t); }, [q, attr.id, optionsPath]);
  const v = rule.v || [], vl = rule.vl || {};
  return (
    <div>
      {!!v.length && <div className="row" style={{ gap: 6, marginBottom: 6 }}>{v.map((x) => <button type="button" key={x} className="chip on" onClick={() => onChange(v.filter((y) => y !== x), vl)} aria-label={`Remove ${vl[x] || x}`}>{vl[x] || x} ✕</button>)}</div>}
      <input className="btn" style={{ width: '100%' }} placeholder={`Search ${attr.label.toLowerCase()}…`} aria-label={`Search ${attr.label}`} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="row" style={{ gap: 6, marginTop: 6 }}>{hits.filter((h) => !v.includes(h[1])).slice(0, 12).map(([l, val]) => <button type="button" key={val} className="chip" onClick={() => onChange([...v, val], { ...vl, [val]: l })}>{l}</button>)}</div>
    </div>
  );
}

export function AudienceBuilder({ catalogPath, countPath, optionsPath, client, onSave }: { catalogPath: string; countPath: string; optionsPath: string; client?: boolean; onSave?: (name: string, q: AudQuery) => Promise<void> }) {
  const [cat, setCat] = useState<Catalog | null>(null);
  const [q, setQ] = useState<AudQuery>({ sources: ['t2o'], groups: [[]], exclude: [] });
  const [act, setAct] = useState<number | 'x'>(0);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({ 'Common (all panels)': true });
  const [counts, setCounts] = useState<(Counts & { advertiserView?: Counts; sensitive?: boolean }) | null>(null);
  const [err, setErr] = useState('');
  const [name, setName] = useState('');
  useEffect(() => { api<Catalog>(catalogPath).then(setCat).catch(() => setErr('Could not load the attribute list')); }, [catalogPath]);
  const attrs = useMemo(() => Object.fromEntries((cat?.catalog || []).flatMap((c) => c.attributes.map((a) => [a.id, a]))) as Record<string, Attr>, [cat]);
  const timer = useRef<number>();
  useEffect(() => {
    if (!cat) return;
    window.clearTimeout(timer.current);
    const clean = { ...q, groups: q.groups.map((g) => g.map(({ vl, ...r }) => r)), exclude: q.exclude.map(({ vl, ...r }) => r) };
    timer.current = window.setTimeout(() => { api<Counts & { advertiserView?: Counts; sensitive?: boolean }>(countPath, { json: { query: clean } }).then((c) => { setCounts(c); setErr(''); }).catch((e) => setErr(String((e as { body?: { details?: string } }).body?.details || 'Could not count'))); }, 350);
    return () => window.clearTimeout(timer.current);
  }, [q, cat, countPath]);
  const upd = (f: (d: AudQuery) => void) => setQ((p) => { const d: AudQuery = JSON.parse(JSON.stringify(p)); f(d); return d; });
  const list = (d: AudQuery, g: number | 'x') => (g === 'x' ? d.exclude : d.groups[g]);
  const add = (id: string) => upd((d) => { const l = list(d, act); if (l.some((r) => r.a === id)) return; const a = attrs[id]; l.push(a.type === 'range' ? { a: id, lo: a.min, hi: a.max } : a.type === 'text' ? { a: id, txt: '' } : { a: id, v: [], not: false }); });
  if (!cat) return <div className="card">{err || 'Loading attributes…'}</div>;
  const avail = (a: Attr) => !a.panels || a.id.startsWith('c.') ? true : q.sources.some((s) => a.panels!.includes(s));
  const shown = counts?.total, below = client ? counts?.below : counts?.advertiserView?.below;
  const s = search.toLowerCase();
  const group = (g: number | 'x') => {
    const rules = g === 'x' ? q.exclude : q.groups[g];
    return (
      <div key={String(g)} className={`abgrp ${act === g ? 'on' : ''} ${g === 'x' ? 'ex' : ''}`}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <b className="small">{g === 'x' ? 'Exclude members who match ANY of these' : g === 0 ? 'Include members who match ALL of these' : 'OR match ALL of these'}</b>
          <span className="row">{act === g ? <span className="badge">Adding here</span> : <button className="btn" type="button" onClick={() => setAct(g)}>Add here</button>}{g !== 'x' && g > 0 && <button className="btn" type="button" aria-label="Remove group" onClick={() => { upd((d) => { d.groups.splice(g, 1); }); setAct(0); }}>✕</button>}</span>
        </div>
        {!rules.length && <p className="small muted">Pick attributes from the list.</p>}
        {rules.map((r, i) => { const a = attrs[r.a]; if (!a) return null; return (
          <div key={r.a} className="abrule">
            <div className="row" style={{ justifyContent: 'space-between' }}><b className="small" title={a.question}>{a.label} {a.sensitive && <span className="badge b-warn">Sensitive</span>} {a.mapping === 'suggested' && !client && <span className="badge" title="Cross-panel mapping suggested by MADP — approve it in MADP">Approve in MADP</span>} {!avail(a) && <span className="badge b-bad">{client ? 'Not in the selected audience' : 'Not in selected panels'}</span>}</b>
              <span className="row">{(a.type === 'multi' || a.type === 'lookup') && <button type="button" className="btn" onClick={() => upd((d) => { const x = list(d, g)[i]; x.not = !x.not; })}>{r.not ? 'is none of' : 'is any of'}</button>}<button type="button" className="btn" aria-label={`Remove ${a.label}`} onClick={() => upd((d) => { list(d, g).splice(i, 1); })}>✕</button></span></div>
            {a.question && a.question !== a.label && <p className="small muted" style={{ margin: '2px 0 6px' }}>{a.question}</p>}
            {a.type === 'multi' && <div className="row" style={{ gap: 6 }}>{(a.options || []).map(([l, v]) => { const on = (r.v || []).includes(v); return <button type="button" key={v} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => upd((d) => { const x = list(d, g)[i]; x.v = on ? (x.v || []).filter((y) => y !== v) : [...(x.v || []), v]; })}>{l}</button>; })}</div>}
            {a.type === 'lookup' && <LookupPicker attr={a} rule={r} optionsPath={optionsPath} onChange={(v, vl) => upd((d) => { const x = list(d, g)[i]; x.v = v; x.vl = vl; })} />}
            {a.type === 'range' && <div className="row"><input className="btn" style={{ width: 90 }} type="number" aria-label="From" value={r.lo} min={a.min} max={a.max} onChange={(e) => upd((d) => { list(d, g)[i].lo = Number(e.target.value); })} /> to <input className="btn" style={{ width: 90 }} type="number" aria-label="To" value={r.hi} min={a.min} max={a.max} onChange={(e) => upd((d) => { list(d, g)[i].hi = Number(e.target.value); })} /></div>}
            {a.type === 'text' && <input className="btn" style={{ width: '100%' }} aria-label={a.label} placeholder={a.id === 'c.pin' ? '110085, 122001' : 'Delhi, Pune'} value={r.txt} onChange={(e) => upd((d) => { list(d, g)[i].txt = e.target.value; })} />}
          </div>); })}
      </div>);
  };
  return (
    <div className="abld">
      <div className="card abcat"><h2>Profile filters</h2>
        <input className="btn" style={{ width: '100%', margin: '10px 0' }} placeholder="Search filters — e.g. car, income, specialty" aria-label="Search filters" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="abl">{cat.catalog.map((c) => {
          const as = c.attributes.filter((a) => !s || a.label.toLowerCase().includes(s) || (a.question || '').toLowerCase().includes(s) || a.options?.some((o) => o[0].toLowerCase().includes(s)));
          if (!as.length) return null;
          const isOpen = !!s || open[c.category];
          return <div key={c.category}><button type="button" className="abhead" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [c.category]: !open[c.category] })}><span>{c.category}</span><small>{as.length} {isOpen ? '▾' : '▸'}</small></button>
            {isOpen && as.map((a) => <button type="button" key={a.id} title={a.question} className={`abat ${avail(a) ? '' : 'na'}`} onClick={() => add(a.id)}><span>{a.label}{a.sensitive ? ' •' : ''}</span><small>{avail(a) ? '+' : 'other panel'}</small></button>)}</div>;
        })}</div>
        {client && <p className="small muted">Health audiences are set up by your account manager.</p>}
      </div>
      <div>
        <div className="card" style={{ marginBottom: 12 }}><b className="small">Panels</b><div style={{ marginTop: 8 }}><Chips options={Object.keys(cat.sources)} labels={cat.sources} value={q.sources} onChange={(v) => upd((d) => { d.sources = v; })} /></div></div>
        {q.groups.map((_, i) => group(i))}
        <button type="button" className="btn" style={{ margin: '6px 0 12px' }} onClick={() => { upd((d) => { d.groups.push([]); }); setAct(q.groups.length); }}>+ Add OR group</button>
        {group('x')}
      </div>
      <div className="card abcnt">
        <small className="muted">Matching members (consented)</small>
        <div className="abbig" aria-live="polite">{err ? '—' : shown == null ? (below ? `< ${below}` : '…') : shown.toLocaleString('en-IN')}</div>
        {err && <div className="err small">{err}</div>}
        {below && <div className="sug" style={{ borderColor: 'var(--bad)' }}>Too small to target. Audiences under {below} people are hidden so nobody can be identified.</div>}
        {counts?.sensitive && <div className="sug" style={{ borderColor: 'var(--warn)' }}>Health data: only members who gave explicit consent for health offers are counted. Agency use only.</div>}
        {!client && counts?.advertiserView && <p className="small muted">Advertisers would see: {counts.advertiserView.total == null ? `under ${counts.advertiserView.below}` : counts.advertiserView.total.toLocaleString('en-IN')}</p>}
        <table style={{ marginTop: 8 }}><tbody>{([['Website / app', counts?.web], ['Email', counts?.email], ['WhatsApp', counts?.wa]] as [string, number | null | undefined][]).map(([k, v]) => <tr key={k}><td>{k}</td><td className="n">{v == null ? '—' : Number(v).toLocaleString('en-IN')}</td></tr>)}</tbody></table>
        <div className="sug" style={{ background: 'var(--okbg)', borderColor: 'var(--ok)' }}>{client ? 'You see counts only. Names, phone numbers and emails are never shown or exported.' : 'Advertisers only ever see counts. Survey answers are never used for targeting.'}</div>
        {onSave && <div style={{ marginTop: 12 }}><div className="field"><label htmlFor="audn">Audience name</label><input id="audn" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pune IT managers" /></div><button className="btn p" type="button" disabled={!name || shown == null} onClick={() => void onSave(name, { ...q, groups: q.groups.map((g) => g.map(({ vl, ...r }) => r)), exclude: q.exclude.map(({ vl, ...r }) => r) }).then(() => setName(''))}>Save audience</button></div>}
      </div>
    </div>
  );
}
