// Client (advertiser) portal: what an advertiser sees after signing in with SampGuard.
// Only their own data, self-serve ads (free and paid), audience counts (never member data),
// proof of delivery, reports, wallet and invoices.
import { useEffect, useState } from 'react';
import { api, download } from '../api';
import { Logo, SkinPicker, Splash } from '../shell';
import { useApi } from '../hooks';
import { Badge, Empty, Err, InfoTip, errText, fmt, when } from '../ui';
import { Security } from './Security';
import { usingLocal } from '../auth';
import { AudienceBuilder, Chips, Kpis, ZONE_LABEL, inr, micros, type ReportSet } from '../ads/shared';

interface MyAdv { _id: string; name: string; plan: string; status: string; walletRupees: number; freeTrialLeft?: number; role: string }
interface Summary { advertiser: { name: string; walletRupees: number; freeTrialLeft?: number; plan: string }; campaigns: { _id: string; name: string; model: string; status: string; pauseReason?: string; rejectReason?: string; delivered?: { impressions: number; clicks: number; completes: number }; spentRupees: number; budgetRupees: number; channels: string[]; source: string }[]; creatives: { _id: string; name: string; type: string; status: string; rejectReason?: string; assetUrl?: string }[] }
interface PSettings { channels: Record<string, boolean>; zonesOpen: string[]; cpm: number; freeTrialImpressions: number; dailyCapRupees: number }
const tone = (s: string) => ({ live: 'active', pending_review: 'approval', pending: 'approval', approved: 'active', rejected: 'failed', ended: 'completed' } as Record<string, string>)[s] || s;
const statusText = (s: string) => ({ pending_review: 'In review', pending: 'In review', live: 'Live' } as Record<string, string>)[s] || s.replace('_', ' ');
const toDataUrl = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });

export default function Portal({ name, onSignOut }: { name?: string; onSignOut: () => void }) {
  const [pwOpen, setPwOpen] = useState(() => new URLSearchParams(window.location.search).has('security'));
  const me = useApi<MyAdv[]>('/portal/me');
  const [adv, setAdv] = useState('');
  const [tab, setTab] = useState(() => (new URLSearchParams(location.search).has('social_pick') || new URLSearchParams(location.search).has('social_error') ? 'social' : 'over'));
  useEffect(() => { if (!adv && me.data?.length) setAdv(me.data[0]._id); }, [me.data, adv]);
  const a = me.data?.find((x) => x._id === adv);
  return (
    <div className="portal">
      <Splash /><header className="ptop"><div className="row"><Logo size={40} /><div><b>{a?.name || 'Advertiser portal'}</b><div className="small" style={{ opacity: 0.85 }}>SampBuzz advertiser portal{name ? ` · ${name}` : ''}</div></div></div>
        <div className="row">{(me.data?.length || 0) > 1 && <select className="btn" aria-label="Advertiser" value={adv} onChange={(e) => setAdv(e.target.value)}>{me.data!.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</select>}<span className="me"><SkinPicker /></span>{usingLocal() && <button className="btn" onClick={() => setPwOpen(true)}>Security</button>}<button className="btn" onClick={onSignOut}>Sign out</button></div></header>{pwOpen && <Security onClose={() => setPwOpen(false)} />}
      <main>
        <Err e={me.error} />
        {!adv ? <Empty>Loading your account…</Empty> : <>
          <div className="row" style={{ marginBottom: 16 }}>{[['over', 'Overview'], ['create', 'Create ad'], ['aud', 'Audience check'], ['social', 'My social pages'], ['proof', 'Proof of ads'], ['rep', 'Reports'], ['wallet', 'Wallet & invoices']].map(([k, l]) => <button key={k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}<InfoTip k={`pt:${tab}`} label="this tab" /></div>
          {tab === 'over' && <Overview adv={adv} />}
          {tab === 'create' && <CreateAd adv={adv} viewer={a?.role === 'viewer'} done={() => setTab('over')} />}
          {tab === 'aud' && <AudienceBuilder client catalogPath="/portal/catalog" countPath={`/portal/${adv}/audiences/count`} optionsPath="/portal/options" onSave={a?.role === 'viewer' ? undefined : async (n, query) => { await api(`/portal/${adv}/audiences`, { json: { name: n, query } }); }} />}
          {tab === 'social' && <SocialPages adv={adv} viewer={a?.role === 'viewer'} />}
          {tab === 'proof' && <Proof adv={adv} />}
          {tab === 'rep' && <Reports adv={adv} />}
          {tab === 'wallet' && <Wallet adv={adv} />}
        </>}
      </main>
    </div>
  );
}

function Overview({ adv }: { adv: string }) {
  const s = useApi<Summary>(`/portal/${adv}/summary`);
  if (!s.data) return <Err e={s.error} />;
  const imp = s.data.campaigns.reduce((x, c) => x + (c.delivered?.impressions || 0), 0), clk = s.data.campaigns.reduce((x, c) => x + (c.delivered?.clicks || 0), 0), sp = s.data.campaigns.reduce((x, c) => x + c.spentRupees, 0);
  return <>
    <Kpis items={[['Impressions', fmt(imp)], ['Clicks', fmt(clk)], ['Spend', inr(sp)], ['Wallet balance', inr(s.data.advertiser.walletRupees)], ['Free trial left', fmt(s.data.advertiser.freeTrialLeft || 0) + ' views']]} />
    <div className="card scroll" style={{ marginBottom: 14 }}><h2>My ads</h2><table style={{ marginTop: 8 }}><thead><tr><th>Ad</th><th>Where</th><th className="n">Impressions</th><th className="n">Clicks</th><th className="n">Spent</th><th>Status</th></tr></thead><tbody>{s.data.campaigns.map((c) => <tr key={c._id}><td><b>{c.name}</b><div className="small muted">{c.model === 'House' ? 'Free' : c.model}{c.source === 'self_serve' ? ' · created by you' : ''}</div>{c.rejectReason && <div className="small" style={{ color: 'var(--bad)' }}>{c.rejectReason}</div>}</td><td className="small">{c.channels.join(', ')}</td><td className="n">{fmt(c.delivered?.impressions || 0)}</td><td className="n">{fmt(c.delivered?.clicks || 0)}</td><td className="n">{inr(c.spentRupees)}</td><td><Badge s={tone(c.status)} /><div className="small muted">{statusText(c.status)}{c.pauseReason === 'wallet_empty' ? ' · add money to resume' : ''}</div></td></tr>)}</tbody></table>{!s.data.campaigns.length && <Empty>No ads yet — create your first one.</Empty>}</div>
    <div className="card"><h2>My creatives</h2><div className="media" style={{ marginTop: 10 }}>{s.data.creatives.map((c) => <div key={c._id} className="mt"><div className="im">{c.assetUrl ? (c.type === 'video' ? <video src={c.assetUrl} muted controls style={{ width: '100%' }} /> : <img src={c.assetUrl} alt={c.name} style={{ objectFit: 'contain', background: '#fff' }} />) : c.type}</div><div className="m"><b>{c.name}</b><div><Badge s={tone(c.status)} /></div>{c.rejectReason && <div className="small" style={{ color: 'var(--bad)' }}>{c.rejectReason}</div>}</div></div>)}</div>{!s.data.creatives.length && <Empty>No creatives yet.</Empty>}</div>
  </>;
}

function CreateAd({ adv, viewer, done }: { adv: string; viewer: boolean; done: () => void }) {
  const st = useApi<PSettings>(`/portal/${adv}/settings`);
  const sum = useApi<Summary>(`/portal/${adv}/summary`);
  const auds = useApi<{ _id: string; name: string; total: number | null }[]>(`/portal/${adv}/audiences`);
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ type: 'paid', channels: ['site'] as string[], name: '', crName: '', headline: '', cta: 'Learn more', clickUrl: '', crType: 'image', dataUrl: '', creativeIds: [] as string[], zones: [] as string[], audienceId: '', budget: 5000, days: 14, socialAccountIds: [] as string[], caption: '', psBudget: 1000, psCountry: 'IN', psAgeMin: 18, psAgeMax: 65, psGender: 'all' });
  const social = useApi<SocialAcc[]>(`/portal/${adv}/social`);
  const [err, setErr] = useState('');
  const [res, setRes] = useState<{ status: string; note?: string } | null>(null);
  if (viewer) return <Empty>Your access is view-only. Ask the account owner to create ads.</Empty>;
  if (!st.data) return <Err e={st.error} />;
  const ch = st.data.channels, free = [['trial', `Free trial · ${fmt(st.data.freeTrialImpressions)} views on unsold space`], ['own_social', 'Post on my own social pages']], paid = [['site', 'Our websites & tools'], ['member', 'Member audience (website & email)'], ['wa', 'WhatsApp to opted-in members'], ['sc', 'In-app message (community app)'], ['paid_social', 'Paid social (my own ad account)']];
  const opts = (f.type === 'free' ? free : paid).filter(([k]) => ch[k] !== false);
  const est = Math.floor((f.budget / st.data.cpm) * 1000);
  const upload = async () => {
    if (!f.dataUrl) return f.creativeIds.length > 0;
    const cr = await api<{ _id: string; status: string }>(`/portal/${adv}/creatives`, { json: { name: f.crName || f.name || 'My ad', type: f.crType, dataUrl: f.dataUrl, headline: f.headline || undefined, cta: f.cta || undefined, clickUrl: f.clickUrl || undefined } });
    setF((p) => ({ ...p, creativeIds: [...p.creativeIds, cr._id], dataUrl: '' }));
    return cr._id;
  };
  const submit = async () => {
    setErr('');
    try {
      const newId = await upload();
      const ids = typeof newId === 'string' ? [...f.creativeIds, newId] : f.creativeIds;
      if (!ids.length) throw new Error('Add a creative');
      const r = await api<{ status: string; note?: string }>(`/portal/${adv}/campaigns`, { json: { name: f.name, type: f.type, channels: f.channels, creativeIds: ids, zones: f.zones, audienceId: f.audienceId || undefined, budget: f.type === 'paid' ? f.budget : 0, days: f.days, ...(f.channels.includes('own_social') ? { socialAccountIds: f.socialAccountIds, caption: f.caption || undefined } : {}), ...(f.channels.includes('paid_social') ? { paidSocial: { dailyBudget: Number(f.psBudget), countries: [f.psCountry], ageMin: Number(f.psAgeMin), ageMax: Number(f.psAgeMax), genders: f.psGender } } : {}) } });
      setRes(r);
    } catch (e) { setErr(e instanceof Error && !(e as { body?: unknown }).body ? e.message : errText(e)); }
  };
  if (res) return <div className="card"><h2>{res.status === 'live' ? 'Your ad is live 🎉' : 'Submitted for review'}</h2><p>{res.status === 'live' ? 'It is running now.' : 'Our team reviews every ad, usually within a few hours. You’ll see the status on the Overview tab.'}</p>{res.note && <div className="sug">{res.note}</div>}<button className="btn p" style={{ marginTop: 12 }} onClick={done}>Go to overview</button></div>;
  const steps = ['Free or paid', 'Your ad', 'Where & who', 'Budget', 'Review'];
  return (
    <div className="card">
      <div className="row" style={{ marginBottom: 14 }}>{steps.map((s, i) => <span key={s} className={`badge ${i === step ? '' : i < step ? 'b-ok' : 'b-mute'}`}>{i + 1}. {s}</span>)}</div>
      <Err e={err} />
      {step === 0 && <><div className="row" style={{ marginBottom: 12 }}>{[['free', 'Free'], ['paid', 'Paid']].map(([k, l]) => <button key={k} className={`chip ${f.type === k ? 'on' : ''}`} onClick={() => setF({ ...f, type: k, channels: [k === 'free' ? 'trial' : 'site'] })}>{l}</button>)}</div>
        <div className="field"><label>Where should it run?</label><Chips options={opts.map((o) => o[0])} labels={Object.fromEntries(opts)} value={f.channels} onChange={(v) => setF({ ...f, channels: v })} /></div>
        {f.type === 'free' && (sum.data?.advertiser.freeTrialLeft || 0) <= 0 && f.channels.includes('trial') && <div className="err small">Your free trial has been used.</div>}</>}
      {step === 1 && <div className="grid g2"><div>
        <div className="field"><label htmlFor="pn">Ad name</label><input id="pn" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Republic Day sale" /></div>
        <div className="field"><label htmlFor="ph">Headline</label><input id="ph" maxLength={90} value={f.headline} onChange={(e) => setF({ ...f, headline: e.target.value })} /></div>
        <div className="field"><label htmlFor="pc">Button</label><select id="pc" value={f.cta} onChange={(e) => setF({ ...f, cta: e.target.value })}>{['Learn more', 'Shop now', 'Sign up', 'Book now', 'Join study'].map((x) => <option key={x}>{x}</option>)}</select></div>
        <div className="field"><label htmlFor="pu">Link (where a click goes)</label><input id="pu" type="url" value={f.clickUrl} onChange={(e) => setF({ ...f, clickUrl: e.target.value })} placeholder="https://" /></div>
        <label className="btn">Upload image or video<input type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,video/mp4" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; if (file.size > 8 * 1024 * 1024) return setErr('The file is larger than 8 MB'); setF({ ...f, dataUrl: await toDataUrl(file), crType: file.type.startsWith('video') ? 'video' : 'image', crName: file.name }); }} /></label>
        {!!sum.data?.creatives.filter((c) => c.status !== 'rejected').length && <div className="field" style={{ marginTop: 12 }}><label>…or use an existing creative</label><Chips options={sum.data.creatives.filter((c) => c.status !== 'rejected').map((c) => c._id)} labels={Object.fromEntries(sum.data.creatives.map((c) => [c._id, `${c.name} (${statusText(c.status)})`]))} value={f.creativeIds} onChange={(v) => setF({ ...f, creativeIds: v })} /></div>}
        <p className="small muted">The “Ad” label is added automatically.</p></div>
        <div><small className="muted">Preview</small><div className="pprev">{f.dataUrl ? (f.crType === 'video' ? <video src={f.dataUrl} muted autoPlay loop playsInline style={{ width: '100%' }} /> : <img src={f.dataUrl} alt="Your ad" style={{ width: '100%' }} />) : <div className="pprev-ph"><b>{f.headline || 'Your headline'}</b><span className="btn">{f.cta}</span></div>}</div></div></div>}
      {step === 2 && <>
        {(f.channels.includes('site') || f.channels.includes('trial')) && <div className="field"><label>Positions (none = any open position)</label><Chips options={st.data.zonesOpen} labels={Object.fromEntries(Object.entries(ZONE_LABEL).map(([k, v]) => [k, v[0]]))} value={f.zones} onChange={(v) => setF({ ...f, zones: v })} /></div>}
        {(f.channels.includes('member') || f.channels.includes('wa') || f.channels.includes('sc')) && <div className="field"><label htmlFor="pa">Member audience</label><select id="pa" value={f.audienceId} onChange={(e) => setF({ ...f, audienceId: e.target.value })}><option value="">Choose one of your saved audiences…</option>{(auds.data || []).map((x) => <option key={x._id} value={x._id}>{x.name}{x.total != null ? ` · about ${fmt(x.total)} members` : ''}</option>)}</select><span className="small muted">Build one in “Audience check”. You see counts only — never names, numbers or emails.</span></div>}
        {f.channels.includes('own_social') && (social.data?.filter((x) => x.status === 'connected').length ? <div className="field"><label>Post on these pages (none = all)</label><Chips options={social.data!.filter((x) => x.status === 'connected').map((x) => x._id)} labels={Object.fromEntries(social.data!.map((x) => [x._id, `${PLAT[x.platform] || x.platform} · ${x.name}`]))} value={f.socialAccountIds} onChange={(v) => setF({ ...f, socialAccountIds: v })} />
          <label htmlFor="cap" style={{ marginTop: 8 }}>Post text</label><textarea id="cap" rows={3} maxLength={2000} value={f.caption} onChange={(e) => setF({ ...f, caption: e.target.value })} placeholder="Defaults to your ad's headline. The link is added automatically." /></div>
          : <div className="err small">Connect your pages first in “My social pages”.</div>)}
        {f.channels.includes('paid_social') && <div className="field"><label>Facebook & Instagram ads</label><div className="row"><label className="small" htmlFor="psb2">Daily ₹</label><input id="psb2" className="btn" style={{ width: 110 }} inputMode="numeric" value={f.psBudget} onChange={(e) => setF({ ...f, psBudget: Number(e.target.value) || 0 })} />
          <select className="btn" aria-label="Country" value={f.psCountry} onChange={(e) => setF({ ...f, psCountry: e.target.value })}>{['IN', 'US', 'GB', 'AE', 'SG', 'CA', 'AU'].map((x) => <option key={x}>{x}</option>)}</select>
          <label className="small" htmlFor="pag">Age</label><input id="pag" className="btn" style={{ width: 70 }} type="number" min={18} max={65} value={f.psAgeMin} onChange={(e) => setF({ ...f, psAgeMin: Number(e.target.value) })} /><span>–</span><input aria-label="Age to" className="btn" style={{ width: 70 }} type="number" min={18} max={65} value={f.psAgeMax} onChange={(e) => setF({ ...f, psAgeMax: Number(e.target.value) })} />
          <select className="btn" aria-label="Gender" value={f.psGender} onChange={(e) => setF({ ...f, psGender: e.target.value })}><option value="all">All genders</option><option value="female">Women</option><option value="male">Men</option></select></div>
          <span className="small muted">Runs from our ad account after approval. Platform spend plus our fee is taken from your wallet daily.</span></div>}
      </>}
      {step === 3 && (f.type === 'free' ? <div className="sug">Free: {f.channels.includes('trial') ? `up to ${fmt(st.data.freeTrialImpressions)} views on unsold space. ` : ''}{f.channels.includes('own_social') ? 'Posting on your own pages costs nothing.' : ''}</div> : <>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}><div className="field"><label htmlFor="pb">Budget (₹)</label><input id="pb" inputMode="numeric" value={f.budget} onChange={(e) => setF({ ...f, budget: Number(e.target.value) })} /></div><div className="field"><label htmlFor="pd">Days</label><input id="pd" type="number" min={1} max={365} value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) })} /></div></div>
        <Kpis items={[['Price per 1,000 views', `₹${st.data.cpm}`], ['Estimated views', fmt(est)], ['Wallet balance', inr(sum.data?.advertiser.walletRupees)]]} />
        {(sum.data?.advertiser.walletRupees || 0) < f.budget && <div className="err small">Your wallet has less than this budget. Add money in “Wallet & invoices” first.</div>}
        {f.channels.includes('wa') && <p className="small muted">WhatsApp is charged per delivered message at Meta’s rate plus a service fee.</p>}</>)}
      {step === 4 && <div className="sug"><b>{f.name || 'Untitled'}</b> · {f.type === 'free' ? 'Free' : `${inr(f.budget)} over ${f.days} days`}<br />Channels: {f.channels.join(', ')}{f.zones.length ? ` · positions: ${f.zones.map((z) => ZONE_LABEL[z]?.[0]).join(', ')}` : ''}{f.audienceId ? ' · member audience' : ''}</div>}
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
        {step < 4 ? <button className="btn p" onClick={() => { if (step === 0 && !f.channels.length) return setErr('Choose where the ad should run'); if (step === 1 && (!f.name || (!f.dataUrl && !f.creativeIds.length))) return setErr('Give the ad a name and add a creative'); setErr(''); setStep(step + 1); }}>Next</button> : <button className="btn p" onClick={() => void submit()}>Submit</button>}
      </div>
    </div>
  );
}

type SocialAcc = { _id: string; platform: string; name: string; url?: string; status: string; lastError?: string };
const PLAT: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn' };
// The client connects their own pages with Facebook/LinkedIn's official sign-in; we only see page names.
function SocialPages({ adv, viewer }: { adv: string; viewer: boolean }) {
  const list = useApi<SocialAcc[]>(`/portal/${adv}/social`);
  const posts = useApi<{ platform: string; status: string; url?: string; error?: string; postedAt?: string }[]>(`/portal/${adv}/posts`);
  const params = new URLSearchParams(location.search);
  const [pickState, setPickState] = useState(params.get('social_pick'));
  const [err, setErr] = useState(params.get('social_error') ? 'The connection was cancelled or expired. Please try again.' : '');
  const found = useApi<{ provider: string; accounts: { platform: string; externalId: string; name: string }[] }>(pickState ? `/portal/${adv}/social/pick/${pickState}` : null);
  const [chosen, setChosen] = useState<string[]>([]);
  const connect = async (platform: string) => { setErr(''); try { const r = await api<{ url: string }>(`/portal/${adv}/social/connect`, { json: { platform } }); window.location.assign(r.url); } catch (e) { setErr(errText(e)); } };
  const save = async () => { setErr(''); try { await api(`/portal/${adv}/social/pick/${pickState}`, { json: { externalIds: chosen } }); setPickState(null); history.replaceState(null, '', '/'); void list.reload(); } catch (e) { setErr(errText(e)); } };
  const remove = async (id: string) => { await api(`/portal/${adv}/social/${id}`, { method: 'DELETE' }); void list.reload(); };
  return <div className="grid g2">
    <div className="card"><h2>My social pages</h2><p className="small muted">Connect your own Facebook, Instagram or LinkedIn pages. Approved “post on my own pages” ads are published there for free. We never see your password.</p>
      <Err e={err || list.error} />
      {pickState && found.data && <div className="sug"><b>Choose the pages to connect</b><Chips options={found.data.accounts.map((x) => x.externalId)} labels={Object.fromEntries(found.data.accounts.map((x) => [x.externalId, `${PLAT[x.platform] || x.platform} · ${x.name}`]))} value={chosen} onChange={setChosen} /><button className="btn p" style={{ marginTop: 8 }} disabled={!chosen.length} onClick={() => void save()}>Connect {chosen.length || ''} page{chosen.length === 1 ? '' : 's'}</button></div>}
      {!viewer && <div className="row" style={{ margin: '10px 0' }}><button className="btn p" onClick={() => void connect('meta')}>Connect Facebook & Instagram</button><button className="btn" onClick={() => void connect('linkedin')}>Connect LinkedIn</button></div>}
      <div className="scroll"><table className="small"><tbody>{(list.data || []).map((x) => <tr key={x._id}><td><b>{PLAT[x.platform]}</b></td><td>{x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer">{x.name}</a> : x.name}</td><td><span className={`badge ${x.status === 'connected' ? 'b-ok' : 'b-bad'}`}>{x.status === 'connected' ? 'Connected' : 'Connect again'}</span></td><td className="n">{!viewer && <button className="btn" onClick={() => void remove(x._id)}>Remove</button>}</td></tr>)}</tbody></table></div>
      {!list.data?.length && !pickState && <Empty>No pages connected yet.</Empty>}
    </div>
    <div className="card scroll"><h2>Posts made for you</h2><table className="small" style={{ marginTop: 8 }}><thead><tr><th>When</th><th>Page</th><th>Status</th><th>Link</th></tr></thead><tbody>{(posts.data || []).map((p, i) => <tr key={i}><td>{when(p.postedAt)}</td><td>{PLAT[p.platform] || p.platform}</td><td><span className={`badge ${p.status === 'posted' ? 'b-ok' : p.status === 'failed' ? 'b-bad' : 'b-warn'}`}>{p.status === 'posted' ? 'Posted' : p.status === 'failed' ? 'Failed' : 'Waiting'}</span>{p.error && <div className="muted">{p.error}</div>}</td><td>{p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer">Open</a> : '—'}</td></tr>)}</tbody></table>{!posts.data?.length && <Empty>No posts yet. Create an ad with “Post on my own social pages”.</Empty>}</div>
  </div>;
}

function Proof({ adv }: { adv: string }) {
  const p = useApi<{ day: string; website?: string; path?: string; zone: string; lastServedAt?: string; impressions: number }[]>(`/portal/${adv}/proof`);
  return <div className="card scroll"><div className="row" style={{ justifyContent: 'space-between' }}><h2>Proof of ads</h2><button className="btn p" onClick={() => void download(`/portal/${adv}/proof.pdf`, 'proof-of-ads.pdf')}>Download proof PDF (30 days)</button></div><p className="small muted">Where your ads were shown: website, page, position and the last time served. The PDF adds your creative, delivery totals, messages and social posts.</p><table style={{ marginTop: 8 }}><thead><tr><th>Day</th><th>Website</th><th>Page</th><th>Position</th><th className="n">Impressions</th><th>Last shown</th></tr></thead><tbody>{(p.data || []).map((r, i) => <tr key={i}><td>{r.day}</td><td>{r.website}</td><td className="small">{r.path}</td><td>{ZONE_LABEL[r.zone]?.[0] || r.zone}</td><td className="n">{fmt(r.impressions)}</td><td className="small">{when(r.lastServedAt)}</td></tr>)}</tbody></table>{!p.data?.length && <Empty>Your ads have not been shown yet.</Empty>}</div>;
}

function Reports({ adv }: { adv: string }) {
  const r = useApi<ReportSet>(`/portal/${adv}/reports`);
  const t = r.data?.totals || {};
  return <><Kpis items={[['Impressions', fmt(t.impressions || 0)], ['Viewable', fmt(t.views || 0)], ['Clicks', fmt(t.clicks || 0)], ['CTR', t.impressions ? ((100 * (t.clicks || 0)) / t.impressions).toFixed(2) + '%' : '—'], ['Video completed', fmt(t.completes || 0)], ['Spend', inr(micros(t.spendMicros))]]} />
    <div className="card scroll"><h2>By day</h2><table style={{ marginTop: 8 }}><thead><tr><th>Day</th><th className="n">Impressions</th><th className="n">Clicks</th><th className="n">Spend</th></tr></thead><tbody>{(r.data?.byDay || []).sort((a, b) => a.key.localeCompare(b.key)).map((x) => <tr key={x.key}><td>{x.key}</td><td className="n">{fmt(x.impressions || 0)}</td><td className="n">{fmt(x.clicks || 0)}</td><td className="n">{inr(micros(x.spendMicros))}</td></tr>)}</tbody></table>{!r.data?.byDay.length && <Empty>No results yet.</Empty>}</div></>;
}

type RzpOrder = { keyId: string; orderId: string; amountPaise: number; currency: string; name: string; description: string; prefill: { name?: string; email?: string } };
type RzpResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => { open: () => void; on: (e: string, f: (r: { error?: { description?: string } }) => void) => void } } }
const loadRzp = () => new Promise<void>((ok, bad) => { if (window.Razorpay) return ok(); const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = () => ok(); s.onerror = () => bad(new Error('Could not load Razorpay')); document.head.appendChild(s); });
// Razorpay Standard Checkout: the server creates the order; the wallet is credited only after the server verifies the signature.
function AddMoney({ adv, onPaid }: { adv: string; onPaid: () => void }) {
  const cfg = useApi<{ enabled: boolean; test: boolean; minRupees: number; maxRupees: number }>(`/portal/${adv}/pay/config`);
  const [amt, setAmt] = useState(5000);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!cfg.data?.enabled) return <p className="small muted">To add money, pay by bank transfer and share the reference with your account manager.</p>;
  const pay = async () => {
    setMsg(''); setBusy(true);
    try {
      await loadRzp();
      const o = await api<RzpOrder>(`/portal/${adv}/pay/order`, { json: { amount: amt } });
      const rz = new window.Razorpay!({ key: o.keyId, order_id: o.orderId, amount: o.amountPaise, currency: o.currency, name: o.name, description: o.description, prefill: o.prefill, theme: { color: '#2563eb' },
        handler: async (r: RzpResult) => { try { const v = await api<{ walletRupees: number }>(`/portal/${adv}/pay/verify`, { json: r }); setMsg(`Payment received. New balance ${inr(v.walletRupees)}.`); onPaid(); } catch { setMsg('Payment received by Razorpay; your wallet will update in a minute.'); onPaid(); } },
        modal: { ondismiss: () => setBusy(false) } });
      rz.on('payment.failed', (r) => setMsg(r.error?.description || 'Payment failed. No money was taken.'));
      rz.open();
    } catch (e) { setMsg(errText(e)); } finally { setBusy(false); }
  };
  return <div style={{ margin: '10px 0' }}>
    <div className="row">{[2000, 5000, 10000, 25000].map((n) => <button key={n} className={`chip ${amt === n ? 'on' : ''}`} onClick={() => setAmt(n)}>{inr(n)}</button>)}
      <input className="btn" type="number" min={cfg.data.minRupees} max={cfg.data.maxRupees} value={amt} onChange={(e) => setAmt(Math.round(Number(e.target.value) || 0))} aria-label="Amount in rupees" style={{ width: 120 }} /></div>
    <button className="btn p" style={{ marginTop: 8 }} disabled={busy || amt < cfg.data.minRupees || amt > cfg.data.maxRupees} onClick={() => void pay()}>{busy ? 'Opening…' : `Add ${inr(amt)} online`}</button>
    {cfg.data.test && <span className="badge b-warn" style={{ marginLeft: 8 }}>Test mode</span>}
    <div className="small muted" style={{ marginTop: 4 }}>UPI, cards, net banking and wallets via Razorpay. Minimum {inr(cfg.data.minRupees)}.</div>
    {msg && <div className="small" role="status" style={{ marginTop: 6 }}>{msg}</div>}
  </div>;
}

function Wallet({ adv }: { adv: string }) {
  const s = useApi<Summary>(`/portal/${adv}/summary`);
  const tx = useApi<{ kind: string; amountRupees: number; note?: string; at: string }[]>(`/portal/${adv}/wallet`);
  const inv = useApi<{ _id: string; number: string; period: string; totalMicros: number; gstMicros: number; status: string }[]>(`/portal/${adv}/invoices`);
  return <div className="grid g2">
    <div className="card"><small className="muted">Wallet balance</small><div className="abbig">{inr(s.data?.advertiser.walletRupees)}</div><p className="small muted">Ads pause automatically at ₹0 and resume when money is added.</p><AddMoney adv={adv} onPaid={() => { void s.reload(); void tx.reload(); }} />
      <table className="small"><tbody>{(tx.data || []).map((t, i) => <tr key={i}><td>{when(t.at)}</td><td>{t.kind}</td><td className="n">{inr(t.amountRupees)}</td></tr>)}</tbody></table></div>
    <div className="card scroll"><h2>Invoices</h2><table style={{ marginTop: 8 }}><thead><tr><th>Invoice</th><th>Period</th><th className="n">GST</th><th className="n">Total</th><th>Status</th><th></th></tr></thead><tbody>{(inv.data || []).map((i) => <tr key={i._id}><td><b>{i.number}</b></td><td>{i.period}</td><td className="n">{inr(micros(i.gstMicros))}</td><td className="n">{inr(micros(i.totalMicros))}</td><td><Badge s={i.status === 'paid' ? 'active' : 'approval'} /></td><td><button className="btn" onClick={() => void download(`/portal/${adv}/invoices/${i._id}/pdf`, `${i.number}.pdf`)}>PDF</button></td></tr>)}</tbody></table>{!inv.data?.length && <Empty>No invoices yet.</Empty>}</div>
  </div>;
}
