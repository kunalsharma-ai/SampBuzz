// Ads Manager (agency side): overview, campaigns, placement designer, creatives, advertisers & billing,
// reports, audiences, partners and self-serve control. All data comes from /api/v1/ads/*.
import { useEffect, useMemo, useState } from 'react';
import { api, download, uploadMedia } from '../api';
import { useApi } from '../hooks';
import { Badge, Empty, Err, InfoTip, OrgSelect, Page, errText, fmt, when } from '../ui';
import { AudienceBuilder, Chips, Kpis, SKIP_LABEL, Switch, ZONE_LABEL, inr, micros, type AdCampaign, type AdSite, type Advertiser, type Creative, type Meta, type Placement, type ReportSet, type Row, type Zone } from '../ads/shared';

const Toast = ({ msg }: { msg: string }) => (msg ? <div className="toast" role="status">{msg}</div> : null);
function useToast() { const [m, setM] = useState(''); const show = (x: string) => { setM(x); window.setTimeout(() => setM(''), 2600); }; return [m, show] as const; }
const tone = (s: string) => ({ live: 'active', pending_review: 'approval', pending: 'approval', approved: 'active', rejected: 'failed', ended: 'completed', auto_paused: 'failed' } as Record<string, string>)[s] || s;

// ── Overview ──────────────────────────────────────────────────────────────────
export function AdsOverview() {
  const rep = useApi<ReportSet>('/ads/reports');
  const camps = useApi<AdCampaign[]>('/ads/campaigns');
  const crs = useApi<Creative[]>('/ads/creatives?status=pending');
  const advs = useApi<Advertiser[]>('/ads/advertisers');
  const queue = useApi<{ campaigns: AdCampaign[]; creatives: Creative[] }>('/ads/selfserve/queue');
  const t = rep.data?.totals || {};
  const actions: [string, string, string][] = [
    ...(crs.data || []).map((c) => ['Creative waiting for review', c.name, '/ads/creatives'] as [string, string, string]),
    ...(queue.data?.campaigns || []).map((c) => ['Self-serve ad to approve', c.name, '/ads/selfserve'] as [string, string, string]),
    ...(camps.data || []).filter((c) => c.pauseReason === 'wallet_empty').map((c) => ['Paused: wallet empty', c.name, '/ads/advertisers'] as [string, string, string]),
    ...(advs.data || []).filter((a) => !a.house && a.status === 'active' && micros(a.walletMicros) < 1000).map((a) => ['Low wallet balance', `${a.name} · ${inr(micros(a.walletMicros))}`, '/ads/advertisers'] as [string, string, string]),
  ];
  return (
    <Page title="Ads Manager" sub="Sell and serve ads on your websites and tools — client campaigns, house ads, placements, approvals, billing and reports." actions={<><a className="btn" href="/ads/placements">Placement designer</a><a className="btn p" href="/ads/campaigns">+ New ad campaign</a></>}>
      <Err e={rep.error} />
      <Kpis items={[['Ad revenue (30 days)', inr(micros(t.spendMicros))], ['Impressions', fmt(t.impressions || 0)], ['Clicks', fmt(t.clicks || 0)], ['CTR', t.impressions ? ((100 * (t.clicks || 0)) / t.impressions).toFixed(2) + '%' : '—'], ['Live campaigns', (camps.data || []).filter((c) => c.status === 'live').length], ['Video completion', t.completionRate != null ? Math.round(100 * t.completionRate) + '%' : '—']]} />
      <div className="grid g2">
        <div className="card"><h2>Needs your action</h2>{actions.length ? <table style={{ marginTop: 8 }}><tbody>{actions.slice(0, 12).map(([a, b, href], i) => <tr key={i}><td><b>{a}</b><div className="small muted">{b}</div></td><td className="n"><a className="btn" href={href}>Open</a></td></tr>)}</tbody></table> : <Empty>Nothing waiting. 🎉</Empty>}</div>
        <div className="card scroll"><h2>By position</h2>{rep.data?.byZone.length ? <table style={{ marginTop: 8 }}><thead><tr><th>Position</th><th className="n">Impr.</th><th className="n">Clicks</th><th className="n">Revenue</th></tr></thead><tbody>{rep.data.byZone.map((r) => <tr key={r.key}><td>{ZONE_LABEL[r.key]?.[0] || r.key}</td><td className="n">{fmt(r.impressions || 0)}</td><td className="n">{fmt(r.clicks || 0)}</td><td className="n">{inr(micros(r.spendMicros))}</td></tr>)}</tbody></table> : <Empty>No deliveries yet. Enable ads on a website and add a placement.</Empty>}</div>
      </div>
    </Page>
  );
}

// ── Advertisers & billing ────────────────────────────────────────────────────
type Seller = { name?: string; gstin?: string; address?: string; email?: string; sac?: string; gstRate?: number; supply?: 'auto' | 'intra' | 'inter'; prefix?: string; notes?: string };
// Invoice & GST settings the admin controls. Issued invoices keep the settings they were made with.
function GstSettings() {
  const st = useApi<{ seller?: Seller }>('/ads/selfserve/settings');
  const [v, setV] = useState<Seller | null>(null);
  const [msg, setMsg] = useState('');
  const s = v || st.data?.seller || {};
  const set = (k: keyof Seller, val: string | number) => setV({ ...s, [k]: val });
  const save = async () => { setMsg(''); try { await api('/ads/selfserve/settings', { method: 'PUT', json: { seller: { ...s, gstRate: Number(s.gstRate ?? 18), gstin: (s.gstin || '').toUpperCase() } } }); setV(null); await st.reload(); setMsg('Saved. New invoices use these settings; to change an issued one, void it and generate again.'); } catch (e) { setMsg(errText(e)); } };
  const rate = Number(s.gstRate ?? 18);
  return <div className="card" style={{ marginBottom: 16 }}>
    <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Invoice & GST settings<InfoTip k="GST details" /></h2><span className="small muted">Confirm the SAC code and rate with your CA</span></div>
    <div className="grid" style={{ marginTop: 12, gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
      <div className="field"><label htmlFor="g-name">Company name (seller)</label><input id="g-name" value={s.name || ''} onChange={(e) => set('name', e.target.value)} placeholder="Fieldwork Solutions Pvt. Ltd." /></div>
      <div className="field"><label htmlFor="g-gstin">Your GSTIN</label><input id="g-gstin" value={s.gstin || ''} maxLength={15} onChange={(e) => set('gstin', e.target.value.toUpperCase())} placeholder="07AAAAA0000A1Z5" /></div>
      <div className="field"><label htmlFor="g-email">Billing email</label><input id="g-email" type="email" value={s.email || ''} onChange={(e) => set('email', e.target.value)} /></div>
      <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="g-addr">Address</label><input id="g-addr" value={s.address || ''} onChange={(e) => set('address', e.target.value)} /></div>
      <div className="field"><label htmlFor="g-sac">SAC code</label><input id="g-sac" inputMode="numeric" value={s.sac || ''} maxLength={8} onChange={(e) => set('sac', e.target.value.replace(/\D/g, ''))} placeholder="e.g. 9983xx" /></div>
      <div className="field"><label htmlFor="g-rate">GST rate (%)</label><input id="g-rate" type="number" min={0} max={28} step={0.5} value={rate} onChange={(e) => set('gstRate', Number(e.target.value))} /></div>
      <div className="field"><label htmlFor="g-sup">How to split GST</label><select id="g-sup" value={s.supply || 'auto'} onChange={(e) => set('supply', e.target.value)}><option value="auto">Automatic by state (same state → CGST + SGST, other state → IGST)</option><option value="intra">Always CGST + SGST</option><option value="inter">Always IGST</option></select></div>
      <div className="field"><label htmlFor="g-pre">Invoice number prefix</label><input id="g-pre" value={s.prefix || ''} maxLength={12} onChange={(e) => set('prefix', e.target.value.toUpperCase().replace(/[^A-Z0-9/-]/g, ''))} placeholder="INV" /><span className="small muted">Numbers look like {(s.prefix || 'INV')}-2027-0001</span></div>
      <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="g-notes">Note printed on every invoice</label><input id="g-notes" value={s.notes || ''} maxLength={500} onChange={(e) => set('notes', e.target.value)} placeholder="Bank details, payment terms…" /></div>
    </div>
    <div className="small muted">Example on ₹10,000: {rate === 0 ? 'no GST' : (s.supply === 'inter' ? `IGST ${rate}% = ₹${(100 * rate).toLocaleString('en-IN')}` : `CGST ${rate / 2}% + SGST ${rate / 2}% = ₹${(100 * rate).toLocaleString('en-IN')}`)} · total ₹{(10000 + 100 * rate).toLocaleString('en-IN')}</div>
    <div className="row" style={{ marginTop: 10 }}><button className="btn p" disabled={!v} onClick={() => void save()}>Save GST settings</button>{msg && <span className="small">{msg}</span>}</div>
  </div>;
}

export function Advertisers() {
  const advs = useApi<Advertiser[]>('/ads/advertisers');
  const invs = useApi<{ _id: string; number: string; advertiserId: string; period: string; totalMicros: number; gstMicros: number; status: string }[]>('/ads/invoices');
  const [f, setF] = useState<Record<string, string>>({});
  const [row, setRow] = useState<{ id: string; kind: 'funds' | 'invite' | 'wallet' | 'bill' } | null>(null);
  const [tx, setTx] = useState<{ kind: string; amountMicros: number; note?: string; reference?: string; createdAt: string }[]>([]);
  const [err, setErr] = useState('');
  const [toast, show] = useToast();
  const run = async (fn: () => Promise<unknown>, ok: string) => { setErr(''); try { await fn(); show(ok); void advs.reload(); void invs.reload(); } catch (e) { setErr(errText(e)); } };
  const name = (id: string) => advs.data?.find((a) => a._id === id)?.name || '—';
  return (
    <Page title="Advertisers & billing" sub="Client accounts, prepaid wallets, portal access and GST invoices. Campaigns pause by themselves when a wallet reaches ₹0 and resume after a top-up.">
      <GstSettings />
      <Err e={advs.error || err} /><Toast msg={toast} />
      <div className="card scroll" style={{ marginBottom: 16 }}>
        <table><thead><tr><th>Advertiser</th><th>Status</th><th className="n">Wallet</th><th className="n">Lifetime spend</th><th>Plan</th><th></th></tr></thead>
          <tbody>{(advs.data || []).map((a) => <tr key={a._id}><td><b>{a.name}</b><div className="small muted">{a.house ? 'House brand (free)' : `${a.industry || '—'} · ${a.billingEmail || 'no billing email'}`}</div>
            {row?.id === a._id && row.kind === 'funds' && <div className="row" style={{ marginTop: 8 }}><input className="btn" style={{ width: 120 }} inputMode="decimal" placeholder="₹ amount" aria-label="Amount" onChange={(e) => setF({ ...f, amt: e.target.value })} /><input className="btn" placeholder="Reference (UTR / receipt)" aria-label="Reference" onChange={(e) => setF({ ...f, ref: e.target.value })} /><button className="btn p" onClick={() => void run(() => api(`/ads/advertisers/${a._id}/funds`, { json: { amount: Number(f.amt), reference: f.ref || undefined } }), 'Wallet credited')}>Add</button></div>}
            {row?.id === a._id && row.kind === 'bill' && <div className="row" style={{ marginTop: 8 }}><input className="btn" placeholder="GSTIN (15 characters)" aria-label="GSTIN" defaultValue={(a as { gstin?: string }).gstin || ''} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /><input className="btn" placeholder="Billing address" aria-label="Billing address" defaultValue={(a as { billingAddress?: string }).billingAddress || ''} onChange={(e) => setF({ ...f, billingAddress: e.target.value })} /><button className="btn p" onClick={() => void run(() => api(`/ads/advertisers/${a._id}`, { method: 'PATCH', json: { ...(f.gstin ? { gstin: f.gstin } : {}), ...(f.billingAddress ? { billingAddress: f.billingAddress } : {}) } }), 'GST details saved')}>Save</button></div>}
            {row?.id === a._id && row.kind === 'invite' && <div className="row" style={{ marginTop: 8 }}><input className="btn" type="email" placeholder="client@company.com" aria-label="Client email" onChange={(e) => setF({ ...f, email: e.target.value })} /><button className="btn p" onClick={() => void run(() => api(`/ads/advertisers/${a._id}/invite`, { json: { email: f.email } }), 'Invite saved — the client signs in with SampGuard using this email')}>Invite</button></div>}
            {row?.id === a._id && row.kind === 'wallet' && <table className="small" style={{ marginTop: 8 }}><tbody>{tx.map((t, i) => <tr key={i}><td>{when(t.createdAt)}</td><td>{t.kind}</td><td className="n">{inr(micros(t.amountMicros))}</td><td>{t.reference || t.note || ''}</td></tr>)}{!tx.length && <tr><td>No wallet entries yet.</td></tr>}</tbody></table>}
          </td><td><Badge s={a.status} /></td><td className="n">{a.house ? '—' : inr(micros(a.walletMicros))}</td><td className="n">{a.house ? '—' : inr(micros(a.lifetimeSpendMicros))}</td><td className="small">{a.plan}{a.trusted ? ' · trusted' : ''}</td>
            <td className="n">{!a.house && <span className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => setRow({ id: a._id, kind: 'funds' })}>Add funds</button><button className="btn" onClick={() => setRow({ id: a._id, kind: 'invite' })}>Portal invite</button><button className="btn" onClick={() => void download(`/ads/advertisers/${a._id}/proof.pdf`, `proof-${a.name}.pdf`)}>Proof PDF</button><button className="btn" onClick={() => setRow({ id: a._id, kind: 'bill' })}>GST details</button><button className="btn" onClick={() => { setRow({ id: a._id, kind: 'wallet' }); void api<typeof tx>(`/ads/advertisers/${a._id}/wallet`).then(setTx); }}>Wallet history</button><button className="btn" onClick={() => void run(() => api(`/ads/advertisers/${a._id}`, { method: 'PATCH', json: { trusted: !a.trusted } }), a.trusted ? 'No longer trusted' : 'Marked trusted')}>{a.trusted ? 'Untrust' : 'Trust'}</button></span>}</td></tr>)}</tbody></table>
        {!advs.data?.length && <Empty>No advertisers yet.</Empty>}
      </div>
      <div className="grid g2">
        <div className="card"><h2>Add advertiser</h2>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
            <div className="field"><label htmlFor="an">Company</label><input id="an" onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <div className="field"><label htmlFor="ai">Industry</label><input id="ai" onChange={(e) => setF({ ...f, industry: e.target.value })} /></div>
            <div className="field"><label htmlFor="ae">Billing email</label><input id="ae" type="email" onChange={(e) => setF({ ...f, billingEmail: e.target.value })} /></div>
            <div className="field"><label htmlFor="ac">Category (brand safety)</label><select id="ac" onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">General</option>{['healthcare', 'fmcg', 'e-commerce', 'b2b', 'finance', 'education', 'alcohol', 'gambling', 'tobacco', 'competitor_panels'].map((c) => <option key={c}>{c}</option>)}</select></div>
          </div>
          <label className="row small"><input type="checkbox" onChange={(e) => setF({ ...f, house: e.target.checked ? '1' : '' })} /> Own brand (house ads — free, fills unsold space)</label>
          <button className="btn p" style={{ marginTop: 10 }} disabled={!f.name} onClick={() => void run(() => api('/ads/advertisers', { json: { name: f.name, industry: f.industry || undefined, billingEmail: f.billingEmail || undefined, category: f.category || undefined, house: !!f.house } }), 'Advertiser added')}>Add advertiser</button>
        </div>
        <div className="card scroll"><h2>Invoices</h2><p className="small muted">Monthly, from delivered spend, GST 18%.</p>
          <div className="row" style={{ margin: '8px 0' }}><select className="btn" aria-label="Advertiser" onChange={(e) => setF({ ...f, invAdv: e.target.value })}><option value="">Advertiser…</option>{(advs.data || []).filter((a) => !a.house).map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</select><input className="btn" type="month" aria-label="Month" onChange={(e) => setF({ ...f, period: e.target.value })} /><button className="btn p" disabled={!f.invAdv || !f.period} onClick={() => void run(() => api('/ads/invoices/generate', { json: { advertiserId: f.invAdv, period: f.period } }), 'Invoice created')}>Generate</button></div>
          <table><thead><tr><th>Invoice</th><th>Client</th><th>Period</th><th className="n">Total</th><th>Status</th><th></th></tr></thead><tbody>{(invs.data || []).map((i) => <tr key={i._id}><td><b>{i.number}</b></td><td>{name(i.advertiserId)}</td><td>{i.period}</td><td className="n">{inr(micros(i.totalMicros))}</td><td><Badge s={i.status === 'paid' ? 'active' : i.status === 'void' ? 'failed' : 'approval'} /></td><td><span className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => void download(`/ads/invoices/${i._id}/pdf`, `${i.number}.pdf`)}>PDF</button>{i.status === 'due' && <button className="btn" onClick={() => void run(() => api(`/ads/invoices/${i._id}/status`, { json: { to: 'paid' } }), 'Marked paid')}>Mark paid</button>}{i.status === 'due' && <button className="btn" title="Cancel this invoice so you can generate it again with new settings" onClick={() => { if (window.confirm(`Void ${i.number}? You can then generate the period again with the current GST settings.`)) void run(() => api(`/ads/invoices/${i._id}/status`, { json: { to: 'void' } }), 'Invoice voided — generate the period again'); }}>Void</button>}</span></td></tr>)}</tbody></table>
        </div>
      </div>
    </Page>
  );
}

// ── Creatives ─────────────────────────────────────────────────────────────────
export function AdCreatives() {
  const [filter, setFilter] = useState('');
  const crs = useApi<Creative[]>(`/ads/creatives${filter ? `?status=${filter}` : ''}`);
  const advs = useApi<Advertiser[]>('/ads/advertisers');
  const [f, setF] = useState<Record<string, string>>({ type: 'banner' });
  const [org, setOrg] = useState('');
  const [rej, setRej] = useState<{ id: string; reason: string } | null>(null);
  const [err, setErr] = useState('');
  const [toast, show] = useToast();
  const review = async (id: string, decision: string, reason?: string) => { setErr(''); try { await api(`/ads/creatives/${id}/review`, { json: { decision, reason } }); show(decision === 'approved' ? 'Approved' : 'Rejected — the client sees the reason'); setRej(null); void crs.reload(); } catch (e) { setErr(errText(e)); } };
  const upload = async (file: File) => { if (!org) return setErr('Pick an organization for the Media Library first'); try { const m = await uploadMedia(file, org, 'ads') as { storageKey: string; width?: number; height?: number; durationSec?: number }; setF({ ...f, assetUrl: `${location.origin}/m/${m.storageKey}`, width: String(m.width || ''), height: String(m.height || ''), durationSec: String(m.durationSec || '') }); show('Uploaded to the Media Library'); } catch (e) { setErr(errText(e)); } };
  const create = async () => { setErr(''); try { await api('/ads/creatives', { json: { advertiserId: f.advertiserId, name: f.name, type: f.type, assetUrl: f.assetUrl || undefined, width: f.width ? Number(f.width) : undefined, height: f.height ? Number(f.height) : undefined, durationSec: f.durationSec ? Number(f.durationSec) : undefined, headline: f.headline || undefined, body: f.body || undefined, cta: f.cta || undefined, clickUrl: f.clickUrl || undefined } }); show('Creative added — waiting for review'); void crs.reload(); } catch (e) { setErr(errText(e)); } };
  const adv = (id: string) => advs.data?.find((a) => a._id === id)?.name || '—';
  return (
    <Page title="Ad creatives" sub="Every ad is reviewed before it can run. The “Ad” label is added on the website automatically.">
      <Err e={crs.error || err} /><Toast msg={toast} />
      <div className="row" style={{ marginBottom: 12 }}>{[['', 'All'], ['pending', 'Needs review'], ['approved', 'Approved'], ['rejected', 'Rejected']].map(([k, l]) => <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{l}</button>)}</div>
      <div className="media" style={{ marginBottom: 18 }}>{(crs.data || []).map((c) => <div key={c._id} className="mt"><div className="im">{c.assetUrl ? (c.type === 'video' ? <video src={c.assetUrl} muted controls style={{ width: '100%' }} /> : <img src={c.assetUrl} alt={c.name} style={{ objectFit: 'contain', background: '#fff' }} />) : c.headline || c.type}</div>
        <div className="m"><b>{c.name}</b><div className="muted">{adv(c.advertiserId)} · {c.type}{c.source === 'self_serve' ? ' · self-serve' : ''}</div><div style={{ margin: '6px 0' }}><Badge s={tone(c.status)} /></div>{c.rejectReason && <div className="small" style={{ color: 'var(--bad)' }}>{c.rejectReason}</div>}
          {c.status === 'pending' && (rej?.id === c._id ? <div><textarea aria-label="Reason" rows={2} style={{ width: '100%' }} value={rej.reason} onChange={(e) => setRej({ ...rej, reason: e.target.value })} /><button className="btn" onClick={() => void review(c._id, 'rejected', rej.reason)}>Send rejection</button></div> : <div className="row"><button className="btn p" onClick={() => void review(c._id, 'approved')}>Approve</button><button className="btn" onClick={() => setRej({ id: c._id, reason: 'Please add the “Ad” label and keep text under 20% of the image.' })}>Reject</button></div>)}</div></div>)}</div>
      {!crs.data?.length && <Empty>No creatives here.</Empty>}
      <div className="card"><h2>Add a creative</h2>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10, marginTop: 12 }}>
          <div className="field"><label htmlFor="ca">Advertiser</label><select id="ca" onChange={(e) => setF({ ...f, advertiserId: e.target.value })}><option value="">Choose…</option>{(advs.data || []).map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</select></div>
          <div className="field"><label htmlFor="cn">Name</label><input id="cn" onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="field"><label htmlFor="ct">Format</label><select id="ct" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{['banner', 'image', 'video', 'native', 'html5'].map((t) => <option key={t}>{t}</option>)}</select></div>
          <div className="field"><label htmlFor="cu">File URL</label><input id="cu" type="url" value={f.assetUrl || ''} onChange={(e) => setF({ ...f, assetUrl: e.target.value })} placeholder="https://…" /></div>
          <div className="field"><label>Or upload</label><div className="row"><OrgSelect value={org} onChange={setOrg} /><label className="btn">Choose file<input type="file" hidden accept="image/*,video/mp4" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} /></label></div></div>
          <div className="field"><label htmlFor="ck">Click-through URL</label><input id="ck" type="url" onChange={(e) => setF({ ...f, clickUrl: e.target.value })} /></div>
          <div className="field"><label htmlFor="ch">Headline</label><input id="ch" maxLength={90} onChange={(e) => setF({ ...f, headline: e.target.value })} /></div>
          <div className="field"><label htmlFor="cb">Text (native ads)</label><input id="cb" maxLength={200} onChange={(e) => setF({ ...f, body: e.target.value })} /></div>
          <div className="field"><label htmlFor="cc">Button</label><input id="cc" maxLength={30} onChange={(e) => setF({ ...f, cta: e.target.value })} /></div>
        </div>
        <button className="btn p" disabled={!f.advertiserId || !f.name} onClick={() => void create()}>Add creative</button>
        <p className="small muted">Specs: banners 970×90, 728×90, 300×250, 300×600, 320×50 (≤ 300 KB) · video MP4 16:9 or 9:16, 6–30 s · HTML5 ZIP ≤ 1 MB, no auto-sound.</p>
      </div>
    </Page>
  );
}

// ── Campaigns ─────────────────────────────────────────────────────────────────
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
type PsStatus = Record<'meta' | 'linkedin' | 'google', { keys: boolean; approved: boolean }>;
const PS_NAME = { meta: 'Meta (Facebook & Instagram)', linkedin: 'LinkedIn', google: 'Google Search' } as const;
const COUNTRIES = ['IN', 'US', 'GB', 'AE', 'SG', 'CA', 'AU', 'DE', 'SA'];
// Paid social for a campaign: created paused on the platform, switched on after approval, spend + margin charged from insights.
function PaidSocialEditor({ c, onClose, onSaved }: { c: AdCampaign; onClose: () => void; onSaved: () => void }) {
  const st = useApi<PsStatus>('/ads/paid-social/status');
  const cur = c.paidSocial;
  const [p, setP] = useState({ platform: cur?.platform || 'meta', dailyBudget: cur?.dailyBudget || 1000, countries: cur?.countries || ['IN'], ageMin: cur?.ageMin || 18, ageMax: cur?.ageMax || 65, genders: cur?.genders || 'all', keywords: (cur?.keywords || []).join(', '), objective: cur?.objective || 'OUTCOME_TRAFFIC', cta: cur?.cta || 'LEARN_MORE', primaryText: cur?.primaryText || '', marginPct: cur?.marginPct ?? 20 });
  const [err, setErr] = useState('');
  const onPlatform = cur?.ext;
  const s = st.data?.[p.platform as keyof PsStatus];
  const save = async () => { setErr(''); try { await api(`/ads/campaigns/${c._id}/paid-social`, { method: 'PUT', json: { ...p, dailyBudget: Number(p.dailyBudget), ageMin: Number(p.ageMin), ageMax: Number(p.ageMax), marginPct: Number(p.marginPct), keywords: p.keywords.split(',').map((x) => x.trim()).filter(Boolean), primaryText: p.primaryText || undefined } }); onSaved(); } catch (e) { setErr(errText(e)); } };
  return <div className="dmodal" role="dialog" aria-modal="true" aria-label="Paid social" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="dmbox wide">
      <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Paid social · {c.name}<InfoTip k="Paid social" /></h2><button className="btn" onClick={onClose}>Close</button></div>
      <p className="small muted">SampBuzz creates the campaign in your agency ad account as paused, switches it on once this campaign is live, pauses it when you pause here, and charges the client’s wallet for the platform spend plus your margin (synced hourly). Targeting uses the platform’s own demographics — no member data is shared.</p>
      {onPlatform && <div className="sug"><b>On {PS_NAME[cur!.platform]}</b> · {cur!.state}{cur!.syncedAt ? ` · synced ${when(cur!.syncedAt)}` : ''}<div className="small muted" style={{ overflowWrap: 'anywhere' }}>{Object.entries(cur!.ext!).map(([k, v]) => `${k}: ${v}`).join(' · ')}</div></div>}
      {cur?.error && <div className="err small">Last error: {cur.error}</div>}
      <div className="setcols">
        <div>
          <div className="field"><label>Platform</label><div className="row">{(['meta', 'linkedin', 'google'] as const).map((k) => <button key={k} disabled={!!onPlatform} className={`chip ${p.platform === k ? 'on' : ''}`} onClick={() => setP({ ...p, platform: k })}>{PS_NAME[k]}</button>)}</div>
            {s && (!s.keys || !s.approved) && <span className="small" style={{ color: 'var(--bad)' }}>{!s.keys ? 'Not set up — add the keys in ' : 'Spend not approved — approve it in '}<a href="/setup">Connect apps</a>. You can still save the settings.</span>}</div>
          <div className="field"><label htmlFor="psb">Daily budget (₹)</label><input id="psb" inputMode="numeric" value={p.dailyBudget} disabled={!!onPlatform} onChange={(e) => setP({ ...p, dailyBudget: Number(e.target.value) || 0 })} /></div>
          <div className="field"><label>Countries</label><Chips options={COUNTRIES} value={p.countries} onChange={(v) => !onPlatform && setP({ ...p, countries: v.length ? v : ['IN'] })} /></div>
          {p.platform === 'meta' && <><div className="row"><div className="field" style={{ flex: 1 }}><label htmlFor="pa1">Age from</label><input id="pa1" type="number" min={18} max={65} value={p.ageMin} onChange={(e) => setP({ ...p, ageMin: Number(e.target.value) })} /></div><div className="field" style={{ flex: 1 }}><label htmlFor="pa2">to</label><input id="pa2" type="number" min={18} max={65} value={p.ageMax} onChange={(e) => setP({ ...p, ageMax: Number(e.target.value) })} /></div></div>
            <div className="field"><label>Gender</label><div className="row">{['all', 'female', 'male'].map((g) => <button key={g} className={`chip ${p.genders === g ? 'on' : ''}`} onClick={() => setP({ ...p, genders: g })}>{g}</button>)}</div></div></>}
          {p.platform === 'google' && <div className="field"><label htmlFor="pkw">Keywords (comma separated)</label><textarea id="pkw" rows={3} value={p.keywords} onChange={(e) => setP({ ...p, keywords: e.target.value })} placeholder="paid surveys, earn money online" /></div>}
        </div>
        <div>
          {p.platform === 'meta' && <div className="field"><label htmlFor="pob">Goal</label><select id="pob" value={p.objective} onChange={(e) => setP({ ...p, objective: e.target.value })}><option value="OUTCOME_TRAFFIC">Website visits</option><option value="OUTCOME_AWARENESS">Reach & awareness</option><option value="OUTCOME_ENGAGEMENT">Engagement</option><option value="OUTCOME_LEADS">Leads</option></select></div>}
          {p.platform !== 'google' && <div className="field"><label htmlFor="pct">Button</label><select id="pct" value={p.cta} onChange={(e) => setP({ ...p, cta: e.target.value })}>{['LEARN_MORE', 'SIGN_UP', 'SHOP_NOW', 'APPLY_NOW', 'CONTACT_US', 'DOWNLOAD', 'GET_QUOTE'].map((x) => <option key={x} value={x}>{x.replace('_', ' ').toLowerCase()}</option>)}</select></div>}
          <div className="field"><label htmlFor="ppt">{p.platform === 'google' ? 'Description' : 'Post text'}</label><textarea id="ppt" rows={3} maxLength={500} value={p.primaryText} onChange={(e) => setP({ ...p, primaryText: e.target.value })} placeholder="Defaults to the creative’s text" /></div>
          <div className="field"><label htmlFor="pmg">Your margin on top of platform spend (%)</label><input id="pmg" type="number" min={0} max={300} value={p.marginPct} onChange={(e) => setP({ ...p, marginPct: Number(e.target.value) })} /></div>
          <small className="muted">Uses the campaign’s first approved creative{p.platform === 'google' ? ' (headline, text and click URL)' : ' (PNG/JPG image and click URL)'}.</small>
        </div>
      </div>
      <Err e={err || st.error} />
      {!onPlatform && <div className="row" style={{ marginTop: 12 }}><button className="btn p" onClick={() => void save()}>Save paid social</button></div>}
    </div>
  </div>;
}

type MsgStatus = { sampconnect?: { ready: boolean }; email: { ready: boolean; from: string | null }; whatsapp: { ready: boolean; approved: boolean; error?: string; templates: { name: string; language: string; params: number; header: string | null; body: string }[] } };
type SendSum = Record<string, { queued: number; sent: number; delivered: number; read: number; failed: number; costRupees: number }>;
// Email / WhatsApp message for a campaign, plus delivery numbers. WhatsApp can only use Meta-approved marketing templates.
function MessageEditor({ c, onClose, onSaved }: { c: AdCampaign; onClose: () => void; onSaved: () => void }) {
  const st = useApi<MsgStatus>('/ads/messaging/status');
  const sum = useApi<SendSum>(`/ads/campaigns/${c._id}/sends`);
  const [m, setM] = useState({ subject: '', preheader: '', text: '', waTemplate: '', waLang: 'en', waParams: [] as string[], waButtonParam: '', scTitle: '', scText: '', ...(c.message || {}) });
  const [err, setErr] = useState('');
  const wantsEmail = c.channels.includes('email') || c.channels.includes('member'), wantsWa = c.channels.includes('wa'), wantsSc = c.channels.includes('sc');
  const tpl = st.data?.whatsapp.templates.find((t) => t.name === m.waTemplate && t.language === m.waLang);
  const save = async () => { setErr(''); try { const body = Object.fromEntries(Object.entries({ ...m, waParams: tpl ? m.waParams.slice(0, tpl.params) : m.waParams }).filter(([, v]) => (Array.isArray(v) ? v.length : v !== ''))); await api(`/ads/campaigns/${c._id}/message`, { method: 'PUT', json: body }); onSaved(); } catch (e) { setErr(errText(e)); } };
  return <div className="dmodal" role="dialog" aria-modal="true" aria-label="Campaign message" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="dmbox wide">
      <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Message · {c.name}<InfoTip k="Member messages" label="Member messages" /></h2><button className="btn" onClick={onClose}>Close</button></div>
      <p className="small muted">Sent every 5 minutes in batches to opted-in members of the campaign’s audience — once per member, at most one offer per channel per day. Each message is charged to the client’s wallet; failed ones are refunded. Every email has an unsubscribe link.</p>
      {!c.targeting.audienceId && <div className="err small">Pick a saved audience for this campaign first.</div>}
      <div className="setcols">
        {wantsEmail && <div className="card"><h3>Email {st.data && <span className={`badge ${st.data.email.ready ? 'b-ok' : 'b-bad'}`}>{st.data.email.ready ? `from ${st.data.email.from}` : 'not set up'}</span>}</h3>
          {st.data && !st.data.email.ready && <p className="small">Set up Email in <a href="/setup">Connect apps</a>.</p>}
          <label className="setfield"><span>Subject</span><input className="btn" value={m.subject} maxLength={150} onChange={(e) => setM({ ...m, subject: e.target.value })} placeholder={c.name} /></label>
          <label className="setfield"><span>Preview line (optional)</span><input className="btn" value={m.preheader} maxLength={150} onChange={(e) => setM({ ...m, preheader: e.target.value })} /></label>
          <label className="setfield"><span>Text under the image</span><textarea className="btn" rows={4} value={m.text} maxLength={1500} onChange={(e) => setM({ ...m, text: e.target.value })} /></label>
          <small className="muted">The email uses the campaign’s first approved creative as the image and its click URL as the button.</small>
        </div>}
        {wantsSc && <div className="card"><h3>SampConnect message {st.data && <span className={`badge ${st.data.sampconnect?.ready ? 'b-ok' : 'b-bad'}`}>{st.data.sampconnect?.ready ? 'ready' : 'not set up'}</span>}</h3>
          {st.data && !st.data.sampconnect?.ready && <p className="small">Set up SampConnect in <a href="/setup">Connect apps</a>.</p>}
          <label className="setfield"><span>Title</span><input className="btn" value={m.scTitle} maxLength={120} onChange={(e) => setM({ ...m, scTitle: e.target.value })} placeholder="Defaults to the creative’s headline" /></label>
          <label className="setfield"><span>Message</span><textarea className="btn" rows={3} value={m.scText} maxLength={1000} onChange={(e) => setM({ ...m, scText: e.target.value })} /></label>
          <small className="muted">Shown in SampConnect as a “Sponsored” card with the creative’s image and button. Sent by member id — no phone or email needed.</small>
        </div>}
        {wantsWa && <div className="card"><h3>WhatsApp {st.data && <span className={`badge ${st.data.whatsapp.ready && st.data.whatsapp.approved ? 'b-ok' : 'b-bad'}`}>{!st.data.whatsapp.ready ? 'not set up' : !st.data.whatsapp.approved ? 'spend not approved' : 'ready'}</span>}</h3>
          {st.data && (!st.data.whatsapp.ready || !st.data.whatsapp.approved) && <p className="small">Finish WhatsApp in <a href="/setup">Connect apps</a> (keys + spend approval).</p>}
          <label className="setfield"><span>Approved template</span><select className="btn" value={`${m.waTemplate}|${m.waLang}`} onChange={(e) => { const [n, l] = e.target.value.split('|'); setM({ ...m, waTemplate: n, waLang: l || 'en', waParams: [] }); }}>
            <option value="|en">Choose…</option>{(st.data?.whatsapp.templates || []).map((t) => <option key={t.name + t.language} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</option>)}</select>
            {st.data?.whatsapp.ready && !st.data.whatsapp.templates.length && <small className="muted">No approved marketing templates yet — create one in WhatsApp Manager.</small>}</label>
          {tpl && <><div className="small" style={{ background: 'var(--soft)', padding: 10, borderRadius: 8, whiteSpace: 'pre-wrap' }}>{tpl.body}</div>
            {Array.from({ length: tpl.params }, (_, i) => <label key={i} className="setfield"><span>{`{{${i + 1}}}`}</span><input className="btn" value={m.waParams[i] || ''} onChange={(e) => { const p = [...m.waParams]; p[i] = e.target.value; setM({ ...m, waParams: p }); }} /></label>)}
            {tpl.header === 'IMAGE' || tpl.header === 'VIDEO' ? <small className="muted">Header: the campaign’s creative.</small> : null}</>}
          <label className="setfield"><span>Button link ending (optional)</span><input className="btn" value={m.waButtonParam} onChange={(e) => setM({ ...m, waButtonParam: e.target.value })} placeholder="e.g. offer-jan" /></label>
        </div>}
      </div>
      {sum.data && Object.keys(sum.data).length > 0 && <div className="card" style={{ marginTop: 12 }}><h3>Delivery so far</h3><table className="small"><thead><tr><th>Channel</th><th className="n">Sent</th><th className="n">Delivered</th><th className="n">Read</th><th className="n">Failed</th><th className="n">Cost</th></tr></thead><tbody>{Object.entries(sum.data).map(([k, s]) => <tr key={k}><td>{k === 'wa' ? 'WhatsApp' : k === 'sc' ? 'SampConnect' : 'Email'}</td><td className="n">{fmt(s.sent + s.delivered + s.read)}</td><td className="n">{k === 'wa' ? fmt(s.delivered + s.read) : '—'}</td><td className="n">{k === 'wa' ? fmt(s.read) : '—'}</td><td className="n">{fmt(s.failed)}</td><td className="n">{inr(s.costRupees)}</td></tr>)}</tbody></table></div>}
      <Err e={err || st.error} />
      <div className="row" style={{ marginTop: 12 }}><button className="btn p" onClick={() => void save()}>Save message</button></div>
    </div>
  </div>;
}

export function AdCampaigns() {
  const camps = useApi<AdCampaign[]>('/ads/campaigns');
  const advs = useApi<Advertiser[]>('/ads/advertisers');
  const sites = useApi<AdSite[]>('/ads/websites');
  const auds = useApi<{ _id: string; name: string; size?: number }[]>('/ads/audiences');
  const meta = useApi<Meta>('/ads/meta');
  const [f, setF] = useState({ advertiserId: '', name: '', model: 'CPM', rate: 200, budget: 50000, dailyCap: 0, goalImpressions: 0, startAt: '', endAt: '', pacing: 'even', priority: 'standard', websiteIds: [] as string[], zones: [] as string[], devices: [] as string[], daypart: [] as string[], audienceId: '', freq: 3, creativeIds: [] as string[], channels: ['site'] });
  const crs = useApi<Creative[]>(f.advertiserId ? `/ads/creatives` : null);
  const [err, setErr] = useState('');
  const [toast, show] = useToast();
  const [reason, setReason] = useState<{ id: string; text: string } | null>(null);
  const [msgFor, setMsgFor] = useState<AdCampaign | null>(null);
  const [psFor, setPsFor] = useState<AdCampaign | null>(null);
  const status = async (id: string, to: string, r?: string) => { setErr(''); try { await api(`/ads/campaigns/${id}/status`, { json: { to, reason: r } }); show(`Campaign: ${to.replace('_', ' ')}`); setReason(null); void camps.reload(); } catch (e) { setErr(errText(e)); } };
  const estimate = f.model === 'CPM' && f.rate ? Math.floor((f.budget / f.rate) * 1000) : f.model === 'CPC' && f.rate ? Math.floor(f.budget / f.rate) : 0;
  const create = async () => {
    setErr('');
    try {
      const c = await api<AdCampaign>('/ads/campaigns', { json: { advertiserId: f.advertiserId, name: f.name, model: f.model, rate: Number(f.rate), budget: Number(f.budget), dailyCap: Number(f.dailyCap), goalImpressions: Number(f.goalImpressions) || (f.model === 'CPM' ? estimate : 0), startAt: f.startAt || undefined, endAt: f.endAt || undefined, pacing: f.pacing, priority: f.priority, channels: f.channels, creativeIds: f.creativeIds, targeting: { websiteIds: f.websiteIds, zones: f.zones, devices: f.devices, daypart: f.daypart, audienceId: f.audienceId || undefined, freqCapPerDay: Number(f.freq) } } });
      await api(`/ads/campaigns/${c._id}/status`, { json: { to: 'pending_review' } });
      show('Campaign created and sent for approval'); void camps.reload();
    } catch (e) { setErr(errText(e)); }
  };
  const adv = (id: string) => advs.data?.find((a) => a._id === id);
  const myCrs = (crs.data || []).filter((c) => c.advertiserId === f.advertiserId);
  const toggleSlot = (k: string) => setF({ ...f, daypart: f.daypart.includes(k) ? f.daypart.filter((x) => x !== k) : [...f.daypart, k] });
  return (
    <Page title="Ad campaigns" sub="Orders for each client: pricing, budget, flight dates, pacing, priority, targeting and creatives. Priority decides who wins a slot: sponsorship → standard → house.">
      <Err e={camps.error || err} /><Toast msg={toast} />
      {psFor && <PaidSocialEditor c={psFor} onClose={() => setPsFor(null)} onSaved={() => { show('Paid social saved'); setPsFor(null); void camps.reload(); }} />}
      {msgFor && <MessageEditor c={msgFor} onClose={() => setMsgFor(null)} onSaved={() => { show('Message saved'); setMsgFor(null); void camps.reload(); }} />}
      <div className="card scroll" style={{ marginBottom: 16 }}>
        <table><thead><tr><th>Campaign</th><th>Advertiser</th><th>Pricing</th><th>Delivery</th><th className="n">Spent</th><th>Status</th><th></th></tr></thead>
          <tbody>{(camps.data || []).map((c) => <tr key={c._id}><td><b>{c.name}</b><div className="small muted">{c.priority}{c.source === 'self_serve' ? ' · self-serve' : ''} · {c.channels.join(', ')}</div>{reason?.id === c._id && <div className="row" style={{ marginTop: 6 }}><input className="btn" aria-label="Reason" value={reason.text} onChange={(e) => setReason({ ...reason, text: e.target.value })} /><button className="btn" onClick={() => void status(c._id, 'rejected', reason.text)}>Reject</button></div>}</td>
            <td className="small">{adv(c.advertiserId)?.name || '—'}</td><td className="small">{c.model === 'House' ? 'House (free)' : `${c.model} · ₹${c.rate}`}<div className="muted">{c.budgetMicros ? 'Budget ' + inr(micros(c.budgetMicros)) : ''}</div></td>
            <td style={{ minWidth: 140 }}><div className="small">{fmt(c.delivered?.impressions || 0)}{c.goalImpressions ? ' / ' + fmt(c.goalImpressions) : ''} impr. · {fmt(c.delivered?.clicks || 0)} clicks</div>{c.goalImpressions > 0 && <div className="bar" style={{ marginTop: 4 }}><i style={{ width: `${Math.min(100, (100 * (c.delivered?.impressions || 0)) / c.goalImpressions)}%` }} /></div>}</td>
            <td className="n">{inr(micros(c.spentMicros))}</td><td><Badge s={tone(c.status)} />{c.pauseReason && <div className="small muted">{c.pauseReason.replace('_', ' ')}</div>}</td>
            <td className="n"><span className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setPsFor(c)}>{c.paidSocial ? `Paid · ${c.paidSocial.platform}${c.paidSocial.state ? ` · ${c.paidSocial.state}` : ''}` : 'Paid social'}</button>
              {c.channels.some((x) => ['email', 'wa', 'member', 'sc'].includes(x)) && <button className="btn" onClick={() => setMsgFor(c)}>Message</button>}
              {c.status === 'draft' && <button className="btn" onClick={() => void status(c._id, 'pending_review')}>Submit</button>}
              {c.status === 'pending_review' && <><button className="btn p" onClick={() => void status(c._id, 'live')}>Approve</button><button className="btn" onClick={() => setReason({ id: c._id, text: '' })}>Reject</button></>}
              {c.status === 'live' && <button className="btn" onClick={() => void status(c._id, 'paused')}>Pause</button>}
              {c.status === 'paused' && <button className="btn" onClick={() => void status(c._id, 'live')}>Resume</button>}
              {['live', 'paused'].includes(c.status) && <button className="btn" onClick={() => void status(c._id, 'ended')}>End</button>}
            </span></td></tr>)}</tbody></table>
        {!camps.data?.length && <Empty>No campaigns yet.</Empty>}
      </div>
      <div className="card"><h2>New ad campaign</h2>
        <h3 className="small" style={{ margin: '14px 0 8px' }}>1 · Client & pricing</h3>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
          <div className="field"><label htmlFor="na">Advertiser</label><select id="na" value={f.advertiserId} onChange={(e) => setF({ ...f, advertiserId: e.target.value, creativeIds: [], model: adv(e.target.value)?.house ? 'House' : 'CPM' })}><option value="">Choose…</option>{(advs.data || []).map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</select></div>
          <div className="field"><label htmlFor="nn">Campaign name</label><input id="nn" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="field"><label htmlFor="nm">Pricing</label><select id="nm" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })}>{(adv(f.advertiserId)?.house ? ['House'] : ['CPM', 'CPC', 'CPV', 'Flat']).map((m) => <option key={m}>{m}</option>)}</select></div>
          {f.model !== 'House' && <><div className="field"><label htmlFor="nr">Rate (₹ per {f.model === 'CPM' ? '1,000 views' : f.model === 'CPC' ? 'click' : f.model === 'CPV' ? 'video view' : 'day'})</label><input id="nr" inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: Number(e.target.value) })} /></div>
            <div className="field"><label htmlFor="nb">Total budget (₹)</label><input id="nb" inputMode="numeric" value={f.budget} onChange={(e) => setF({ ...f, budget: Number(e.target.value) })} /></div>
            <div className="field"><label htmlFor="nd">Daily cap (₹, 0 = none)</label><input id="nd" inputMode="numeric" value={f.dailyCap} onChange={(e) => setF({ ...f, dailyCap: Number(e.target.value) })} /></div></>}
          <div className="field"><label htmlFor="ns">Start</label><input id="ns" type="date" onChange={(e) => setF({ ...f, startAt: e.target.value })} /></div>
          <div className="field"><label htmlFor="ne">End</label><input id="ne" type="date" onChange={(e) => setF({ ...f, endAt: e.target.value })} /></div>
          <div className="field"><label htmlFor="np">Pacing</label><select id="np" value={f.pacing} onChange={(e) => setF({ ...f, pacing: e.target.value })}><option value="even">Even</option><option value="asap">As fast as possible</option><option value="front">Front-loaded</option></select></div>
          <div className="field"><label htmlFor="npr">Priority</label><select id="npr" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="sponsorship">Sponsorship (guaranteed)</option><option value="standard">Standard</option><option value="house">House (fills unsold)</option></select></div>
        </div>
        {estimate > 0 && <div className="sug">Budget buys about <b>{fmt(estimate)}</b> {f.model === 'CPM' ? 'impressions' : 'clicks'}.</div>}
        <h3 className="small" style={{ margin: '14px 0 8px' }}>2 · Targeting</h3>
        <div className="field"><label>Websites & tools (none = all)</label><Chips options={(sites.data || []).filter((s) => s.adsEnabled).map((s) => s._id)} labels={Object.fromEntries((sites.data || []).map((s) => [s._id, s.name || s.url]))} value={f.websiteIds} onChange={(v) => setF({ ...f, websiteIds: v })} /></div>
        <div className="field"><label>Positions (none = any)</label><Chips options={meta.data?.zones || []} labels={Object.fromEntries(Object.entries(ZONE_LABEL).map(([k, v]) => [k, v[0]]))} value={f.zones} onChange={(v) => setF({ ...f, zones: v })} /></div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10 }}>
          <div className="field"><label>Devices (none = all)</label><Chips options={['desktop', 'mobile', 'tablet']} value={f.devices} onChange={(v) => setF({ ...f, devices: v })} /></div>
          <div className="field"><label htmlFor="nau">Member audience</label><select id="nau" value={f.audienceId} onChange={(e) => setF({ ...f, audienceId: e.target.value })}><option value="">Everyone on the site</option>{(auds.data || []).map((a) => <option key={a._id} value={a._id}>{a.name}{a.size != null ? ` · ${fmt(a.size)}` : ''}</option>)}</select></div>
          <div className="field"><label htmlFor="nf">Max per person per day</label><input id="nf" type="number" min={1} max={50} value={f.freq} onChange={(e) => setF({ ...f, freq: Number(e.target.value) })} /></div>
        </div>
        <div className="field"><label>Days & hours (IST) — click to limit; none = always</label>
          <div className="dpg" role="grid">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, di) => <div key={d} className="row" style={{ gap: 2, flexWrap: 'nowrap' }} role="row"><span className="small" style={{ width: 34 }}>{d}</span>{HOURS.map((h) => { const k = `${di}-${h}`; return <button type="button" key={k} role="gridcell" aria-label={`${d} ${h}:00`} aria-pressed={f.daypart.includes(k)} className={`dpc ${f.daypart.includes(k) ? 'on' : ''}`} onClick={() => toggleSlot(k)} />; })}</div>)}</div></div>
        <div className="field"><label>Channels</label><Chips options={['site', 'email', 'wa', 'sc', 'own_social', 'paid_social']} labels={{ site: 'Websites, tools & SampConnect app', email: 'Email', wa: 'WhatsApp (opted-in)', sc: 'SampConnect message', own_social: 'Client’s social pages', paid_social: 'Paid social' }} value={f.channels} onChange={(v) => setF({ ...f, channels: v })} /><span className="small muted">Email and WhatsApp go only to members who opted in to that channel and need a saved audience. Write the message with the “Message” button after creating the campaign. Social delivery is in the next step.</span></div>
        <h3 className="small" style={{ margin: '14px 0 8px' }}>3 · Creatives</h3>
        {f.advertiserId ? (myCrs.length ? <Chips options={myCrs.map((c) => c._id)} labels={Object.fromEntries(myCrs.map((c) => [c._id, `${c.name} · ${c.type} · ${c.status}`]))} value={f.creativeIds} onChange={(v) => setF({ ...f, creativeIds: v })} /> : <Empty>This advertiser has no creatives yet. Add one in Ad creatives.</Empty>) : <p className="small muted">Pick an advertiser first.</p>}
        <p className="small muted">Two or more creatives rotate automatically (A/B).</p>
        <button className="btn p" style={{ marginTop: 10 }} disabled={!f.advertiserId || !f.name || !f.creativeIds.length} onClick={() => void create()}>Create & send for approval</button>
      </div>
    </Page>
  );
}

// ── Placement designer ────────────────────────────────────────────────────────
const newZone = (): Zone => ({ enabled: true, formats: [], devices: ['all'], skip: { mode: 'any', sec: 5 }, delaySec: 0, durationSec: 8, freqPerDay: 0, label: true, fallbackCreativeIds: [] });
export function Placements() {
  const sites = useApi<AdSite[]>('/ads/websites');
  const meta = useApi<Meta>('/ads/meta');
  const crs = useApi<Creative[]>('/ads/creatives?status=approved');
  const [site, setSite] = useState('');
  const pls = useApi<Placement[]>(site ? `/ads/placements?websiteId=${site}` : null);
  const [p, setP] = useState<Placement | null>(null);
  const [zone, setZone] = useState('hbanner');
  const [dev, setDev] = useState<'desk' | 'mob'>('desk');
  const [embed, setEmbed] = useState<{ embed: string; slot: string; memberSecret?: string } | null>(null);
  const [addApp, setAddApp] = useState(false);
  const [appForm, setAppForm] = useState({ name: 'SampConnect', url: 'https://sampconnect.com', organizationId: '' });
  const [appKey, setAppKey] = useState<{ appKey: string; trackingKey: string; serveUrl: string; eventsUrl: string } | null>(null);
  const [err, setErr] = useState('');
  const [toast, show] = useToast();
  useEffect(() => { if (!site && sites.data?.length) setSite(sites.data[0]._id); }, [sites.data, site]);
  useEffect(() => { setP(null); }, [site]);
  const isApp = !!site && (sites.data || []).find((s) => s._id === site)?.kind === 'app';
  useEffect(() => { setZone(isApp ? 'app_feed' : 'hbanner'); }, [isApp]);
  const createApp = async () => { setErr(''); try { const r = await api<{ websiteId: string; appKey: string; trackingKey: string; serveUrl: string; eventsUrl: string }>('/ads/apps', { json: appForm }); setAppKey(r); setAddApp(false); await sites.reload(); setSite(r.websiteId); } catch (e) { setErr(errText(e)); } };
  useEffect(() => { const first = pls.data?.find((x) => x.websiteId === site); if (!p && first) setP(first); }, [pls.data, p, site]); // ignore the previous site's list while the new one loads
  const cur = site && (sites.data || []).find((s) => s._id === site);
  const used = p ? Object.values(p.zones).filter((z) => z.enabled).length : 0;
  const openPage = (page: string) => setP(pls.data?.find((x) => x.page === page) || { websiteId: site, page, maxAds: 3, zones: {}, blockedCategories: [], active: true });
  const toggleZone = (k: string) => { if (!p) return; const z = p.zones[k]; if (z) { const { [k]: _, ...rest } = p.zones; setP({ ...p, zones: rest }); } else { if (used >= p.maxAds) { show(`This page allows ${p.maxAds} ads. Raise the limit or remove one.`); return; } setP({ ...p, zones: { ...p.zones, [k]: newZone() } }); } setZone(k); };
  const setZ = (patch: Partial<Zone>) => p && p.zones[zone] && setP({ ...p, zones: { ...p.zones, [zone]: { ...p.zones[zone], ...patch } } });
  const save = async () => { if (!p) return; setErr(''); try { const zones = Object.fromEntries(Object.entries(p.zones).map(([k, z]) => [k, { ...z, formats: z.formats.filter((fm) => meta.data?.zoneFormats[k]?.includes(fm)) }])); await api('/ads/placements', { method: 'PUT', json: { websiteId: p.websiteId, page: p.page, name: p.name, maxAds: p.maxAds, zones, blockedCategories: p.blockedCategories, active: p.active } }); show('Placement saved — live on the site within a minute'); void pls.reload(); } catch (e) { setErr(errText(e)); } };
  const enable = async () => { setErr(''); try { setEmbed(await api(`/ads/websites/${site}/enable`, { json: {} })); void sites.reload(); } catch (e) { setErr(errText(e)); } };
  const Z = ({ k, tall }: { k: string; tall?: boolean }) => { const on = !!p?.zones[k]; const off = dev === 'mob' && (k === 'sideL' || k === 'sideR'); return <button type="button" className={`pzone ${on ? 'on' : ''} ${zone === k ? 'sel' : ''} ${off ? 'off' : ''}`} style={tall ? { minHeight: 180 } : undefined} onClick={() => (off ? show('Sidebars do not show on mobile') : (setZone(k), !on && toggleZone(k)))} aria-pressed={on}>{ZONE_LABEL[k][0]}<small>{on ? (p!.zones[k].skip.mode !== 'any' ? SKIP_LABEL[p!.zones[k].skip.mode] : 'Active') : '+ add'}</small></button>; };
  const z = p?.zones[zone];
  const formats = meta.data?.zoneFormats[zone] || [];
  return (
    <Page title="Placement designer" sub="Choose the website, the page and the exact positions for ads. Set how many ads a page may show and when an ad can be skipped.">
      <Err e={err || sites.error} /><Toast msg={toast} />
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row"><label className="small" htmlFor="ps">Website</label><select id="ps" className="btn" value={site} onChange={(e) => setSite(e.target.value)}>{(sites.data || []).map((s) => <option key={s._id} value={s._id}>{s.kind === 'app' ? '📱 ' : ''}{s.name || s.url}{s.adsEnabled ? '' : ' (ads off)'}</option>)}</select>
          <button className="btn" onClick={() => setAddApp(!addApp)}>+ Add app</button>
          {cur && !isApp && !cur.adsEnabled && <button className="btn p" onClick={() => void enable()}>Enable ads on this site</button>}
          {cur && !isApp && cur.adsEnabled && <button className="btn" onClick={() => void enable()}>Show embed code</button>}
          <span className="small muted">Pages:</span>{(pls.data || []).map((x) => <button key={x.page} className={`chip ${p?.page === x.page ? 'on' : ''}`} onClick={() => openPage(x.page)}>{x.page}</button>)}
          <input className="btn" placeholder={isApp ? 'New screen: /feed, /chats or *' : 'New page: / , /blog/* or *'} aria-label="New page path" onKeyDown={(e) => { if (e.key === 'Enter') openPage((e.target as HTMLInputElement).value.trim() || '/'); }} />
        </div>
        {addApp && <div className="sug"><b>Add an app as an ad property</b> — e.g. SampConnect. Ads are requested by the app’s server, not by the phone.
          <div className="row" style={{ marginTop: 8 }}><input className="btn" aria-label="App name" value={appForm.name} onChange={(e) => setAppForm({ ...appForm, name: e.target.value })} /><input className="btn" aria-label="App website" value={appForm.url} onChange={(e) => setAppForm({ ...appForm, url: e.target.value })} /><OrgSelect value={appForm.organizationId} onChange={(v) => setAppForm({ ...appForm, organizationId: v })} /><button className="btn p" disabled={!appForm.organizationId} onClick={() => void createApp()}>Add app</button></div></div>}
        {appKey && <div className="sug"><b>App added. Copy the app key now — it is shown only once.</b> It goes on the app’s server only (never inside the phone app).<pre className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{`App id (k): ${appKey.trackingKey}\nApp key:    ${appKey.appKey}\nAds:        POST ${appKey.serveUrl}\nEvents:     POST ${appKey.eventsUrl}`}</pre><span className="small">The full API for the app team is in <code>docs/SAMPCONNECT.md</code>.</span> <button className="btn" onClick={() => setAppKey(null)}>Done</button></div>}
        {embed && <div className="sug"><b>Add once to the site’s layout:</b><pre className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{embed.embed}</pre><b>Put a slot where an in-page ad may show:</b><pre className="small">{embed.slot}</pre>{embed.memberSecret && <p className="small"><b>Member secret (shown once — store it on the website’s server only):</b> <code style={{ overflowWrap: 'anywhere' }}>{embed.memberSecret}</code></p>}</div>}
      </div>
      {!site ? <Empty>Add a website in Websites first.</Empty> : !p ? <Empty>Pick a page above, or type a new page path and press Enter.</Empty> : (
        <div className="pdz">
          <div className="card"><div className="row" style={{ justifyContent: 'space-between' }}><b>{cur && (cur.name || cur.url)} · {p.page}</b>
            <span className="row"><span className="small">Max ads on this page</span><button className="btn" aria-label="Fewer ads" onClick={() => setP({ ...p, maxAds: Math.max(1, p.maxAds - 1) })}>−</button><b>{p.maxAds}</b><button className="btn" aria-label="More ads" onClick={() => setP({ ...p, maxAds: Math.min(8, p.maxAds + 1) })}>+</button>
              {!isApp && <><button className={`chip ${dev === 'desk' ? 'on' : ''}`} onClick={() => setDev('desk')}>Desktop</button><button className={`chip ${dev === 'mob' ? 'on' : ''}`} onClick={() => setDev('mob')}>Mobile</button></>}</span></div>
            {used > p.maxAds && <div className="err small">{used} positions are on but the page allows {p.maxAds}. Only the first {p.maxAds} will fill.</div>}
            {isApp ? <div className="pphone"><div className="pbar">SampConnect · {p.page}</div><Z k="app_chat" /><div className="pchat" /><div className="pchat" /><div className="plines" /><Z k="app_feed" /><div className="plines" /><div className="pchat" /><div className="ptabs">Chats · Feed · Stories · Profile</div></div> :
            <div className={`ppage ${dev}`}>
              <Z k="topbar" /><div className="pnav">Site navigation</div><Z k="hbanner" /><div className="phero">Hero section</div><Z k="hero" />
              <div className="pbody"><div className="pside"><Z k="sideL" tall /></div><div><div className="plines" /><Z k="inline1" /><div className="plines" /><Z k="inline2" /><div className="plines" /></div><div className="pside"><Z k="sideR" tall /></div></div>
              <Z k="footer" /><div className="pfoot">Footer</div>
            </div>}
            <div className="row" style={{ marginTop: 10 }}><span className="small muted">{isApp ? 'Full-screen:' : 'On top of the page:'}</span>{(isApp ? ['app_story', 'app_open'] : ['sticky', 'corner', 'popup', 'inter']).map((k) => <button key={k} className={`chip ${p.zones[k] ? 'on' : ''} ${zone === k ? 'sel' : ''}`} onClick={() => { setZone(k); if (!p.zones[k]) toggleZone(k); }}>{ZONE_LABEL[k][0]}</button>)}</div>
          </div>
          <div className="card"><h2>{ZONE_LABEL[zone][0]}</h2><p className="small muted">{ZONE_LABEL[zone][1]}</p>
            {!z ? <button className="btn p" onClick={() => toggleZone(zone)}>Use this position</button> : <>
              <div className="row" style={{ justifyContent: 'space-between', margin: '10px 0' }}><span className="small">Active</span><Switch on={z.enabled} onClick={() => setZ({ enabled: !z.enabled })} label="Position active" /></div>
              <div className="field"><label>Formats (none = all allowed here)</label><Chips options={formats} value={z.formats} onChange={(v) => setZ({ formats: v })} /></div>
              <div className="field"><label>Devices</label><Chips options={['all', 'desktop', 'mobile', 'tablet']} value={z.devices} onChange={(v) => setZ({ devices: v.length ? v : ['all'] })} /></div>
              <div className="field"><label htmlFor="sk">Skip rule</label><select id="sk" value={z.skip.mode} onChange={(e) => setZ({ skip: { ...z.skip, mode: e.target.value } })}>{Object.entries(SKIP_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              {z.skip.mode === 'after' && <div className="field"><label htmlFor="sks">Skip after (seconds): {z.skip.sec}</label><input id="sks" type="range" min={2} max={30} value={z.skip.sec} onChange={(e) => setZ({ skip: { ...z.skip, sec: Number(e.target.value) } })} /></div>}
              {['popup', 'inter', 'corner', 'sticky', 'app_open'].includes(zone) && <div className="field"><label htmlFor="dl">Show after (seconds): {z.delaySec}</label><input id="dl" type="range" min={0} max={60} value={z.delaySec} onChange={(e) => setZ({ delaySec: Number(e.target.value) })} /></div>}
              {(z.skip.mode === 'none' || z.skip.mode === 'full') && <div className="field"><label htmlFor="du">Image ads stay for (seconds): {z.durationSec}</label><input id="du" type="range" min={3} max={60} value={z.durationSec} onChange={(e) => setZ({ durationSec: Number(e.target.value) })} /></div>}
              <div className="field"><label htmlFor="fq">Times per visitor per day (0 = no limit)</label><input id="fq" type="number" min={0} max={20} value={z.freqPerDay} onChange={(e) => setZ({ freqPerDay: Number(e.target.value) })} /></div>
              <div className="row" style={{ justifyContent: 'space-between', margin: '6px 0 12px' }}><span className="small">Show “Ad · Advertiser” label</span><Switch on={z.label} onClick={() => setZ({ label: !z.label })} label="Ad label" /></div>
              <div className="field"><label>House / fallback creatives (fill when nothing is sold)</label><Chips options={(crs.data || []).filter((c) => !formats.length || formats.includes(c.type)).map((c) => c._id)} labels={Object.fromEntries((crs.data || []).map((c) => [c._id, c.name]))} value={z.fallbackCreativeIds} onChange={(v) => setZ({ fallbackCreativeIds: v })} /></div>
              <button className="btn" onClick={() => toggleZone(zone)}>Remove position</button></>}
            <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '16px 0' }} />
            <div className="field"><label htmlFor="bc">Blocked advertiser categories on this page</label><input id="bc" value={p.blockedCategories.join(', ')} onChange={(e) => setP({ ...p, blockedCategories: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} placeholder="alcohol, gambling, competitor_panels" /></div>
            <button className="btn p" onClick={() => void save()}>Save placement</button>
          </div>
        </div>)}
    </Page>
  );
}

// ── Reports ───────────────────────────────────────────────────────────────────
export function AdReports() {
  const today = new Date().toISOString().slice(0, 10), month = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const [r, setR] = useState({ from: month, to: today, advertiserId: '' });
  const advs = useApi<Advertiser[]>('/ads/advertisers');
  const camps = useApi<AdCampaign[]>('/ads/campaigns');
  const sites = useApi<AdSite[]>('/ads/websites');
  const rep = useApi<ReportSet>(`/ads/reports?from=${r.from}&to=${r.to}${r.advertiserId ? `&advertiserId=${r.advertiserId}` : ''}`);
  const t = rep.data?.totals || {};
  const cname = (k: string) => camps.data?.find((c) => c._id === k)?.name || (k === 'house' ? 'House / fallback' : k);
  const sname = (k: string) => sites.data?.find((s) => s._id === k)?.name || sites.data?.find((s) => s._id === k)?.url || k;
  const table = (rows: Row[] | undefined, label: (k: string) => string, head: string) => <table><thead><tr><th>{head}</th><th className="n">Impr.</th><th className="n">Viewable</th><th className="n">Clicks</th><th className="n">CTR</th><th className="n">Completes</th><th className="n">Spend</th></tr></thead><tbody>{(rows || []).map((x) => <tr key={x.key}><td>{label(x.key)}</td><td className="n">{fmt(x.impressions || 0)}</td><td className="n">{fmt(x.views || 0)}</td><td className="n">{fmt(x.clicks || 0)}</td><td className="n">{x.impressions ? ((100 * (x.clicks || 0)) / x.impressions).toFixed(2) + '%' : '—'}</td><td className="n">{fmt(x.completes || 0)}</td><td className="n">{inr(micros(x.spendMicros))}</td></tr>)}</tbody></table>;
  return (
    <Page title="Ad reports" sub="Delivery, viewability, clicks, video completion and spend — by campaign, position, website and day." actions={<><input className="btn" type="date" aria-label="From" value={r.from} onChange={(e) => setR({ ...r, from: e.target.value })} /><input className="btn" type="date" aria-label="To" value={r.to} onChange={(e) => setR({ ...r, to: e.target.value })} /><select className="btn" aria-label="Advertiser" value={r.advertiserId} onChange={(e) => setR({ ...r, advertiserId: e.target.value })}><option value="">All advertisers</option>{(advs.data || []).map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}</select></>}>
      <Err e={rep.error} />
      <Kpis items={[['Impressions', fmt(t.impressions || 0)], ['Viewable', fmt(t.views || 0)], ['Clicks', fmt(t.clicks || 0)], ['CTR', t.impressions ? ((100 * (t.clicks || 0)) / t.impressions).toFixed(2) + '%' : '—'], ['Video: 25 / 50 / 75 %', `${fmt(t.q25 || 0)} / ${fmt(t.q50 || 0)} / ${fmt(t.q75 || 0)}`], ['Completed · skipped', `${fmt(t.completes || 0)} · ${fmt(t.skips || 0)}`], ['Spend', inr(micros(t.spendMicros))]]} />
      <div className="card scroll" style={{ marginBottom: 14 }}><h2>By campaign</h2>{table(rep.data?.byCampaign, cname, 'Campaign')}</div>
      <div className="grid g2"><div className="card scroll"><h2>By position</h2>{table(rep.data?.byZone, (k) => ZONE_LABEL[k]?.[0] || k, 'Position')}</div><div className="card scroll"><h2>By website</h2>{table(rep.data?.byWebsite, sname, 'Website')}</div></div>
      <div className="card scroll" style={{ marginTop: 14 }}><h2>By day</h2>{table(rep.data?.byDay.sort((a, b) => a.key.localeCompare(b.key)), (k) => k, 'Day')}</div>
    </Page>
  );
}

// ── Audiences ────────────────────────────────────────────────────────────────
function SyncStatus() {
  const s = useApi<{ madp: { at: string; imported: number; removed: number } | null; members: number }>('/ads/audiences/sync-status');
  if (!s.data) return null;
  return <b>{fmt(s.data.members)} members · {s.data.madp ? `last MADP sync ${when(s.data.madp.at)} (${fmt(s.data.madp.imported)} updated)` : 'MADP has not synced yet — set it up in Connect apps'}</b>;
}

export function Audiences() {
  const auds = useApi<{ _id: string; name: string; size?: number; reach?: { web: number; email: number; wa: number }; sensitive?: boolean; ownerAdvertiserId?: string; createdAt: string }[]>('/ads/audiences');
  const [toast, show] = useToast();
  return (
    <Page title="Audience builder" sub="Target consented members of Turn2Opinion, MyFrequentRewards and MyHealthOpinions by their profile answers (their SampConnect profiles use the same answers). Counts only — no member data ever reaches an advertiser.">
      <Toast msg={toast} />
      <AudienceBuilder catalogPath="/ads/audiences/catalog" countPath="/ads/audiences/count" optionsPath="/ads/audiences/options" onSave={async (name, query) => { await api('/ads/audiences', { json: { name, query } }); show('Audience saved'); void auds.reload(); }} />
      <div className="card scroll" style={{ marginTop: 16 }}><h2>Saved audiences</h2>
        <table><thead><tr><th>Audience</th><th className="n">Members</th><th className="n">Website</th><th className="n">Email</th><th className="n">WhatsApp</th><th>Saved</th></tr></thead><tbody>{(auds.data || []).map((a) => <tr key={a._id}><td><b>{a.name}</b>{a.sensitive && <> <span className="badge b-warn">Health</span></>}{a.ownerAdvertiserId && <div className="small muted">Saved by a client</div>}</td><td className="n">{fmt(a.size ?? 0)}</td><td className="n">{fmt(a.reach?.web ?? 0)}</td><td className="n">{fmt(a.reach?.email ?? 0)}</td><td className="n">{fmt(a.reach?.wa ?? 0)}</td><td className="small">{when(a.createdAt)}</td></tr>)}</tbody></table>
        {!auds.data?.length && <Empty>No saved audiences yet.</Empty>}
        <p className="small muted">Member profiles are synced from MADP (opaque ids, answers and consent; email/phone only for opted-in channels, stored encrypted). <SyncStatus /> Teen panels, ethnicity, religion and disability are never used.</p>
      </div>
    </Page>
  );
}

// ── Partners ─────────────────────────────────────────────────────────────────
interface Partner { _id: string; name: string; type: string; payout: { model: string; rate: number }; status: string; website?: string; stats: { clicks: number; invalid: number; conversions: number; earnedMicros: number } }
export function Partners() {
  const ps = useApi<Partner[]>('/ads/partners');
  const camps = useApi<AdCampaign[]>('/ads/campaigns');
  const [f, setF] = useState<Record<string, string>>({ type: 'affiliate', model: 'CPA', rate: '45' });
  const [link, setLink] = useState<Record<string, string>>({});
  const [made, setMade] = useState<{ id: string; url: string } | null>(null);
  const [err, setErr] = useState('');
  const [toast, show] = useToast();
  const run = async (fn: () => Promise<unknown>, ok: string) => { setErr(''); try { await fn(); show(ok); void ps.reload(); } catch (e) { setErr(errText(e)); } };
  return (
    <Page title="Partners & affiliates" sub="Publishers add inventory, affiliates and vendors send traffic. Invalid traffic is filtered and never paid; a partner is paused automatically above 40% invalid clicks.">
      <Err e={ps.error || err} /><Toast msg={toast} />
      <div className="card scroll" style={{ marginBottom: 16 }}><table><thead><tr><th>Partner</th><th>Type</th><th>Payout</th><th className="n">Clicks</th><th className="n">Invalid</th><th className="n">Conversions</th><th className="n">Earned</th><th>Status</th><th></th></tr></thead>
        <tbody>{(ps.data || []).map((p) => { const inv = p.stats?.clicks ? Math.round((100 * p.stats.invalid) / p.stats.clicks) : 0; return <tr key={p._id}><td><b>{p.name}</b>{made?.id === p._id && <div className="small" style={{ overflowWrap: 'anywhere' }}>Link: <code>{made.url}</code></div>}
          {p.type !== 'publisher' && link.id === p._id && <div className="row" style={{ marginTop: 6 }}><input className="btn" type="url" placeholder="Destination https://…" aria-label="Destination" onChange={(e) => setLink({ ...link, dest: e.target.value })} /><select className="btn" aria-label="Campaign" onChange={(e) => setLink({ ...link, camp: e.target.value })}><option value="">No campaign</option>{(camps.data || []).map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</select><input className="btn" placeholder="Sub-ID (optional)" aria-label="Sub-ID" onChange={(e) => setLink({ ...link, sub: e.target.value })} /><button className="btn p" onClick={() => void run(async () => { const l = await api<{ url: string }>(`/ads/partners/${p._id}/links`, { json: { destination: link.dest, campaignId: link.camp || undefined, sub: link.sub || undefined } }); setMade({ id: p._id, url: l.url }); }, 'Tracking link created')}>Create</button></div>}</td>
          <td className="small">{p.type}</td><td className="small">{p.payout.model === 'rev_share' ? `${Math.round(p.payout.rate * 100)}% share` : `${p.payout.model} ₹${p.payout.rate}`}</td><td className="n">{fmt(p.stats?.clicks || 0)}</td><td className="n"><span className={`badge ${inv >= 40 ? 'b-bad' : inv >= 20 ? 'b-warn' : 'b-ok'}`}>{inv}%</span></td><td className="n">{fmt(p.stats?.conversions || 0)}</td><td className="n">{inr(micros(p.stats?.earnedMicros))}</td><td><Badge s={tone(p.status)} /></td>
          <td className="n"><span className="row" style={{ justifyContent: 'flex-end' }}><span className="small muted" title="When off, clients see “Partner site P-xxxx” in their proof instead of this partner's domain">Name to clients</span><Switch on={!!(p as { showToClients?: boolean }).showToClients} onClick={() => void run(() => api(`/ads/partners/${p._id}`, { method: 'PATCH', json: { showToClients: !(p as { showToClients?: boolean }).showToClients } }), (p as { showToClients?: boolean }).showToClients ? 'Clients now see a masked name' : 'Clients now see the site name')} label="Show site name to clients" />{p.status !== 'active' ? <button className="btn" onClick={() => void run(() => api(`/ads/partners/${p._id}/status`, { json: { to: 'active' } }), 'Activated')}>Activate</button> : <button className="btn" onClick={() => void run(() => api(`/ads/partners/${p._id}/status`, { json: { to: 'paused' } }), 'Paused')}>Pause</button>}{p.type !== 'publisher' && <button className="btn" onClick={() => setLink({ id: p._id })}>New link</button>}</span></td></tr>; })}</tbody></table>
        {!ps.data?.length && <Empty>No partners yet.</Empty>}</div>
      <div className="grid g2"><div className="card"><h2>Add partner</h2>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
          <div className="field"><label htmlFor="pn">Name</label><input id="pn" onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="field"><label htmlFor="pt">Type</label><select id="pt" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, model: e.target.value === 'publisher' ? 'rev_share' : 'CPA', rate: e.target.value === 'publisher' ? '0.6' : '45' })}><option value="affiliate">Affiliate</option><option value="vendor">Traffic vendor</option><option value="publisher">Publisher</option></select></div>
          <div className="field"><label htmlFor="pm">Payout model</label><select id="pm" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })}>{f.type === 'publisher' ? <option value="rev_share">Revenue share</option> : ['CPA', 'CPL', 'CPC'].map((m) => <option key={m}>{m}</option>)}</select></div>
          <div className="field"><label htmlFor="pr">{f.model === 'rev_share' ? 'Share (0–0.9)' : 'Rate (₹)'}</label><input id="pr" inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></div>
          <div className="field"><label htmlFor="pw">Website</label><input id="pw" type="url" onChange={(e) => setF({ ...f, website: e.target.value })} /></div>
          <div className="field"><label htmlFor="pb">Postback URL (optional)</label><input id="pb" type="url" placeholder="https://partner/pb?cid={click_id}&payout={payout}" onChange={(e) => setF({ ...f, postbackUrl: e.target.value })} /></div>
        </div>
        <button className="btn p" disabled={!f.name} onClick={() => void run(() => api('/ads/partners', { json: { name: f.name, type: f.type, payout: { model: f.model, rate: Number(f.rate) }, website: f.website || undefined, postbackUrl: f.postbackUrl || undefined } }), 'Partner added — activate it when ready')}>Add partner</button></div>
        <div className="card"><h2>How partners connect</h2><p className="small"><b>Affiliates & vendors</b> get tracking links. Add this pixel to the advertiser’s thank-you page to credit conversions:</p><pre className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{`<img src="${location.origin}/api/v1/ads/conv?cid=SB_CLICK&k=SITE_KEY" width="1" height="1" alt="">`}</pre><p className="small muted">Replace SB_CLICK with the sb_click value from the landing-page URL.</p><p className="small"><b>Publishers</b> add their site in Websites, then you enable ads on it with the partner linked — they earn their revenue share on every paid impression.</p></div></div>
    </Page>
  );
}

// ── Self-serve control ───────────────────────────────────────────────────────
interface SSettings { _id: string; approvalMode: string; channels: Record<string, boolean>; zonesOpen: string[]; marginPct: number; freeTrialImpressions: number; dailyCapMicros: number; blockedCategories: string[]; baseCpm: number; emailRate?: number; waRate?: number; scRate?: number; audienceNames?: Record<string, string>; seller?: { name?: string; gstin?: string; address?: string; email?: string; sac?: string } }
export function SelfServe() {
  const st = useApi<SSettings>('/ads/selfserve/settings');
  const q = useApi<{ campaigns: AdCampaign[]; creatives: Creative[] }>('/ads/selfserve/queue');
  const advs = useApi<Advertiser[]>('/ads/advertisers');
  const meta = useApi<Meta>('/ads/meta');
  const [s, setS] = useState<SSettings | null>(null);
  const [err, setErr] = useState('');
  const [toast, show] = useToast();
  useEffect(() => { if (st.data) setS(st.data); }, [st.data]);
  const adv = (id: string) => advs.data?.find((a) => a._id === id)?.name || '—';
  const act = async (fn: () => Promise<unknown>, ok: string) => { setErr(''); try { await fn(); show(ok); void q.reload(); } catch (e) { setErr(errText(e)); } };
  const clientCpm = useMemo(() => (s ? Math.round(s.baseCpm * (1 + s.marginPct / 100)) : 0), [s]);
  return (
    <Page title="Self-serve control" sub="What clients can do by themselves in their portal: channels, positions, prices, limits and approvals.">
      <Err e={err || st.error} /><Toast msg={toast} />
      <div className="card scroll" style={{ marginBottom: 16 }}><h2>Approval queue</h2>
        <table style={{ marginTop: 8 }}><thead><tr><th>Item</th><th>Client</th><th>Details</th><th></th></tr></thead><tbody>
          {(q.data?.creatives || []).map((c) => <tr key={c._id}><td><b>{c.name}</b><div className="small muted">Creative · {c.type}</div></td><td>{adv(c.advertiserId)}</td><td>{c.assetUrl && (c.type === 'video' ? <video src={c.assetUrl} muted style={{ width: 160 }} /> : <img src={c.assetUrl} alt={c.name} style={{ width: 160, borderRadius: 8 }} />)}</td><td className="n"><span className="row" style={{ justifyContent: 'flex-end' }}><button className="btn p" onClick={() => void act(() => api(`/ads/creatives/${c._id}/review`, { json: { decision: 'approved' } }), 'Creative approved')}>Approve</button><button className="btn" onClick={() => { const r = window.prompt('Reason shown to the client'); if (r) void act(() => api(`/ads/creatives/${c._id}/review`, { json: { decision: 'rejected', reason: r } }), 'Creative rejected'); }}>Reject</button></span></td></tr>)}
          {(q.data?.campaigns || []).map((c) => <tr key={c._id}><td><b>{c.name}</b><div className="small muted">Ad · {c.model === 'House' ? 'Free' : `${c.model} ₹${c.rate}`}</div></td><td>{adv(c.advertiserId)}</td><td className="small">{c.channels.join(', ')}{c.budgetMicros ? ` · ${inr(micros(c.budgetMicros))}` : ''}</td><td className="n"><span className="row" style={{ justifyContent: 'flex-end' }}><button className="btn p" onClick={() => void act(() => api(`/ads/campaigns/${c._id}/status`, { json: { to: 'live' } }), 'Ad approved and live')}>Approve</button><button className="btn" onClick={() => { const r = window.prompt('Reason shown to the client'); if (r) void act(() => api(`/ads/campaigns/${c._id}/status`, { json: { to: 'rejected', reason: r } }), 'Ad rejected'); }}>Reject</button></span></td></tr>)}
        </tbody></table>{!q.data?.creatives.length && !q.data?.campaigns.length && <Empty>Nothing waiting.</Empty>}</div>
      {s && <div className="grid g2">
        <div className="card"><h2>Approvals & channels</h2>
          <div className="field" style={{ marginTop: 12 }}><label htmlFor="am">Approval rule</label><select id="am" value={s.approvalMode} onChange={(e) => setS({ ...s, approvalMode: e.target.value })}><option value="manual">Review every ad</option><option value="trusted">Auto-approve trusted clients</option><option value="auto">Auto-approve everyone</option></select><span className="small muted">Brand-safety blocks and the ad label always apply.</span></div>
          {Object.entries({ site: 'Our websites & tools', trial: 'Free trial on unsold space', member: 'Member audiences', wa: 'WhatsApp to opted-in members', sc: 'SampConnect sponsored messages', own_social: 'Client’s own social pages', paid_social: 'Paid social (client’s ad account)' }).map(([k, l]) => <div key={k} className="row" style={{ justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--line)' }}><span className="small">{l}</span><Switch on={s.channels?.[k] !== false} onClick={() => setS({ ...s, channels: { ...s.channels, [k]: !(s.channels?.[k] !== false) } })} label={l} /></div>)}
        </div>
        <div className="card"><h2>Positions, prices & limits</h2>
          <div className="field" style={{ marginTop: 12 }}><label>Positions clients can buy</label><Chips options={meta.data?.zones || []} labels={Object.fromEntries(Object.entries(ZONE_LABEL).map(([k, v]) => [k, v[0]]))} value={s.zonesOpen} onChange={(v) => setS({ ...s, zonesOpen: v })} /></div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
            <div className="field"><label htmlFor="bcpm">Base CPM (₹)</label><input id="bcpm" inputMode="decimal" value={s.baseCpm} onChange={(e) => setS({ ...s, baseCpm: Number(e.target.value) })} /></div>
            <div className="field"><label htmlFor="erate">Price per email sent (₹)</label><input id="erate" inputMode="decimal" value={s.emailRate ?? 0.3} onChange={(e) => setS({ ...s, emailRate: Number(e.target.value) })} /></div>
            <h3 style={{ marginTop: 14 }}>Audience names clients see</h3><p className="small muted">Clients never see our panel names. Change these neutral names if you like.</p>
            {([['t2o', 'Turn2Opinion + MFR', 'Consumer & Professional Audience'], ['mfr', 'MFR only', 'Rewards Audience'], ['mhoh', 'MHO doctors & HCPs', 'Healthcare Professional Audience'], ['scnet', 'SampConnect network', 'Community Audience']] as const).map(([k, internal, def]) => <div key={k} className="field"><label htmlFor={`an-${k}`}>{internal}</label><input id={`an-${k}`} placeholder={def} value={s.audienceNames?.[k] || ''} onChange={(e) => setS({ ...s, audienceNames: { ...(s.audienceNames || {}), [k]: e.target.value } })} /></div>)}
            <div className="field"><label htmlFor="srate">Price per SampConnect message (₹)</label><input id="srate" inputMode="decimal" value={s.scRate ?? 0.1} onChange={(e) => setS({ ...s, scRate: Number(e.target.value) })} /></div>
            <div className="field"><label htmlFor="wrate">Price per WhatsApp message (₹)</label><input id="wrate" inputMode="decimal" value={s.waRate ?? 1.2} onChange={(e) => setS({ ...s, waRate: Number(e.target.value) })} /><span className="small muted">Meta bills each marketing message by country — check Meta’s current India rate and keep a margin.</span></div>
            <div className="field"><label htmlFor="mg">Your margin %</label><input id="mg" inputMode="numeric" value={s.marginPct} onChange={(e) => setS({ ...s, marginPct: Number(e.target.value) })} /></div>
            <div className="field"><label htmlFor="ft">Free trial impressions</label><input id="ft" inputMode="numeric" value={s.freeTrialImpressions} onChange={(e) => setS({ ...s, freeTrialImpressions: Number(e.target.value) })} /></div>
            <div className="field"><label htmlFor="dc">Daily spend cap (₹)</label><input id="dc" inputMode="numeric" value={micros(s.dailyCapMicros)} onChange={(e) => setS({ ...s, dailyCapMicros: Number(e.target.value) * 1e6 })} /></div>
          </div>
          <div className="sug">Clients see one price: <b>₹{clientCpm} per 1,000 views</b>.</div>
          <div className="field" style={{ marginTop: 10 }}><label htmlFor="bl">Blocked categories</label><input id="bl" value={s.blockedCategories.join(', ')} onChange={(e) => setS({ ...s, blockedCategories: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></div>
          <button className="btn p" onClick={() => void act(() => api('/ads/selfserve/settings', { method: 'PUT', json: { approvalMode: s.approvalMode, channels: s.channels, zonesOpen: s.zonesOpen, marginPct: s.marginPct, freeTrialImpressions: s.freeTrialImpressions, dailyCap: micros(s.dailyCapMicros), blockedCategories: s.blockedCategories, baseCpm: s.baseCpm, emailRate: s.emailRate ?? 0.3, waRate: s.waRate ?? 1.2, scRate: s.scRate ?? 0.1, audienceNames: Object.fromEntries(Object.entries(s.audienceNames || {}).filter(([, v]) => v && v.trim().length > 1)) } }), 'Settings saved')}>Save settings</button>
          <p className="small muted" style={{ marginTop: 8 }}>Online wallet top-ups need a Razorpay account; until then, record payments in Advertisers & billing.</p>
        </div>
      </div>}
    </Page>
  );
}
