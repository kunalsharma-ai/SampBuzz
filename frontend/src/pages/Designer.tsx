// Design Editor: original templates, every social/ad/print size, brand kits, drag-and-drop editing,
// resize-for-all, bulk designs from CSV, live data blocks, animation and video, client-editable parts,
// comments and approval, exports, and "use as ad creative". AI tools are off unless an admin enables them.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, postBlob, uploadMedia } from '../api';
import { useApi } from '../hooks';
import { Badge, Empty, Err, InfoTip, OrgSelect, Page, errText, when } from '../ui';
import * as Eng from '../design/engine';
import { PREMIUM_IDS } from '../design/premium';

/* eslint-disable @typescript-eslint/no-explicit-any */
const E = Eng as any;
type Doc = any; type Layer = any;
const { SIZES, SZ, PAL, FP, FONTS, C0, TPL, TP, PP, FF, CKEYS, FLT, IC } = E;
const build = (d: Doc, pg: any, W?: number, H?: number) => E.build(d, pg, W, H);
const svg = (b: any, w: number, edit = false, sel?: string | null): string => E.svgDoc(b, w, edit, sel);

const CATS: [string, string][] = [['all', 'All'], ['post', 'Social posts'], ['story', 'Stories & reels'], ['ad', 'Ads & banners'], ['thumb', 'Thumbnails'], ['logo', 'Logos'], ['print', 'Print'], ['pres', 'Presentations']];
const RAIL: [string, string][] = [['templates', 'Design'], ['sizes', 'Resize'], ['text', 'Text'], ['elements', 'Elements'], ['bgs', 'Backgrounds'], ['uploads', 'Uploads'], ['brand', 'Brand'], ['data', 'Live data'], ['animate', 'Animate'], ['ai', 'AI'], ['comments', 'Comments']];
// Quick starts on the home page: the most-used sizes, one click each.
const QUICK: [string, string, string, string][] = [['ig-sq', 'Instagram post', '1080×1080', 'M4 4h16v16H4zM9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0M16.5 7.5h.01'], ['ig-st', 'Story / Reel', '1080×1920', 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m3 7 5 3-5 3z'], ['yt-th', 'YouTube thumbnail', '1280×720', 'M2 7a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3zm8 2v6l5-3z'], ['li-post', 'LinkedIn post', '1200×627', 'M4 4h16v16H4zM8 10v6M8 7v.01M12 16v-3a2 2 0 0 1 4 0v3M12 10v6'], ['p-a4', 'Poster / flyer A4', '2480×3508', 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h5'], ['lg-sq', 'Logo', '500×500', 'M12 2l3 7h7l-5.5 4.5 2 7.5L12 17l-6.5 4 2-7.5L2 9h7z']];
// Background presets: smooth two-colour gradients and solids (applied to the current page).
const BGS: any[] = [['#0f0c29', '#302b63'], ['#1e1b4b', '#2563eb'], ['#0f766e', '#22d3ee'], ['#7c2d12', '#f97316'], ['#831843', '#f472b6'], ['#14532d', '#84cc16'], ['#1c1917', '#d4af37'], ['#312e81', '#a855f7'], ['#0c4a6e', '#38bdf8'], ['#450a0a', '#ef4444'], ['#fdf2f8', '#fbcfe8'], ['#f0fdf4', '#bbf7d0'], ['#fff7ed', '#fed7aa'], ['#eef2ff', '#c7d2fe'], ['#f8fafc', '#e2e8f0'], ['#fefce8', '#fde68a']].map(([a, b], i) => ({ g: [a, b], a: [135, 160, 120, 90, 45, 180][i % 6] }));
const SOLIDS = ['#ffffff', '#f8fafc', '#0f172a', '#000000', '#1e3a8a', '#065f46', '#7f1d1d', '#facc15'];
const FORMULAS = ['Earn ₹50 in 10 minutes — from your phone', '72% of Indians say they save more in 2027', 'The 2027 guide to smarter shopping', 'Join 2,00,000+ members who get paid for opinions', 'Last chance: 40% off ends Sunday', 'What 10,000 doctors told us about AI in clinics', 'Stop guessing. Start asking your customers.', '5 things we learned from 1 million survey answers'];
const repSize = (t: any, cat: string) => (t.logo ? 'lg-sq' : t.cat.includes('thumb') ? 'yt-th' : cat === 'story' ? 'ig-st' : cat === 'ad' ? 'd-mr' : cat === 'print' ? 'p-a4' : cat === 'pres' ? 'p-pres' : 'ig-sq');
const Html = ({ h, className }: { h: string; className?: string }) => <div className={className} dangerouslySetInnerHTML={{ __html: h }} />;
const thumb = (tpl: string, sz: string, pal: string, font: string, disp = 180) => { const s = SZ[sz]; const d = E.newDoc(tpl, sz, pal, font); return svg(build(d, d.pages[0]), s.w >= s.h ? disp : (disp * s.w) / s.h); };
function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  return <div className="dmodal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.target === e.currentTarget && onClose()}><div className={`dmbox ${wide ? 'wide' : ''}`}><div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}><h2>{title}</h2><button className="btn" onClick={onClose} aria-label="Close">✕</button></div>{children}</div></div>;
}
const dataUrlOf = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });

export default function Designer() {
  const [open, setOpen] = useState<{ id?: string; doc: Doc } | null>(null);
  return open ? <Editor key={open.id || 'new'} id={open.id} initial={open.doc} onClose={() => setOpen(null)} /> : <Home onOpen={(doc, id) => setOpen({ doc, id })} />;
}

// ── Home: templates, sizes, my designs, brand kits ────────────────────────────
function Home({ onOpen }: { onOpen: (d: Doc, id?: string) => void }) {
  const [tab, setTab] = useState('templates');
  const [cat, setCat] = useState('all'), [pal, setPal] = useState('royal'), [font, setFont] = useState('jak'), [q, setQ] = useState('');
  const mine = useApi<{ _id: string; name: string; sz: string; W: number; H: number; status: string; updatedAt: string; comments: number; clientTemplate?: boolean }[]>(tab === 'mine' ? '/designs' : null);
  const settings = useApi<{ aiEnabled: boolean }>('/designs/settings');
  const [err, setErr] = useState('');
  const [find, setFind] = useState('');
  const list = TPL.filter((t: any) => (cat === 'all' || t.cat.includes(cat)) && (!find || t.n.toLowerCase().includes(find.toLowerCase()) || t.cat.some((c: string) => c.includes(find.toLowerCase()))));
  const openSaved = async (id: string) => { try { const d = await api<{ doc: Doc }>(`/designs/${id}`); onOpen(d.doc, id); } catch (e) { setErr(errText(e)); } };
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => { if (tab !== 'mine' || !mine.data) return; let live = true; (async () => { const t: Record<string, string> = {}; for (const m of mine.data!.slice(0, 40)) { try { const d = (await api<{ doc: Doc }>(`/designs/${m._id}`)).doc; t[m._id] = svg(build(d, d.pages[0]), d.W >= d.H ? 180 : (180 * d.W) / d.H); } catch { /* skip */ } } if (live) setThumbs(t); })(); return () => { live = false; }; }, [mine.data, tab]);
  return (
    <Page title="Design Editor" sub="Original templates, every social, ad, print and logo size, brand kits, one-click resize, bulk designs, animation and video — built into SampBuzz." actions={<><span className={`badge ${settings.data?.aiEnabled ? '' : 'b-ok'}`}>{settings.data?.aiEnabled ? 'AI tools on' : 'AI-free mode'}</span><button className="btn p" onClick={() => setTab('sizes')}>+ New design</button></>}>
      <Err e={err} />
      <div className="dhero">
        <div className="dhero-txt"><h2>What will you design today?</h2><p>{TPL.length} layouts · {Object.keys(SZ).length} sizes · {PAL.length} colour styles — every layout re-flows to every size.</p>
          <div className="dhero-search"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm10 2-4.3-4.3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg><input aria-label="Search templates and sizes" placeholder="Search templates and sizes — poster, story, sale, logo…" value={find} onChange={(e) => { setFind(e.target.value); setQ(e.target.value); if (tab !== 'templates' && tab !== 'sizes') setTab('templates'); }} /></div></div>
        <div className="dquick">{QUICK.map(([sz, n, dim, ic]) => SZ[sz] && <button key={sz} className="dqk" onClick={() => onOpen(E.newDoc(sz === 'lg-sq' ? 'logo-badge' : 'glass', sz, pal, font))}><span className="dqi"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ic} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span><b>{n}</b><small>{dim}</small></button>)}</div>
      </div>
      <div className="row" style={{ marginBottom: 14 }}>{[['templates', 'Templates'], ['sizes', 'All sizes'], ['mine', 'My designs'], ['brand', 'Brand kits']].map(([k, l]) => <button key={k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'templates' && <>
        <div className="row" style={{ marginBottom: 10 }}>{CATS.map(([k, l]) => <button key={k} className={`chip ${cat === k ? 'on' : ''}`} onClick={() => setCat(k)}>{l}</button>)}</div>
        <div className="row" style={{ marginBottom: 10, gap: 6 }}><span className="small muted">Colours</span>{PAL.map((p: any) => <button key={p.id} className={`chip ${pal === p.id ? 'on' : ''}`} onClick={() => setPal(p.id)} title={p.n}><span className="swr">{['bg1', 'bg2', 'acc'].map((c) => <i key={c} style={{ background: p[c] }} />)}</span> {p.n}</button>)}</div>
        <div className="row" style={{ marginBottom: 16, gap: 6 }}><span className="small muted">Fonts</span>{FP.map((f: any) => <button key={f.id} className={`chip ${font === f.id ? 'on' : ''}`} style={{ fontFamily: `'${f.h}'` }} onClick={() => setFont(f.id)}>{f.n}</button>)}</div>
        {!list.length && <Empty>No template matches “{find}”. Try “sale”, “story” or “poster”.</Empty>}
        <div className="dgrid">{list.map((t: any) => { const sz = repSize(t, cat); return <button key={t.id} className="dcard" onClick={() => onOpen(E.newDoc(t.id, sz, pal, font))}>{PREMIUM_IDS.includes(t.id) && <span className="dnew">NEW</span>}<Html className="dth" h={thumb(t.id, sz, pal, font)} /><div className="dm"><b>{t.n}</b><small>{SZ[sz].short} · works in every size</small></div></button>; })}</div>
        <p className="small muted" style={{ marginTop: 12 }}>{TPL.length} original layouts × {PAL.length} colour styles × {FP.length} font pairs; every layout re-flows to all {Object.keys(SZ).length} sizes.</p>
      </>}
      {tab === 'sizes' && <>
        <input className="btn" style={{ maxWidth: 420, marginBottom: 12 }} placeholder="Search sizes — story, cover, 300×250, logo…" aria-label="Search sizes" value={q} onChange={(e) => setQ(e.target.value)} />
        {SIZES.map(([g, ss]: [string, any[]]) => { const f = ss.filter((s) => !q || `${g} ${s[1]} ${s[2]}×${s[3]}`.toLowerCase().includes(q.toLowerCase())); return f.length ? <div key={g}><h3 style={{ margin: '14px 0 8px', fontSize: 14 }}>{g}</h3><div className="dszg">{f.map((s) => { const r = s[2] / s[3]; return <button key={s[0]} className="dszb" onClick={() => onOpen(E.newDoc(/^lg|pp|logo|fav/.test(s[0]) ? 'logo-badge' : s[0] === 'yt-th' ? 'thumb' : 'hero', s[0], pal, font))}><span className="ratio"><i style={{ width: r >= 1 ? 34 : 34 * r, height: r >= 1 ? 34 / r : 34 }} /></span><span><b>{s[1]}</b><small>{s[2]} × {s[3]} px</small></span></button>; })}</div></div> : null; })}
        <p className="small muted">Sizes follow each platform’s published recommendations and live in one list so they can be updated when platforms change.</p>
      </>}
      {tab === 'mine' && (mine.data?.length ? <div className="dgrid">{mine.data.map((m) => <button key={m._id} className="dcard" onClick={() => void openSaved(m._id)}>{thumbs[m._id] ? <Html className="dth" h={thumbs[m._id]} /> : <div className="dth" />}<div className="dm"><b>{m.name}</b><small>{SZ[m.sz]?.short || `${m.W}×${m.H}`} · {when(m.updatedAt)}</small><span className="row" style={{ gap: 6 }}><Badge s={m.status === 'approved' || m.status === 'published' ? 'active' : m.status === 'in_review' ? 'approval' : 'draft'} />{m.clientTemplate && <span className="badge">Client template</span>}{m.comments > 0 && <span className="badge">{m.comments} comments</span>}</span></div></button>)}</div> : <Empty>{mine.loading ? 'Loading…' : 'No saved designs yet.'}</Empty>)}
      {tab === 'brand' && <div className="grid g2">{PAL.filter((p: any) => p.brand).map((p: any) => <div key={p.id} className="card"><div className="row"><Html h={thumb('logo-badge', 'lg-sq', p.id, 'jak', 64)} /><div><h2>{p.brand}</h2><span className="small muted">Plus Jakarta Sans + Inter</span></div></div><div className="row" style={{ marginTop: 10, gap: 8 }}>{['bg1', 'bg2', 'acc', 'acc2', 'soft', 'dark'].map((c) => <span key={c} style={{ display: 'grid', justifyItems: 'center', gap: 2 }}><i style={{ width: 38, height: 38, borderRadius: 10, background: p[c], display: 'block', border: '1px solid var(--line)' }} /><small className="muted" style={{ fontSize: 10.5 }}>{p[c]}</small></span>)}</div><button className="btn" style={{ marginTop: 10 }} onClick={() => onOpen(E.newDoc('hero', 'ig-sq', p.id, 'jak'))}>New design in this brand</button></div>)}</div>}
    </Page>
  );
}

// ── Editor ────────────────────────────────────────────────────────────────────
function Editor({ id: initialId, initial, onClose }: { id?: string; initial: Doc; onClose: () => void }) {
  const docRef = useRef<Doc>(JSON.parse(JSON.stringify(initial)));
  const [id, setId] = useState(initialId);
  const [, setVer] = useState(0);
  const bump = () => setVer((v) => v + 1);
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState('templates');
  const [client, setClient] = useState(false);
  const [modal, setModal] = useState<'' | 'resize' | 'bulk' | 'play' | 'export' | 'use'>('');
  const [toast, setToast] = useState('');
  const [saved, setSaved] = useState<'saved' | 'saving' | 'unsaved'>(initialId ? 'saved' : 'unsaved');
  const [err, setErr] = useState('');
  const [guides, setGuides] = useState({ v: false, h: false });
  const hist = useRef<string[]>([]), fut = useRef<string[]>([]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(600);
  const [zoom, setZoom] = useState(1);
  const ups = useRef<string[]>([]);
  const settings = useApi<{ aiEnabled: boolean }>('/designs/settings');
  const d = docRef.current, pg = d.pages[d.pg];
  const b = build(d, pg);
  const selL: Layer | undefined = sel ? b.L.find((l: Layer) => l.lid === sel) : undefined;
  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(''), 2400); };
  const snap = () => { hist.current.push(JSON.stringify(docRef.current)); if (hist.current.length > 60) hist.current.shift(); fut.current = []; setSaved('unsaved'); };
  const undo = () => { if (!hist.current.length) return say('Nothing to undo'); fut.current.push(JSON.stringify(docRef.current)); docRef.current = JSON.parse(hist.current.pop()!); setSel(null); setSaved('unsaved'); bump(); };
  const redo = () => { if (!fut.current.length) return say('Nothing to redo'); hist.current.push(JSON.stringify(docRef.current)); docRef.current = JSON.parse(fut.current.pop()!); setSaved('unsaved'); bump(); };
  // Same semantics as the preview engine: template layers store overrides per role so they survive resizing.
  const setProp = (l: Layer, key: string, v: any, noSnap = false) => {
    if (!noSnap) snap(); else setSaved('unsaved');
    const doc = docRef.current, p = doc.pages[doc.pg];
    if (l.custom) { const c = p.custom[+l.lid.slice(1)]; const s = Math.min(doc.W / p.bw, doc.H / p.bh); if (key === 'x') c.x = (v * p.bw) / doc.W; else if (key === 'y') c.y = (v * p.bh) / doc.H; else if (['w', 'h', 'size'].includes(key)) c[key] = v / s; else c[key] = v; return; }
    const o = p.ov[l.rid] || (p.ov[l.rid] = {});
    const base = build(doc, { ...p, ov: { ...p.ov, [l.rid]: {} } }).L.find((x: Layer) => x.rid === l.rid);
    if (key === 'text') { if (CKEYS.includes(l.rid)) p.C[l.rid] = v; else o.text = v; } else if (key === 'x') o.dx = (v - base.x) / doc.W; else if (key === 'y') o.dy = (v - base.y) / doc.H; else if (key === 'size') o.sk = v / base.size; else if (key === 'w') o.wk = v / base.w; else if (key === 'h') o.hk = v / base.h; else o[key] = v;
  };
  const addCustom = (l: Layer) => { snap(); const p = docRef.current.pages[docRef.current.pg], doc = docRef.current; const s = Math.min(doc.W / p.bw, doc.H / p.bh); const c = { ...l, x: (l.x * p.bw) / doc.W, y: (l.y * p.bh) / doc.H, w: l.w / s, h: (l.h || 0) / s, size: l.size ? l.size / s : undefined, rid: 'custom' }; p.custom.push(c); setSel('c' + (p.custom.length - 1)); bump(); return c; };
  const delSel = () => { if (!selL) return; snap(); const p = docRef.current.pages[docRef.current.pg]; if (selL.custom) p.custom.splice(+selL.lid.slice(1), 1); else (p.ov[selL.rid] || (p.ov[selL.rid] = {})).del = 1; setSel(null); bump(); };
  const dupSel = () => { if (!selL) return; const u = Math.min(d.W, d.H) / 50; addCustom({ ...selL, x: selL.x + u, y: selL.y + u, rid: 'custom', lid: undefined, custom: undefined, gid: undefined }); say('Duplicated'); };
  const resizeDoc = (sz: string) => { snap(); const doc = docRef.current, s = SZ[sz]; doc.pages.forEach((p: any) => Object.values(p.ov).forEach((o: any) => { if (o && typeof o === 'object') { delete o.dx; delete o.dy; delete o.wk; delete o.hk; } })); doc.sz = sz; doc.W = s.w; doc.H = s.h; setSel(null); bump(); say('Resized to ' + s.n); };

  // Autosave (debounced) — designs are stored per workspace with the last 10 versions.
  useEffect(() => {
    if (saved !== 'unsaved') return;
    const t = window.setTimeout(async () => {
      setSaved('saving');
      const doc = docRef.current, body = { name: doc.name, sz: doc.sz, W: doc.W, H: doc.H, doc };
      try { if (id) await api(`/designs/${id}`, { method: 'PUT', json: body }); else { const r = await api<{ _id: string }>('/designs', { json: body }); setId(r._id); } setSaved('saved'); setErr(''); } catch (e) { setSaved('unsaved'); setErr('Could not save: ' + errText(e)); }
    }, 1500);
    return () => window.clearTimeout(t);
  });
  useEffect(() => { const ro = new ResizeObserver(() => setBoxW(canvasRef.current?.clientWidth || 600)); if (canvasRef.current) ro.observe(canvasRef.current); return () => ro.disconnect(); }, []);
  useEffect(() => { document.fonts?.ready.then(() => bump()); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = (e.target as HTMLElement).tagName; if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t) || modal) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if ((e.ctrlKey || e.metaKey) && key === 'y') { e.preventDefault(); redo(); return; }
      if ((e.ctrlKey || e.metaKey) && key === 'd') { e.preventDefault(); dupSel(); return; }
      if (!selL) return;
      if (key === 'delete' || key === 'backspace') { e.preventDefault(); delSel(); return; }
      const st = (e.shiftKey ? 10 : 1) * Math.max(1, d.W / 540), mv = ({ arrowleft: [-st, 0], arrowright: [st, 0], arrowup: [0, -st], arrowdown: [0, st] } as Record<string, number[]>)[key];
      if (mv && !selL.lock) { e.preventDefault(); setProp(selL, 'x', selL.x + mv[0]); setProp(selL, 'y', selL.y + mv[1], true); bump(); }
    };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });

  // Canvas pointer handling (select, drag with centre snapping, corner resize)
  const dispW = Math.max(220, Math.min(boxW - 40, (innerHeight * 0.66 * d.W) / d.H)) * zoom;
  const onDown = (e: React.PointerEvent) => {
    const svgEl = canvasRef.current?.querySelector('svg'); if (!svgEl) return;
    const pt = (ev: PointerEvent | React.PointerEvent) => { const p = svgEl.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; return p.matrixTransform(svgEl.getScreenCTM()!.inverse()); };
    const target = e.target as Element, h = target.closest('[data-h]'), el = target.closest('[data-lid]');
    if (h && selL) {
      e.preventDefault(); const p0 = pt(e), w0 = selL.w, h0 = selL.t === 'text' ? E.th(selL) : selL.h; snap();
      const mv = (ev: PointerEvent) => { const p = pt(ev); const nw = Math.max(10, w0 + (p.x - p0.x)); if (selL.t === 'text') setProp(selL, 'w', nw, true); else if (ev.shiftKey || (selL.t === 'img' && selL.shape === 'circle')) { const k = nw / w0; setProp(selL, 'w', w0 * k, true); setProp(selL, 'h', h0 * k, true); } else { setProp(selL, 'w', nw, true); setProp(selL, 'h', Math.max(10, h0 + (p.y - p0.y)), true); } bump(); };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); return;
    }
    if (!el) { setSel(null); return; }
    const l = b.L.find((x: Layer) => x.lid === (el as HTMLElement).dataset.lid); if (!l) return;
    if (client && !l.cedit) { say('Locked by the agency in client view'); return; }
    setSel(l.lid); if (l.lock) return;
    e.preventDefault(); const p0 = pt(e), x0 = l.x, y0 = l.y; let moved = false;
    const grp = l.custom && l.gid ? b.L.filter((x: Layer) => x.gid === l.gid && x.lid !== l.lid).map((x: Layer) => [x, x.x, x.y]) : [];
    const mv = (ev: PointerEvent) => { const p = pt(ev); let nx = x0 + p.x - p0.x, ny = y0 + p.y - p0.y; if (!moved) { snap(); moved = true; } const lh = l.t === 'text' ? E.th(l) : l.h, sn = d.W / 100; let gv = false, gh = false; if (Math.abs(nx + l.w / 2 - d.W / 2) < sn) { nx = d.W / 2 - l.w / 2; gv = true; } if (Math.abs(ny + lh / 2 - d.H / 2) < sn) { ny = d.H / 2 - lh / 2; gh = true; } setProp(l, 'x', nx, true); setProp(l, 'y', ny, true); grp.forEach(([x, ax, ay]: any) => { setProp(x, 'x', ax + nx - x0, true); setProp(x, 'y', ay + ny - y0, true); }); setGuides({ v: gv, h: gh }); bump(); };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); setGuides({ v: false, h: false }); }; addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  let canvasHtml = svg(b, dispW, true, sel);
  if (guides.v) canvasHtml = canvasHtml.replace(/id="gdv"([^>]*)opacity="0"/, 'id="gdv"$1opacity="1"');
  if (guides.h) canvasHtml = canvasHtml.replace(/id="gdh"([^>]*)opacity="0"/, 'id="gdh"$1opacity="1"');

  const P = PP(d.pal), F = FF(d.font), u = Math.min(d.W, d.H) / 100;
  const placeImg = (src: string) => { if (selL && selL.t === 'img') { setProp(selL, 'src', src); bump(); say('Photo placed'); return; } const i = new Image(); i.onload = () => { const s = Math.min((d.W * 0.6) / i.width, (d.H * 0.6) / i.height); const c = addCustom(E.I('c', (d.W - i.width * s) / 2, (d.H - i.height * s) / 2, i.width * s, i.height * s)); c.src = src; bump(); }; i.src = src; };
  const removePlainBg = async () => {
    if (!selL || selL.t !== 'img' || !selL.src) return say('Select a photo first');
    const im: HTMLImageElement | null = await E.loadImg(selL.src); if (!im) return;
    const c = document.createElement('canvas'); const s = Math.min(1, 1600 / Math.max(im.width, im.height)); c.width = im.width * s; c.height = im.height * s; const x = c.getContext('2d')!; x.drawImage(im, 0, 0, c.width, c.height);
    const D = x.getImageData(0, 0, c.width, c.height), p = D.data; const cs = [[0, 0], [c.width - 1, 0], [0, c.height - 1], [c.width - 1, c.height - 1]].map(([a, bb]) => { const i = (bb * c.width + a) * 4; return [p[i], p[i + 1], p[i + 2]]; }); const bg = [0, 1, 2].map((j) => cs.reduce((t, v) => t + v[j], 0) / 4);
    for (let i = 0; i < p.length; i += 4) { const dd = Math.abs(p[i] - bg[0]) + Math.abs(p[i + 1] - bg[1]) + Math.abs(p[i + 2] - bg[2]); if (dd < 60) p[i + 3] = 0; else if (dd < 100) p[i + 3] = Math.round((p[i + 3] * (dd - 60)) / 40); }
    x.putImageData(D, 0, 0); setProp(selL, 'src', c.toDataURL('image/png')); bump(); say('Background removed (colour-based, AI-free)');
  };
  // Smart focus (AI-free): finds the busiest part of each photo (edge energy) and keeps it in frame in every size.
  const smartFocus = async (all: boolean) => {
    const doc = docRef.current; const targets: [any, Layer][] = [];
    doc.pages.forEach((p: any) => build(doc, p).L.forEach((l: Layer) => { if (l.t === 'img' && l.src && (all || (p === pg && l.lid === selL?.lid))) targets.push([p, l]); }));
    if (!targets.length) return say(all ? 'Add a photo first' : 'Select a photo first');
    snap(); const cur = doc.pg;
    for (const [p, l] of targets) {
      const f = await focusOf(l.src); if (!f) continue;
      doc.pg = doc.pages.indexOf(p); setProp(l, 'fx', f[0], true); setProp(l, 'fy', f[1], true);
    }
    doc.pg = cur; bump(); say(`Focus set on ${targets.length} photo${targets.length > 1 ? 's' : ''} — they stay in frame in every size`);
  };
  const addLive = (kind: string) => {
    const W = d.W, H = d.H, g = 'g' + Date.now(), x = W * 0.1, y = H * 0.3, w = W * 0.8, h = H * 0.42; const add = (l: Layer) => { const c = addCustom(l); c.gid = g; return c; };
    if (kind === 'stat') { add(E.R('c', x, y, w, h * 0.6, '#ffffff', { r: u * 3, op: 0.96 })); add(E.T('c', '5,34,600', x, y + h * 0.1, w, u * 11, { font: F.h, weight: F.hw, color: P.bg2, align: 'center', lh: 1 })); add(E.T('c', 'Panel members across all panels', x, y + h * 0.38, w, u * 3, { font: F.b, weight: 600, color: '#475569', align: 'center' })); add(E.T('c', '● LIVE · updates automatically', x, y + h * 0.48, w, u * 2.2, { font: F.b, weight: 700, color: '#16a34a', align: 'center' })); }
    else { const vals = kind === 'panel' ? [['MH', 82], ['UP', 71], ['DL', 64], ['KA', 55], ['TN', 41]] : [['Yes', 62], ['No', 24], ['Not sure', 14]]; add(E.R('c', x, y, w, h, '#ffffff', { r: u * 3, op: 0.96 })); add(E.T('c', kind === 'panel' ? 'Members by state (thousands)' : 'Would you try a rewards card?', x + u * 3, y + u * 3, w - u * 6, u * 3.2, { font: F.b, weight: 700, color: P.dark })); const bw = (w - u * 6) / vals.length; vals.forEach((v: any, i) => { const bh = ((h - u * 18) * v[1]) / 100; add(E.R('c', x + u * 3 + i * bw + bw * 0.15, y + h - u * 7 - bh, bw * 0.7, bh, P.bg2, { r: u })); add(E.T('c', v[0], x + u * 3 + i * bw, y + h - u * 5.6, bw, u * 2.4, { font: F.b, weight: 600, color: '#475569', align: 'center' })); add(E.T('c', kind === 'panel' ? String(v[1]) : v[1] + '%', x + u * 3 + i * bw, y + h - u * 10.5 - bh, bw, u * 2.6, { font: F.b, weight: 800, color: P.dark, align: 'center' })); }); add(E.T('c', '● LIVE from ' + (kind === 'panel' ? 'MADP' : 'SampBuzz survey'), x + u * 3, y + u * 7.4, w, u * 2, { font: F.b, weight: 700, color: '#16a34a' })); }
    bump(); say('Live data block added — it moves as one group');
  };

  const left = (() => {
    const txt = (text: string, size: number, o: any) => addCustom(E.T('custom', text, d.W * 0.1, d.H * 0.42, d.W * 0.8, size, { color: P.light ? P.dark : '#fff', align: 'center', ...o }));
    switch (tab) {
      case 'templates': return <><h3>Layouts</h3><p className="small muted">Your text and photos stay when you switch.</p><div className="dlays">{TPL.map((t: any) => <button key={t.id} className={`dcard ${pg.tpl === t.id ? 'on' : ''}`} onClick={() => { snap(); pg.tpl = t.id; pg.ov = {}; Object.entries(TP(t.id).def || {}).forEach(([k, v]) => { if (pg.C[k] === C0[k]) pg.C[k] = v; }); setSel(null); bump(); }}><Html className="dth sm" h={svg(build(d, { ...pg, tpl: t.id, ov: {}, custom: [] }), d.W >= d.H ? 100 : (100 * d.W) / d.H)} /><div className="dm"><small>{t.n}</small></div></button>)}</div></>;
      case 'sizes': return <><h3>Change size</h3><p className="small muted">Layouts re-flow automatically. Use “Resize for all” for many sizes at once.</p>{SIZES.map(([g, ss]: [string, any[]]) => <div key={g}><div className="small" style={{ margin: '10px 0 4px' }}><b>{g}</b></div>{ss.map((s) => <button key={s[0]} className={`daddt ${d.sz === s[0] ? 'on' : ''}`} onClick={() => resizeDoc(s[0])}><b className="small">{s[1]}</b> <span className="small muted">{s[2]}×{s[3]}</span></button>)}</div>)}</>;
      case 'text': return <><h3>Add text</h3><button className="daddt" onClick={() => txt('Your heading', u * 9, { font: F.h, weight: F.hw })}><b style={{ fontFamily: `'${F.h}'`, fontSize: 20 }}>Add a heading</b></button><button className="daddt" onClick={() => txt('Your subheading', u * 5, { font: F.b, weight: 700 })}><b>Add a subheading</b></button><button className="daddt" onClick={() => txt('Add a little bit of body text here.', u * 3.4, { font: F.b, weight: 500, lh: 1.4 })}>Add body text</button><button className="daddt" onClick={() => txt('with love ✦', u * 7, { font: 'Caveat', weight: 700 })}><span style={{ fontFamily: 'Caveat', fontSize: 18 }}>Handwritten note</span></button>
        <h3>Headline formulas <span className="badge b-ok">AI-free</span></h3>{FORMULAS.map((f) => <button key={f} className="daddt small" onClick={() => { snap(); pg.C.headline = f; bump(); say('Headline updated'); }}>{f}</button>)}</>;
      case 'elements': { const s = u * 24, x = (d.W - s) / 2, y = (d.H - s) / 2, f = P.acc; const shapes: [string, string, () => void][] = [['Rectangle', 'M4 6h16v12H4z', () => addCustom(E.R('c', x, y, s * 1.3, s, f))], ['Rounded', 'M7 5h10a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z', () => addCustom(E.R('c', x, y, s * 1.3, s, f, { r: u * 4 }))], ['Circle', 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', () => addCustom(E.E('c', x, y, s, s, f))], ['Line', 'M4 12h16', () => addCustom(E.R('c', d.W * 0.2, d.H / 2, d.W * 0.6, Math.max(2, u * 0.6), P.light ? P.dark : '#fff'))], ['Star', 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.6 6.7 19.4l1.2-6L3.4 9.3l6-.7z', () => addCustom(E.PA('c', 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.6 6.7 19.4l1.2-6L3.4 9.3l6-.7z', x, y, s, { fill: f }))], ['Arrow', 'M5 12h14M13 6l6 6-6 6', () => addCustom(E.PA('c', 'M5 12h14M13 6l6 6-6 6', x, y, s, { stroke: f, sw: 2.5 }))], ['Photo frame', 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4', () => addCustom(E.I('c', x, y, s * 1.3, s, { r: u * 2 }))]];
        return <><h3>Shapes</h3><div className="delg">{shapes.map(([n, p, fn]) => <button key={n} title={n} aria-label={n} onClick={fn}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={p} /></svg></button>)}</div>
          <h3>Icons</h3><div className="delg">{Object.keys(IC).slice(0, 40).map((k) => <button key={k} title={k} aria-label={`Icon ${k}`} onClick={() => addCustom(E.PA('c', IC[k], (d.W - u * 18) / 2, (d.H - u * 18) / 2, u * 18, { stroke: P.light ? P.dark : '#fff', sw: 2 }))}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={IC[k]} /></svg></button>)}</div>
          <h3>Stickers</h3>{['NEW', 'LIMITED TIME', 'FREE', 'BESTSELLER', 'SPONSORED', '₹50 REWARD'].map((t) => <button key={t} className="daddt" onClick={() => { const g = 'g' + Date.now(), z = u * 3, tw = E.mw(t, { font: F.b, weight: 800, ls: 0.12 }, z) + z * 2.2; const a = addCustom(E.R('c', d.W * 0.62, d.H * 0.08, tw, z * 2.2, P.acc, { r: z * 1.1, rot: -6 })); a.gid = g; const c = addCustom(E.T('c', t, d.W * 0.62, d.H * 0.08 + z * 0.6, tw, z, { font: F.b, weight: 800, color: P.dark, align: 'center', ls: 0.12, lh: 1, rot: -6 })); c.gid = g; bump(); }}><span className="badge" style={{ background: P.acc, color: P.dark }}>{t}</span></button>)}</>; }
      case 'uploads': return <><h3>Uploads</h3><label className="btn p" style={{ width: '100%', justifyContent: 'center' }}>Upload image<input type="file" hidden accept="image/*" multiple onChange={async (e) => { for (const f of [...(e.target.files || [])]) { if (f.size > 6 * 1024 * 1024) { say('Images must be under 6 MB'); continue; } const src = await dataUrlOf(f); ups.current.unshift(src); placeImg(src); } }} /></label><p className="small muted">Select a photo frame first to fill it; otherwise the image is added as a new layer.</p><div className="dlays">{ups.current.map((src, i) => <button key={i} className="dcard" onClick={() => placeImg(src)}><img src={src} alt={`Upload ${i + 1}`} style={{ width: '100%', aspectRatio: '1', objectFit: 'cover' }} /></button>)}</div><h3>Stock photos</h3><p className="small muted">Approved photos from the Media Library and free-licence images you add there appear here.</p></>;
      case 'brand': return <><h3>Colour style</h3>{PAL.map((p: any) => <button key={p.id} className={`dpalb ${d.pal === p.id ? 'on' : ''}`} onClick={() => { snap(); d.pal = p.id; if (p.brand) d.pages.forEach((x: any) => { if (x.C.brand === C0.brand || PAL.some((q: any) => q.brand === x.C.brand)) x.C.brand = p.brand; }); bump(); }}><span>{p.n}{p.brand ? ' · brand' : ''}</span><span className="swr">{['bg1', 'bg2', 'acc', 'soft'].map((c) => <i key={c} style={{ background: p[c] }} />)}</span></button>)}<h3>Font pair</h3>{FP.map((f: any) => <button key={f.id} className={`dpalb ${d.font === f.id ? 'on' : ''}`} onClick={() => { snap(); d.font = f.id; bump(); }}><b style={{ fontFamily: `'${f.h}'`, fontWeight: f.hw }}>{f.n}</b><span className="small">{f.h} + {f.b}</span></button>)}</>;
      case 'data': return <><h3>Live data blocks</h3><p className="small muted">Numbers from your own tools, refreshed automatically.</p>{[['panel', 'Panel members by state', 'MADP · daily'], ['survey', 'Survey result (bar chart)', 'Choose a study · hourly'], ['stat', 'Big number', 'Members, countries, surveys']].map(([k, l, s]) => <button key={k} className="daddt" onClick={() => addLive(k)}><b className="small">{l}</b><br /><span className="small muted">{s}</span></button>)}<p className="small muted">The real numbers connect to MADP, SampConnect and the Rate Cards tool when those APIs are linked.</p></>;
      case 'animate': return <><h3>Animation</h3><button className="btn p" style={{ width: '100%', justifyContent: 'center' }} onClick={() => { snap(); b.L.forEach((l: Layer) => { if (l.t === 'text') setProp(l, 'anim', l.rid === 'headline' ? 'up' : 'fade', true); else if (l.t === 'img') setProp(l, 'anim', 'zoom', true); else if (/cta|badge|price/.test(l.rid || '')) setProp(l, 'anim', 'pop', true); }); bump(); say('Animations added — press Play'); }}>Auto-animate this page</button><button className="btn" style={{ width: '100%', justifyContent: 'center', marginTop: 6 }} onClick={() => { snap(); b.L.forEach((l: Layer) => setProp(l, 'anim', 'none', true)); bump(); }}>Remove animation</button><div className="field" style={{ marginTop: 10 }}><label htmlFor="adur">Seconds per page</label><input id="adur" type="number" min={2} max={20} value={d.dur} onChange={(e) => { d.dur = Math.min(20, Math.max(2, Number(e.target.value) || 4)); bump(); }} /></div><button className="btn" style={{ width: '100%', justifyContent: 'center' }} onClick={() => setModal('play')}>▶ Play / record video</button><p className="small muted">Each page becomes a scene. WebM export runs in the browser; MP4 is rendered on your server.</p></>;
      case 'ai': return <AiPanel on={!!settings.data?.aiEnabled} enable={() => void api('/designs/settings', { method: 'PUT', json: { aiEnabled: true } }).then(() => { void settings.reload(); say('AI tools switched on'); }).catch((e) => say(errText(e)))} selL={selL} brand={pg.C?.brand} say={say}
        texts={() => b.L.filter((l: Layer) => l.t === 'text' && !l.hide && String(l.text || '').trim())}
        setText={(l: Layer, v: string) => setProp(l, 'text', v, true)} setSrc={(v: string) => { if (selL) { setProp(selL, 'src', v); bump(); } }} snap={snap} bump={bump}
        addHeadline={(t: string) => { const h = b.L.find((l: Layer) => l.t === 'text' && /head|title/i.test(l.rid || '')); if (h) { setProp(h, 'text', t); bump(); say('Headline replaced'); } else { addCustom(E.T('c', t, d.W * 0.08, d.H * 0.1, d.W * 0.84, u * 7, { font: F.h, weight: F.hw, color: P.dark })); bump(); say('Headline added'); } }}
        smartFocus={smartFocus} removePlainBg={() => void removePlainBg()} goto={setTab} />;
      case 'bgs': { const setBg = (v: any) => { snap(); (pg.ov as any).__bg = v; bump(); say('Background changed'); };
        return <><h3>Gradients</h3><div className="dbgs">{BGS.map((g, i) => <button key={i} aria-label={`Gradient ${i + 1}`} style={{ background: `linear-gradient(${g.a}deg, ${g.g[0]}, ${g.g[1]})` }} onClick={() => setBg(g)} />)}</div>
          <h3>Solid colours</h3><div className="dbgs">{SOLIDS.map((c) => <button key={c} aria-label={`Colour ${c}`} style={{ background: c }} onClick={() => setBg(c)} />)}<label className="dbgpick" title="Pick any colour"><input type="color" onChange={(e) => setBg(e.target.value)} />+</label></div>
          <h3>From your colour style</h3><div className="dbgs">{[[P.bg1, P.bg2], [P.dark, P.bg1], [P.soft, '#ffffff'], [P.bg2, P.acc2]].map(([a, c2], i) => { const g = { g: [a, c2], a: 135 }; return <button key={i} aria-label={`Style gradient ${i + 1}`} style={{ background: `linear-gradient(135deg, ${a}, ${c2})` }} onClick={() => setBg(g)} />; })}</div>
          <button className="btn" style={{ marginTop: 10 }} onClick={() => { snap(); delete (pg.ov as any).__bg; bump(); }}>Back to the layout’s background</button></>; }
      case 'comments': return <Comments id={id} />;
      default: return null;
    }
  })();

  const right = (() => {
    const num = (k: string, lbl: string, v: number, step = 1) => <div className="field"><label htmlFor={`p_${k}`}>{lbl}</label><input id={`p_${k}`} type="number" step={step} value={Math.round(v * 10) / 10} onChange={(e) => { let x = Number(e.target.value); if (k === 'op') x = Math.min(1, Math.max(0, x)); setProp(selL, k, x); bump(); }} /></div>;
    const col = (k: string, lbl: string, v: any) => <div className="field"><label>{lbl}</label><div className="row" style={{ flexWrap: 'nowrap' }}><input type="color" aria-label={lbl} value={typeof v === 'string' && v.startsWith('#') ? v.slice(0, 7) : '#ffffff'} onChange={(e) => { setProp(selL, k, e.target.value); bump(); }} /><span className="small">{typeof v === 'string' ? v : 'gradient'}</span></div></div>;
    if (!selL) { const bg = b.bg; const c1 = typeof bg === 'string' ? bg : bg.g[0], c2 = typeof bg === 'string' ? bg : bg.g[1]; return <><b>Page {d.pg + 1} background</b><div className="dpr" style={{ marginTop: 8 }}>{[['Colour 1', c1, 0], ['Colour 2', c2, 1]].map(([l, v, i]: any) => <div key={l} className="field"><label>{l}</label><input type="color" aria-label={l} value={String(v).slice(0, 7)} onChange={(e) => { snap(); const a = i === 0 ? e.target.value : c1, z = i === 1 ? e.target.value : c2; pg.ov.__bg = a === z ? a : { g: [a, z], a: 135 }; bump(); }} /></div>)}</div><button className="btn" onClick={() => { snap(); delete pg.ov.__bg; bump(); }}>Reset background</button><p className="small muted" style={{ marginTop: 10 }}>Click any part of the design to edit it. Drag to move; drag the purple corner to resize. Arrow keys nudge, Delete removes, Ctrl+Z undoes.</p><Layers /></>; }
    const l = selL;
    return <>
      <div className="row" style={{ justifyContent: 'space-between' }}><b>{({ text: 'Text', rect: 'Shape', ell: 'Shape', img: 'Photo', path: 'Icon' } as Record<string, string>)[l.t]}</b><span className="row"><button className="btn" onClick={dupSel}>Duplicate</button><button className="btn" onClick={delSel}>Delete</button></span></div>
      {l.t === 'text' && <><div className="field" style={{ marginTop: 8 }}><label htmlFor="ptext">Text</label><textarea id="ptext" rows={3} value={l.text} onFocus={snap} onChange={(e) => { setProp(l, 'text', e.target.value, true); bump(); }} /></div>
        <div className="dpr"><div className="field"><label htmlFor="pf">Font</label><select id="pf" value={l.font} onChange={(e) => { setProp(l, 'font', e.target.value); bump(); }}>{FONTS.map((f: string) => <option key={f}>{f}</option>)}</select></div>{num('size', 'Size', l.size)}<div className="field"><label htmlFor="pw">Weight</label><select id="pw" value={l.weight} onChange={(e) => { setProp(l, 'weight', Number(e.target.value)); bump(); }}>{[400, 500, 600, 700, 800, 900].map((w) => <option key={w}>{w}</option>)}</select></div>{col('color', 'Colour', l.color)}{num('lh', 'Line height', l.lh || 1.15, 0.05)}{num('ls', 'Letter spacing', l.ls || 0, 0.02)}</div>
        <div className="row" style={{ gap: 6 }}>{['left', 'center', 'right'].map((a) => <button key={a} className={`chip ${l.align === a ? 'on' : ''}`} onClick={() => { setProp(l, 'align', a); bump(); }}>{a}</button>)}{[['up', 'AA'], ['it', 'Italic'], ['shadow', 'Shadow']].map(([k, t]) => <button key={k} className={`chip ${l[k] ? 'on' : ''}`} onClick={() => { setProp(l, k, l[k] ? 0 : 1); bump(); }}>{t}</button>)}<button className={`chip ${l.stroke ? 'on' : ''}`} onClick={() => { setProp(l, 'stroke', l.stroke ? null : '#000000'); setProp(l, 'sw', l.size * 0.06, true); bump(); }}>Outline</button></div></>}
      {(l.t === 'rect' || l.t === 'ell' || l.t === 'path') && <div className="dpr" style={{ marginTop: 8 }}>{col(l.t === 'path' && (!l.fill || l.fill === 'none') ? 'stroke' : 'fill', 'Colour', l.t === 'path' && (!l.fill || l.fill === 'none') ? l.stroke : l.fill)}{l.t === 'rect' && num('r', 'Corner radius', l.r || 0)}{num('blur', 'Blur', l.blur || 0)}</div>}
      {l.t === 'img' && <><label className="btn" style={{ marginTop: 8 }}>{l.src ? 'Replace photo' : 'Add photo'}<input type="file" hidden accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setProp(l, 'src', await dataUrlOf(f)); bump(); } }} /></label>
        <div className="row" style={{ gap: 6, marginTop: 8 }}>{['rect', 'circle'].map((s) => <button key={s} className={`chip ${(l.shape || 'rect') === s ? 'on' : ''}`} onClick={() => { setProp(l, 'shape', s); if (s === 'circle') { const m = Math.min(l.w, l.h); setProp(l, 'w', m, true); setProp(l, 'h', m, true); } bump(); }}>{s === 'rect' ? 'Rectangle' : 'Circle'}</button>)}</div>
        <div className="row" style={{ gap: 6, marginTop: 8 }}>{Object.keys(FLT).map((f) => <button key={f} className={`chip ${(l.flt || 'none') === f ? 'on' : ''}`} onClick={() => { setProp(l, 'flt', f); bump(); }}>{f}</button>)}</div>{l.src && <button className="btn" style={{ marginTop: 8 }} onClick={() => void removePlainBg()}>Remove plain background</button>}</>}
      <h3 className="small" style={{ margin: '12px 0 6px' }}>Position</h3><div className="dpr">{num('x', 'X', l.x)}{num('y', 'Y', l.y)}{num('w', 'Width', l.w)}{l.t !== 'text' && num('h', 'Height', l.h)}{num('rot', 'Rotate °', l.rot || 0)}{num('op', 'Opacity', l.op ?? 1, 0.05)}</div>
      <div className="field"><label htmlFor="pan">Animation</label><select id="pan" value={l.anim || 'none'} onChange={(e) => { setProp(l, 'anim', e.target.value); bump(); }}>{[['none', 'None'], ['fade', 'Fade in'], ['up', 'Slide up'], ['left', 'Slide in'], ['zoom', 'Zoom in'], ['pop', 'Pop']].map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
      {[['lock', 'Lock position'], ['cedit', 'Client can edit this'], ['hide', 'Hide']].map(([k, t]) => <div key={k} className="row" style={{ justifyContent: 'space-between', padding: '4px 0' }}><span className="small">{t}</span><button className={`sw ${l[k] ? 'on' : ''}`} role="switch" aria-checked={!!l[k]} aria-label={t} onClick={() => { setProp(l, k, !l[k]); bump(); }} /></div>)}
      <Layers />
    </>;
  })();

  function Layers() {
    const mvz = (lid: string, dir: number) => { snap(); const i = +lid.slice(1), j = i + dir; if (j < 0 || j >= pg.custom.length) return; [pg.custom[i], pg.custom[j]] = [pg.custom[j], pg.custom[i]]; setSel('c' + j); bump(); };
    return <><h3 className="small" style={{ margin: '14px 0 6px' }}>Layers</h3>{[...b.L].reverse().map((x: Layer) => <div key={x.lid} className={`dlyr ${sel === x.lid ? 'on' : ''}`} onClick={() => setSel(x.lid)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSel(x.lid)}><span className="nm">{x.t === 'text' ? 'T · ' + String(x.text).slice(0, 22) : x.t === 'img' ? 'Photo' : x.t === 'path' ? 'Icon' : 'Shape'}{x.rid && !['c', 'custom'].includes(x.rid) && x.t !== 'text' ? ` · ${x.rid}` : ''}</span>{x.lock && '🔒'}{x.cedit && <span className="badge">client</span>}<button aria-label="Show or hide" onClick={(e) => { e.stopPropagation(); setProp(x, 'hide', !x.hide); bump(); }}>{x.hide ? '◌' : '●'}</button>{x.custom && <><button aria-label="Forward" onClick={(e) => { e.stopPropagation(); mvz(x.lid, 1); }}>▲</button><button aria-label="Back" onClick={(e) => { e.stopPropagation(); mvz(x.lid, -1); }}>▼</button></>}</div>)}</>;
  }

  return (
    <div className="ded">
      <div className="dtop">
        <div className="row" style={{ flexWrap: 'nowrap', minWidth: 0 }}><button className="btn" onClick={onClose}>← Designs</button><input className="dname" aria-label="Design name" value={d.name} onChange={(e) => { d.name = e.target.value; setSaved('unsaved'); bump(); }} /><span className="small muted" style={{ whiteSpace: 'nowrap' }}>{SZ[d.sz]?.n || 'Custom'} · {d.W}×{d.H}</span><span className={`badge ${saved === 'saved' ? 'b-ok' : 'b-warn'}`}>{saved === 'saved' ? 'Saved' : saved === 'saving' ? 'Saving…' : 'Unsaved'}</span></div>
        <div className="row"><button className="btn" onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button><button className="btn" onClick={redo} title="Redo (Ctrl+Y)" aria-label="Redo">↷</button><button className={`btn ${client ? 'p' : ''}`} onClick={() => { setClient(!client); setSel(null); }}>Client view</button><button className="btn" onClick={() => setModal('resize')}>Resize for all</button><button className="btn" onClick={() => setModal('bulk')}>Bulk create</button><button className="btn" onClick={() => setModal('play')}>▶ Play</button><button className="btn" onClick={() => setModal('export')}>Export</button><button className="btn p" onClick={() => setModal('use')}>Use / publish</button></div>
      </div>
      {err && <div className="err" style={{ margin: 10 }}>{err}</div>}
      <div className="dwrap">
        <div className="drail">{RAIL.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="dleft"><div className="dhelp small muted"><span>{RAIL.find(([k]) => k === tab)?.[1]} — what, why, how</span><InfoTip k={`dz:${tab}`} label={RAIL.find(([k]) => k === tab)?.[1]} /></div>{left}</div>
        <div className="dstage">
          <div className="dqbar" role="toolbar" aria-label="Quick tools">
            {selL ? <>
              {selL.t === 'text' && <>
                <select aria-label="Font" value={selL.font || F.h} onChange={(e) => { setProp(selL, 'font', e.target.value); bump(); }}>{FONTS.map((f: string) => <option key={f} style={{ fontFamily: f }}>{f}</option>)}</select>
                <button aria-label="Smaller text" onClick={() => { setProp(selL, 'size', selL.size * 0.9); bump(); }}>A−</button><button aria-label="Bigger text" onClick={() => { setProp(selL, 'size', selL.size * 1.1); bump(); }}>A+</button>
                <button className={(selL.weight || 400) >= 700 ? 'on' : ''} aria-label="Bold" onClick={() => { setProp(selL, 'weight', (selL.weight || 400) >= 700 ? 400 : 800); bump(); }}><b>B</b></button>
                <button className={selL.it ? 'on' : ''} aria-label="Italic" onClick={() => { setProp(selL, 'it', selL.it ? 0 : 1); bump(); }}><i>I</i></button>
                <label className="dqcol" title="Text colour"><input type="color" value={String(selL.color || '#000000').slice(0, 7)} onChange={(e) => { setProp(selL, 'color', e.target.value); bump(); }} /><span style={{ background: selL.color }} /></label>
                {['left', 'center', 'right'].map((a) => <button key={a} className={selL.align === a ? 'on' : ''} aria-label={`Align ${a}`} onClick={() => { setProp(selL, 'align', a); bump(); }}><svg viewBox="0 0 24 24"><path d={a === 'left' ? 'M4 6h16M4 10h10M4 14h16M4 18h10' : a === 'center' ? 'M4 6h16M7 10h10M4 14h16M7 18h10' : 'M4 6h16M10 10h10M4 14h16M10 18h10'} /></svg></button>)}
                <span className="dqsep" />
                <button className={selL.shadow && !selL.glow ? 'on' : ''} onClick={() => { setProp(selL, 'glow', undefined); setProp(selL, 'shadow', selL.shadow ? 0 : 1, true); bump(); }}>Shadow</button>
                <button className={selL.glow ? 'on' : ''} onClick={() => { setProp(selL, 'glow', selL.glow ? undefined : P.acc2); bump(); }}>Glow</button>
                <button className={selL.stroke ? 'on' : ''} onClick={() => { setProp(selL, 'stroke', selL.stroke ? undefined : (P.light ? '#ffffff' : P.dark)); setProp(selL, 'sw', selL.size * 0.06, true); bump(); }}>Outline</button>
              </>}
              {(selL.t === 'rect' || selL.t === 'ell') && <label className="dqcol" title="Fill colour"><input type="color" value={typeof selL.fill === 'string' && selL.fill.startsWith('#') ? selL.fill.slice(0, 7) : '#ffffff'} onChange={(e) => { setProp(selL, 'fill', e.target.value); bump(); }} /><span style={{ background: typeof selL.fill === 'string' ? selL.fill : '#ccc' }} /></label>}
              <span className="dqsep" />
              {([['l', 'M4 4v16M8 8h10v3H8zM8 13h6v3H8z'], ['c', 'M12 4v16M6 8h12v3H6zM8 13h8v3H8z'], ['r', 'M20 4v16M6 8h10v3H6zM10 13h6v3h-6z'], ['t', 'M4 4h16M8 8h3v10H8zM13 8h3v6h-3z'], ['m', 'M4 12h16M8 6h3v12H8zM13 8h3v8h-3z'], ['b', 'M4 20h16M8 6h3v10H8zM13 10h3v6h-3z']] as const).map(([k, path]) => <button key={k} title={`Align to page: ${({ l: 'left', c: 'centre', r: 'right', t: 'top', m: 'middle', b: 'bottom' })[k]}`} aria-label={`Align ${k}`} onClick={() => { const m = u * 6, h = selL.t === 'text' ? E.th(selL) : selL.h; if ('lcr'.includes(k)) setProp(selL, 'x', k === 'l' ? m : k === 'c' ? (d.W - selL.w) / 2 : d.W - selL.w - m); else setProp(selL, 'y', k === 't' ? m : k === 'm' ? (d.H - h) / 2 : d.H - h - m); bump(); }}><svg viewBox="0 0 24 24"><path d={path} /></svg></button>)}
              <span className="dqsep" />
              {selL.custom && <><button title="Bring forward" aria-label="Bring forward" onClick={() => { const i = +selL.lid.slice(1); if (i < pg.custom.length - 1) { snap(); [pg.custom[i], pg.custom[i + 1]] = [pg.custom[i + 1], pg.custom[i]]; setSel('c' + (i + 1)); bump(); } }}>⬆</button><button title="Send backward" aria-label="Send backward" onClick={() => { const i = +selL.lid.slice(1); if (i > 0) { snap(); [pg.custom[i], pg.custom[i - 1]] = [pg.custom[i - 1], pg.custom[i]]; setSel('c' + (i - 1)); bump(); } }}>⬇</button></>}
              <button className={selL.lock ? 'on' : ''} title="Lock position" aria-label="Lock" onClick={() => { setProp(selL, 'lock', selL.lock ? 0 : 1); bump(); }}>{selL.lock ? '🔒' : '🔓'}</button>
              <button title="Duplicate (Ctrl+D)" aria-label="Duplicate" onClick={dupSel}>⧉</button><button title="Delete" aria-label="Delete" onClick={delSel}>🗑</button>
            </> : <span className="small muted">Click anything on the design to edit it · Drag to move · Corner to resize · Ctrl+Z undo · Ctrl+D duplicate · arrows nudge</span>}
            <span className="dqzoom"><button aria-label="Zoom out" onClick={() => setZoom(Math.max(0.25, +(zoom - 0.25).toFixed(2)))}>−</button><button onClick={() => setZoom(1)} title="Fit to screen">{Math.round(zoom * 100)}%</button><button aria-label="Zoom in" onClick={() => setZoom(Math.min(3, +(zoom + 0.25).toFixed(2)))}>+</button></span>
          </div>
          <div className={`dcan ${zoom > 1 ? 'zoomed' : ''}`} ref={canvasRef} onPointerDown={onDown}>{client && <div className="dcmode">Client view — only unlocked parts can be edited</div>}<Html h={canvasHtml} /></div>
          <div className="dpages">{d.pages.map((p: any, i: number) => <button key={i} className={`dpg ${i === d.pg ? 'on' : ''}`} onClick={() => { d.pg = i; setSel(null); bump(); }} aria-label={`Page ${i + 1}`}><Html h={svg(build(d, p), d.W >= d.H ? 90 : (90 * d.W) / d.H)} /><span>{i + 1}</span></button>)}
            <button className="btn" onClick={() => { snap(); d.pages.push(JSON.parse(JSON.stringify(pg))); d.pg = d.pages.length - 1; bump(); say('Page added'); }}>+ Page</button>{d.pages.length > 1 && <button className="btn" onClick={() => { snap(); d.pages.splice(d.pg, 1); d.pg = Math.max(0, d.pg - 1); setSel(null); bump(); }}>Delete page</button>}<span className="small muted" style={{ marginLeft: 'auto' }}>Pages = carousel slides, deck slides or video scenes</span></div></div>
        <div className="dright">{right}</div>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
      {modal === 'resize' && <ResizeAll doc={d} onClose={() => setModal('')} onOpen={(sz) => { setModal(''); resizeDoc(sz); }} />}
      {modal === 'bulk' && <Bulk doc={d} onClose={() => setModal('')} onAdd={(rows) => { snap(); rows.forEach((r) => { const p = JSON.parse(JSON.stringify(pg)); Object.entries(r).forEach(([k, v]) => { if (v && CKEYS.includes(k)) p.C[k] = v; }); d.pages.push(p); }); setModal(''); bump(); say(`${rows.length} designs added as pages`); }} />}
      {modal === 'play' && <Play doc={d} onClose={() => setModal('')} />}
      {modal === 'export' && <Export doc={d} onClose={() => setModal('')} />}
      {modal === 'use' && <Use doc={d} id={id} onClose={() => setModal('')} say={say} />}
    </div>
  );
}

function Comments({ id }: { id?: string }) {
  const d = useApi<{ comments: { name: string; text: string; at: string }[]; status: string; versions: { i: number; at: string }[] }>(id ? `/designs/${id}` : null);
  const [t, setT] = useState('');
  if (!id) return <p className="small muted">Comments and approval are available once the design is saved (a moment after your first change).</p>;
  return <><h3>Comments</h3>{(d.data?.comments || []).map((c, i) => <div key={i} className="dcmt"><b>{c.name}</b> <span className="small muted">{when(c.at)}</span><br />{c.text}</div>)}<textarea rows={3} value={t} onChange={(e) => setT(e.target.value)} placeholder="Add a comment" aria-label="Comment" style={{ width: '100%' }} /><button className="btn p" disabled={!t.trim()} onClick={() => void api(`/designs/${id}/comments`, { json: { text: t } }).then(() => { setT(''); void d.reload(); })}>Comment</button>
    <h3>Status</h3><p><Badge s={d.data?.status === 'approved' || d.data?.status === 'published' ? 'active' : d.data?.status === 'in_review' ? 'approval' : 'draft'} /></p>
    <div className="row">{d.data?.status === 'draft' && <button className="btn" onClick={() => void api(`/designs/${id}/status`, { json: { to: 'in_review' } }).then(() => d.reload())}>Send for approval</button>}{d.data?.status === 'in_review' && <button className="btn p" onClick={() => void api(`/designs/${id}/status`, { json: { to: 'approved' } }).then(() => d.reload()).catch(() => undefined)}>Approve</button>}</div>
    <h3>Versions</h3>{(d.data?.versions || []).map((v) => <div key={v.i} className="small">{when(v.at)}</div>)}{!d.data?.versions?.length && <p className="small muted">Earlier versions appear here as you edit.</p>}</>;
}

function ResizeAll({ doc, onClose, onOpen }: { doc: Doc; onClose: () => void; onOpen: (sz: string) => void }) {
  const [picks, setPicks] = useState<string[]>(['ig-sq', 'ig-st', 'fb-post', 'li-post', 'yt-th', 'x-post', 'd-mr', 'd-lb', 'wa-st', 'pin']);
  const [made, setMade] = useState<string[]>([]);
  const png = async (k: string) => { const s = SZ[k]; const tmp = { ...JSON.parse(JSON.stringify(doc)), W: s.w, H: s.h }; const c = await E.toCanvas(build(tmp, tmp.pages[tmp.pg], s.w, s.h), 4000); E.dl(c.toDataURL('image/png'), `${E.slug(doc.name)}-${s.w}x${s.h}.png`); };
  const all = SIZES.flatMap(([g, ss]: [string, any[]]) => ss.map((s) => [g, s]));
  return <Modal title="Resize for all platforms" wide onClose={onClose}>
    <div className="row" style={{ marginBottom: 8 }}><button className="btn" onClick={() => setPicks(all.filter(([g]: any) => !/Website|Print|Logos|Video/.test(g)).map(([, s]: any) => s[0]))}>All social</button><button className="btn" onClick={() => setPicks(all.filter(([g]: any) => /Website/.test(g)).map(([, s]: any) => s[0]))}>All ads</button><button className="btn" onClick={() => setPicks([])}>Clear</button><span className="small muted">{picks.length} selected</span></div>
    <div style={{ maxHeight: 200, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 12, padding: 8 }}>{SIZES.map(([g, ss]: [string, any[]]) => <div key={g}><b className="small">{g}</b><div className="row" style={{ gap: 4, margin: '4px 0 8px' }}>{ss.map((s) => <button key={s[0]} className={`chip ${picks.includes(s[0]) ? 'on' : ''}`} onClick={() => setPicks(picks.includes(s[0]) ? picks.filter((x) => x !== s[0]) : [...picks, s[0]])}>{s[1]} <small className="muted">{s[2]}×{s[3]}</small></button>)}</div></div>)}</div>
    <button className="btn p" style={{ margin: '10px 0' }} onClick={() => setMade(picks)}>Create {picks.length} designs</button>
    <div className="dres">{made.map((k) => { const s = SZ[k]; const tmp = { ...JSON.parse(JSON.stringify(doc)), W: s.w, H: s.h }; return <div key={k} className="dtile"><Html className="dtt" h={svg(build(tmp, tmp.pages[tmp.pg], s.w, s.h), s.w >= s.h ? 170 : Math.max(40, (150 * s.w) / s.h))} /><b className="small">{s.short}</b><span className="small muted">{s.g} · {s.w}×{s.h}</span><div className="row"><button className="btn" onClick={() => onOpen(k)}>Open</button><button className="btn" onClick={() => void png(k)}>PNG</button></div></div>; })}</div>
    {!!made.length && <button className="btn p" onClick={() => void (async () => { for (const k of made) { await png(k); await new Promise((r) => setTimeout(r, 250)); } })()}>Download all PNG</button>}
  </Modal>;
}

function Bulk({ doc, onClose, onAdd }: { doc: Doc; onClose: () => void; onAdd: (rows: Record<string, string>[]) => void }) {
  const [csv, setCsv] = useState('headline,sub,cta\nEarn ₹50 in Delhi this week,Surveys matched to Delhi members,Join free\nEarn ₹50 in Mumbai this week,Surveys matched to Mumbai members,Join free\nEarn ₹50 in Pune this week,Surveys matched to Pune members,Join free');
  const rows = useMemo(() => { const lines = csv.trim().split(/\r?\n/).map((r) => { const out: string[] = []; let c = '', q = false; for (const ch of r) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(c); c = ''; } else c += ch; } out.push(c); return out.map((x) => x.trim()); }); const hd = (lines.shift() || []).map((h) => h.toLowerCase()); return lines.filter((r) => r.some(Boolean)).slice(0, 100).map((r) => Object.fromEntries(hd.map((h, i) => [h, r[i] || '']))); }, [csv]);
  const pg = doc.pages[doc.pg];
  return <Modal title="Bulk create from a spreadsheet" wide onClose={onClose}>
    <p className="small muted">One row = one design. Column names match the design text: headline, sub, cta, badge, brand, offer, stat, price, date.</p>
    <textarea rows={6} style={{ width: '100%', fontFamily: 'ui-monospace,monospace', fontSize: 12.5 }} value={csv} onChange={(e) => setCsv(e.target.value)} aria-label="CSV" />
    <label className="btn" style={{ margin: '8px 0' }}>Upload CSV<input type="file" hidden accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} /></label>
    <div className="dres">{rows.map((r, i) => { const p = { ...JSON.parse(JSON.stringify(pg)), C: { ...pg.C, ...Object.fromEntries(Object.entries(r).filter(([k, v]) => v && CKEYS.includes(k))) } }; return <div key={i} className="dtile"><Html className="dtt" h={svg(build(doc, p), doc.W >= doc.H ? 170 : (150 * doc.W) / doc.H)} /><b className="small">{r.headline || `Row ${i + 1}`}</b></div>; })}</div>
    <button className="btn p" style={{ marginTop: 10 }} disabled={!rows.length} onClick={() => onAdd(rows)}>Add {rows.length} as pages</button>
  </Modal>;
}

function Play({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const raf = useRef(0);
  const [scene, setScene] = useState(1);
  const sc = Math.min(1, 700 / Math.max(doc.W, doc.H));
  const run = async (cv: HTMLCanvasElement, s: number, done: () => void) => { const bs = doc.pages.map((p: any) => build(doc, p)); await document.fonts?.ready; await Promise.all(bs.flatMap((bb: any) => bb.L.filter((l: Layer) => l.t === 'img' && l.src).map((l: Layer) => E.loadImg(l.src)))); const ctx = cv.getContext('2d')!; const t0 = performance.now(), D = doc.dur; const anim = bs.some((bb: any) => bb.L.some((l: Layer) => l.anim && l.anim !== 'none')); const step = (now: number) => { const t = Math.max(0, (now - t0) / 1000), i = Math.floor(t / D); /* rAF time can be a hair before t0 */ if (i >= bs.length) { done(); return; } setScene(i + 1); ctx.clearRect(0, 0, cv.width, cv.height); E.drawDoc(ctx, bs[i], s, anim ? t - i * D : null, D); raf.current = requestAnimationFrame(step); }; raf.current = requestAnimationFrame(step); };
  useEffect(() => { if (ref.current) void run(ref.current, sc, () => undefined); return () => cancelAnimationFrame(raf.current); }, []);
  const [vbusy, setVbusy] = useState('');
  const record = (mp4 = false) => { const cv = document.createElement('canvas'); const s = Math.min(1, 1280 / Math.max(doc.W, doc.H)); cv.width = Math.round((doc.W * s) / 2) * 2; cv.height = Math.round((doc.H * s) / 2) * 2; let rec: MediaRecorder; try { rec = new MediaRecorder(cv.captureStream(30), { mimeType: 'video/webm' }); } catch { alert('This browser cannot record video. MP4 export runs on the server.'); return; } const ch: Blob[] = []; rec.ondataavailable = (e) => e.data.size && ch.push(e.data); rec.onstop = async () => { const webm = new Blob(ch, { type: 'video/webm' }); if (!mp4) { E.dl(URL.createObjectURL(webm), `${E.slug(doc.name)}.webm`); setVbusy(''); return; } setVbusy('Converting to MP4…'); try { E.dl(URL.createObjectURL(await postBlob('/designs/mp4', webm, 'video/webm')), `${E.slug(doc.name)}.mp4`); setVbusy(''); } catch (e) { setVbusy(errText(e)); } }; setVbusy('Recording…'); rec.start(); void run(cv, s, () => rec.stop()); };
  return <Modal title={`Preview · page ${scene} of ${doc.pages.length}`} onClose={onClose}><div style={{ display: 'grid', placeItems: 'center' }}><canvas ref={ref} width={Math.round(doc.W * sc)} height={Math.round(doc.H * sc)} style={{ maxWidth: '100%', borderRadius: 10, boxShadow: '0 12px 30px #0003' }} /></div><div className="row" style={{ marginTop: 12 }}><button className="btn" onClick={() => { cancelAnimationFrame(raf.current); if (ref.current) void run(ref.current, sc, () => undefined); }}>Replay</button><button className="btn p" disabled={!!vbusy && vbusy.endsWith('…')} onClick={() => record(true)}>Download MP4</button><button className="btn" disabled={!!vbusy && vbusy.endsWith('…')} onClick={() => record(false)}>WebM</button>{vbusy && <span className="small muted">{vbusy}</span>}</div></Modal>;
}

function Export({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const [fmtSel, setFmt] = useState('png');
  const [all, setAll] = useState(doc.pages.length > 1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    const pages = all ? doc.pages.map((_: any, i: number) => i) : [doc.pg];
    if (fmtSel === 'pdf') {
      setBusy(true); setErr('');
      try { const imgs: string[] = []; for (const i of doc.pages.map((_: any, k: number) => k)) { const c = await E.toCanvas(build(doc, doc.pages[i]), 2480); imgs.push(c.toDataURL('image/jpeg', 0.9)); } const blob = await postBlob('/designs/pdf', JSON.stringify({ name: doc.name, W: doc.W, H: doc.H, pages: imgs })); E.dl(URL.createObjectURL(blob), `${E.slug(doc.name)}.pdf`); onClose(); }
      catch (e) { setErr(errText(e)); } finally { setBusy(false); }
      return;
    }
    for (const i of pages) { const bb = build(doc, doc.pages[i]); const nm = E.slug(doc.name) + (pages.length > 1 ? '-' + (i + 1) : ''); if (fmtSel === 'svg') E.dl(URL.createObjectURL(new Blob([svg(bb, bb.W)], { type: 'image/svg+xml' })), nm + '.svg'); else { const c = await E.toCanvas(bb, 4000); E.dl(c.toDataURL(fmtSel === 'jpg' ? 'image/jpeg' : 'image/png', 0.92), `${nm}.${fmtSel}`); } await new Promise((r) => setTimeout(r, 200)); }
    onClose();
  };
  return <Modal title="Export" onClose={onClose}><div className="row">{[['png', 'PNG'], ['jpg', 'JPG'], ['svg', 'SVG'], ['pdf', 'PDF (print)']].map(([k, l]) => <button key={k} className={`chip ${fmtSel === k ? 'on' : ''}`} onClick={() => setFmt(k)}>{l}</button>)}</div><label className="row small" style={{ marginTop: 10 }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> All {doc.pages.length} pages</label><p className="small muted">PDF puts every page in one file at the design's size (A4 designs print as A4). Video: use ▶ Play → MP4.</p><Err e={err} /><button className="btn p" disabled={busy} onClick={() => void go()}>{busy ? 'Making PDF…' : 'Download'}</button></Modal>;
}

function Use({ doc, id, onClose, say }: { doc: Doc; id?: string; onClose: () => void; say: (m: string) => void }) {
  const advs = useApi<{ _id: string; name: string }[]>('/ads/advertisers');
  const [adv, setAdv] = useState('');
  const [err, setErr] = useState('');
  const asCreative = async () => { setErr(''); try { const bb = build(doc, doc.pages[doc.pg]); const c = await E.toCanvas(bb, 1600); const C = doc.pages[doc.pg].C; await api('/ads/creatives', { json: { advertiserId: adv, name: doc.name, type: 'image', dataUrl: c.toDataURL('image/png'), width: c.width, height: c.height, headline: C.headline?.slice(0, 90), cta: C.cta?.slice(0, 30), source: 'design_editor' } }); say('Added to Ad creatives for review'); onClose(); } catch (e) { setErr(errText(e)); } };
  const [org, setOrg] = useState('');
  const [sending, setSending] = useState(false);
  const toStudio = async () => { setErr(''); setSending(true); try { const bb = build(doc, doc.pages[doc.pg]); const c = await E.toCanvas(bb, 2160); const blob: Blob = await new Promise((r) => c.toBlob((b: Blob | null) => r(b!), 'image/png')); const m = await uploadMedia(new File([blob], `${E.slug(doc.name)}.png`, { type: 'image/png' }), org, 'Designs'); window.location.assign(`/studio?org=${encodeURIComponent(org)}&media=${encodeURIComponent(m._id)}&caption=${encodeURIComponent(doc.pages[doc.pg].C?.headline || '')}`); } catch (e) { setErr(errText(e)); setSending(false); } };
  const clientTpl = async () => { if (!id) return setErr('Save the design first'); try { await api(`/designs/${id}`, { method: 'PUT', json: { clientTemplate: true } }); say('Saved as a client template — clients can edit only the unlocked parts'); onClose(); } catch (e) { setErr(errText(e)); } };
  return <Modal title="Use this design" onClose={onClose}><Err e={err} />
    <div className="card" style={{ marginBottom: 10 }}><b>Use as an ad creative</b><p className="small muted">Goes to Ad creatives for review, ready for any campaign.</p><div className="row"><select className="btn" aria-label="Advertiser" value={adv} onChange={(e) => setAdv(e.target.value)}><option value="">Advertiser…</option>{(advs.data || []).map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</select><button className="btn p" disabled={!adv} onClick={() => void asCreative()}>Add as creative</button></div></div>
    <div className="card" style={{ marginBottom: 10 }}><b>Publish to social & websites</b><p className="small muted">Saves this page to the Media Library and opens Content Studio with it attached, ready to schedule to every channel.</p><div className="row"><OrgSelect value={org} onChange={setOrg} /><button className="btn p" disabled={!org || sending} onClick={() => void toStudio()}>{sending ? 'Sending…' : 'Send to Content Studio'}</button></div></div>
    <div className="card"><b>Save as client template</b><p className="small muted">Mark parts as “Client can edit” first (right panel).</p><button className="btn" onClick={() => void clientTpl()}>Save as client template</button></div>
  </Modal>;
}


// Centre of edge energy in a 64px thumbnail → focus point 0..1 (no model needed).
async function focusOf(src: string): Promise<[number, number] | null> {
  const im: HTMLImageElement | null = await E.loadImg(src); if (!im) return null;
  const n = 64, c = document.createElement('canvas'); c.width = n; c.height = n; const x = c.getContext('2d')!; x.drawImage(im, 0, 0, n, n);
  const p = x.getImageData(0, 0, n, n).data, g = (i: number) => p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
  let sx = 0, sy = 0, st = 0;
  for (let yy = 1; yy < n - 1; yy++) for (let xx = 1; xx < n - 1; xx++) { const i = (yy * n + xx) * 4; const e = Math.abs(g(i + 4) - g(i - 4)) + Math.abs(g(i + n * 4) - g(i - n * 4)); const w = e * e; sx += w * xx; sy += w * yy; st += w; }
  return st ? [sx / st / n, sy / st / n] : [0.5, 0.5];
}

type AiStatus = { rembg: boolean; llm: boolean; translate: boolean; model: string; langs: Record<string, string> };
function AiPanel(p: { on: boolean; enable: () => void; selL?: Layer; brand?: string; say: (m: string) => void; texts: () => Layer[]; setText: (l: Layer, v: string) => void; setSrc: (v: string) => void; snap: () => void; bump: () => void; addHeadline: (t: string) => void; smartFocus: (all: boolean) => Promise<void>; removePlainBg: () => void; goto: (t: string) => void }) {
  const st = useApi<AiStatus>(p.on ? '/ai/status' : null);
  const [busy, setBusy] = useState(''); const [topic, setTopic] = useState(''); const [tone, setTone] = useState('friendly'); const [lang, setLang] = useState('en'); const [to, setTo] = useState('hi'); const [ideas, setIdeas] = useState<string[]>([]);
  const run = async (k: string, fn: () => Promise<void>) => { setBusy(k); try { await fn(); } catch (e) { p.say(errText(e)); } finally { setBusy(''); } };
  const dot = (ok?: boolean) => <span className={`badge ${ok ? 'b-ok' : 'b-warn'}`}>{ok ? 'ready' : 'not running'}</span>;
  const s = st.data, langs = Object.entries(s?.langs || { en: 'English', hi: 'Hindi' });
  return <>
    <h3>AI tools <span className="badge">self-hosted</span></h3>
    {!p.on ? <><div className="sug">AI-free mode. AI tools run on open-source models on your own server (no paid AI). A super-workspace admin can switch them on.</div><button className="btn" onClick={p.enable}>Switch AI tools on (admin)</button></> : <>
      <div className="sug">Runs on your own server. {s && (!s.rembg || !s.llm || !s.translate) ? 'Some models are not running — see Connect apps → AI tools.' : ''}</div>
      {st.loading ? <p className="small muted">Checking models…</p> : <div className="small" style={{ display: 'grid', gap: 4, margin: '6px 0 10px' }}><span className="row" style={{ justifyContent: 'space-between' }}>Background removal {dot(s?.rembg)}</span><span className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }} title={s?.model}>Headline ideas {dot(s?.llm)}</span><span className="row" style={{ justifyContent: 'space-between' }}>Translation {dot(s?.translate)}</span></div>}

      <button className="daddt" disabled={!!busy} onClick={() => run('bg', async () => { const l = p.selL; if (!l || l.t !== 'img' || !l.src) throw new Error('Select a photo first'); let src = l.src; if (!src.startsWith('data:')) { const im: HTMLImageElement | null = await E.loadImg(src); if (!im) throw new Error('Could not read that photo'); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d')!.drawImage(im, 0, 0); src = c.toDataURL('image/png'); } const r = await api<{ dataUrl: string }>('/ai/remove-bg', { method: 'POST', json: { dataUrl: src } }); p.setSrc(r.dataUrl); p.say('Background removed'); })}><b className="small">{busy === 'bg' ? 'Removing…' : 'Remove any background'}</b><br /><span className="small muted">Selected photo — people, products, busy scenes</span></button>

      <h3 className="small" style={{ margin: '12px 0 6px' }}>Headline ideas</h3>
      <div className="field"><label htmlFor="ai_topic">What is the design about?</label><input id="ai_topic" value={topic} maxLength={300} placeholder="e.g. Earn rewards for sharing your opinion" onChange={(e) => setTopic(e.target.value)} /></div>
      <div className="dpr"><div className="field"><label htmlFor="ai_tone">Tone</label><select id="ai_tone" value={tone} onChange={(e) => setTone(e.target.value)}>{['friendly', 'bold', 'professional', 'playful', 'urgent'].map((t) => <option key={t}>{t}</option>)}</select></div><div className="field"><label htmlFor="ai_lang">Language</label><select id="ai_lang" value={lang} onChange={(e) => setLang(e.target.value)}>{langs.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div></div>
      <button className="btn" disabled={!!busy || topic.trim().length < 3} onClick={() => run('hl', async () => { const r = await api<{ headlines: string[] }>('/ai/headlines', { method: 'POST', json: { topic, tone, lang, brand: p.brand } }); setIdeas(r.headlines); if (!r.headlines.length) p.say('No usable ideas — try a clearer topic'); })}>{busy === 'hl' ? 'Thinking…' : 'Get ideas'}</button>
      {ideas.length > 0 && <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>{ideas.map((t) => <button key={t} className="daddt" onClick={() => p.addHeadline(t)}><span className="small">{t}</span></button>)}<span className="small muted">Click one to use it. Check facts and claims before publishing.</span></div>}

      <h3 className="small" style={{ margin: '12px 0 6px' }}>Translate design</h3>
      <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}><select aria-label="Translate to" style={{ flex: 1, minWidth: 0 }} value={to} onChange={(e) => setTo(e.target.value)}>{langs.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="btn" disabled={!!busy} onClick={() => run('tr', async () => { const ls = p.texts(); if (!ls.length) throw new Error('No text on this page'); const r = await api<{ texts: string[] }>('/ai/translate', { method: 'POST', json: { texts: ls.map((l) => String(l.text)), target: to } }); p.snap(); ls.forEach((l, i) => p.setText(l, r.texts[i])); p.bump(); p.say(`Translated ${ls.length} text blocks — Ctrl+Z to undo`); })}>{busy === 'tr' ? 'Translating…' : 'Translate this page'}</button></div>
      <p className="small muted">Tip: duplicate the page first to keep both languages.</p>
    </>}

    <h3>Always available <span className="badge b-ok">AI-free</span></h3>
    <button className="daddt" onClick={() => void p.smartFocus(true)}><b className="small">Smart crop for every size</b><br /><span className="small muted">Keeps the main subject of each photo in frame</span></button>
    <button className="daddt" onClick={p.removePlainBg}><b className="small">Remove plain background</b><br /><span className="small muted">From the selected photo</span></button>
    <button className="daddt" onClick={() => p.goto('sizes')}><b className="small">Smart resize</b></button>
    <button className="daddt" onClick={() => p.goto('text')}><b className="small">Headline formulas</b></button>
  </>;
}
