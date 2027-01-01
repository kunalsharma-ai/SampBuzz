import { useEffect, useMemo, useState } from 'react';
import { api, uploadMedia, type CheckResult, type Media, type SocialAccount, type Website } from '../api';
import { useApi } from '../hooks';
import { Empty, OrgSelect, errText, useOrgs, InfoTip } from '../ui';

const badge = { ready: 'b-ok', ready_with_warnings: 'b-warn', blocked: 'b-bad' } as const;
const today = () => new Date(Date.now() + 864e5).toISOString().slice(0, 10);

// One composer → per-account variants → compatibility → draft/approval/schedule.
export default function Studio() {
  const orgs = useOrgs();
  const [org, setOrg] = useState(() => new URLSearchParams(location.search).get('org') || '');
  const accounts = useApi<SocialAccount[]>('/integrations/accounts');
  const websites = useApi<Website[]>('/websites');
  const media = useApi<{ items: Media[] }>(org ? `/media?organizationId=${org}&limit=60` : null);
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState(() => new URLSearchParams(location.search).get('caption') || '');
  const [link, setLink] = useState('');
  const [picked, setPicked] = useState<string[]>(() => { const m = new URLSearchParams(location.search).get('media'); return m ? [m] : []; }); // media ids (a design sent from the Design Editor arrives pre-attached)
  const [targets, setTargets] = useState<string[]>([]); // account/website ids
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, CheckResult>>({});
  const [when, setWhen] = useState({ date: today(), time: '10:30' });
  const [msg, setMsg] = useState('');
  const [wa, setWa] = useState({ templateName: '', language: 'en', variables: '' });

  useEffect(() => { if (!org && orgs.data?.[0]) setOrg(orgs.data[0]._id); }, [orgs.data, org]);
  const tz = orgs.data?.find((o) => o._id === org)?.timezone || 'Asia/Kolkata';
  const options = useMemo(() => [
    ...(accounts.data || []).filter((a) => a.organizationId === org && a.status === 'connected').map((a) => ({ id: a._id, platform: a.platform, label: `${a.platform} · ${a.name}`, kind: 'social' as const })),
    ...(websites.data || []).filter((w) => w.organizationId === org && w.technology !== 'static').map((w) => ({ id: w._id, platform: w.technology, label: `website · ${w.name}`, kind: 'web' as const })),
  ], [accounts.data, websites.data, org]);
  const chosenMedia = (media.data?.items || []).filter((m) => picked.includes(m._id));

  useEffect(() => {
    const sel = options.filter((o) => targets.includes(o.id));
    if (!sel.length) { setChecks({}); return; }
    const t = setTimeout(async () => {
      const out: Record<string, CheckResult> = {};
      for (const o of sel) {
        const [r] = await api<CheckResult[]>('/compatibility/check', { json: { platforms: [o.platform], variant: { caption: overrides[o.id] ?? caption, title: title || undefined, link: link || undefined, media: chosenMedia.map((m) => ({ type: m.type, format: m.format, durationSec: m.durationSec, width: m.width, height: m.height })) } } }).catch(() => [undefined as unknown as CheckResult]);
        if (r) out[o.id] = r;
      }
      setChecks(out);
    }, 350);
    return () => clearTimeout(t);
  }, [caption, title, link, picked, targets, overrides]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (mode: 'draft' | 'approval' | 'schedule' | 'now') => {
    setMsg('');
    try {
      const sel = options.filter((o) => targets.includes(o.id));
      const { item } = await api<{ item: { _id: string } }>('/content', { json: { organizationIds: [org], caption, title: title || undefined, link: link || undefined, mediaIds: picked,
        targets: sel.map((o) => ({ platform: o.platform, ...(o.kind === 'social' ? { socialAccountId: o.id } : { websiteId: o.id }), caption: overrides[o.id], media: chosenMedia.map((m) => ({ type: m.type, format: m.format, durationSec: m.durationSec })), ...(o.platform === 'whatsapp' && wa.templateName ? { templateName: wa.templateName, language: wa.language, variables: wa.variables.split('|').map((x) => x.trim()).filter(Boolean) } : {}) })) } });
      if (mode === 'approval') await api(`/content/${item._id}/submit`, { json: {} });
      if (mode === 'now') {
        const r = await api<{ results: { platform: string; skipped?: boolean; reason?: string[] }[] }>(`/content/${item._id}/publish-now`, { json: {} });
        const skipped = r.results.filter((x) => x.skipped);
        setMsg(`Publishing now — track results in the calendar.${skipped.length ? ` Skipped: ${skipped.map((s) => `${s.platform} — ${s.reason?.join('; ')}`).join(' | ')}` : ''}`);
        return;
      }
      if (mode === 'schedule') {
        const r = await api<{ results: { platform: string; skipped?: boolean; reason?: string[] }[] }>(`/content/${item._id}/schedule`, { json: { ...when, timezone: tz } });
        const skipped = r.results.filter((x) => x.skipped);
        setMsg(`Scheduled for ${when.date} ${when.time} (${tz}).${skipped.length ? ` Skipped: ${skipped.map((s) => `${s.platform} — ${s.reason?.join('; ')}`).join(' | ')}` : ''}`);
      } else setMsg(mode === 'draft' ? 'Draft saved.' : 'Sent for approval.');
    } catch (e) { setMsg(errText(e)); }
  };
  const quickUpload = async (files: FileList | null) => { for (const f of [...(files || [])]) { try { const m = await uploadMedia(f, org); setPicked((p) => [...new Set([...p, m._id])]); } catch (e) { setMsg(errText(e)); } } void media.reload(); };

  return (
    <>
      <div className="ph"><div><h1>Content Studio<InfoTip k="Content Studio" /></h1><p>Create once, check every platform, then save, send for approval or schedule.</p></div><OrgSelect value={org} onChange={(v) => { setOrg(v); setTargets([]); setPicked([]); }} /></div>
      <div className="studio">
        <div className="card">
          <div className="field"><label>Creative</label><div className="thumbs">{(media.data?.items || []).slice(0, 18).map((m) => <button key={m._id} className={`thumb ${picked.includes(m._id) ? 'on' : ''}`} onClick={() => setPicked(picked.includes(m._id) ? picked.filter((x) => x !== m._id) : [...picked, m._id])} aria-pressed={picked.includes(m._id)} title={m.name}>{m.type === 'image' ? <img src={`/m/${m.storageKey}`} alt="" /> : m.format.toUpperCase()}</button>)}
            <label className="thumb add">+<input type="file" hidden multiple accept="image/*,video/mp4,video/quicktime,application/pdf" onChange={(e) => void quickUpload(e.target.files)} /></label></div><span className="small muted">{picked.length} selected · order = carousel order</span></div>
          <div className="field"><label htmlFor="t">Title (YouTube, Pinterest, website)</label><input id="t" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="field"><label htmlFor="c">Main caption</label><textarea id="c" rows={6} value={caption} onChange={(e) => setCaption(e.target.value)} /><span className="small muted">{[...caption].length} characters</span></div>
          <div className="field"><label htmlFor="l">Landing page</label><input id="l" type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /></div>
          <div className="field"><label>Publish to</label>{!options.length ? <Empty>No connected accounts or websites for this organization.</Empty> : <div className="row"><button className="chip" onClick={() => setTargets(options.map((o) => o.id))}>All connected</button>{options.map((o) => <button key={o.id} className={`chip ${targets.includes(o.id) ? 'on' : ''}`} aria-pressed={targets.includes(o.id)} onClick={() => setTargets(targets.includes(o.id) ? targets.filter((x) => x !== o.id) : [...targets, o.id])}>{o.label}</button>)}</div>}</div>
          {options.some((o) => targets.includes(o.id) && o.platform === 'whatsapp') && <div className="card" style={{ marginBottom: 12, background: 'var(--warnbg)' }}><b className="small">WhatsApp (paid, opted-in contacts only)</b><div className="row"><input className="btn" placeholder="Approved template name" value={wa.templateName} onChange={(e) => setWa({ ...wa, templateName: e.target.value })} aria-label="Template name" /><input className="btn" placeholder="Language (en)" value={wa.language} onChange={(e) => setWa({ ...wa, language: e.target.value })} aria-label="Template language" /><input className="btn" placeholder="Variables: value1 | value2" value={wa.variables} onChange={(e) => setWa({ ...wa, variables: e.target.value })} aria-label="Template variables" /></div></div>}
          <div className="row"><div className="field"><label htmlFor="d">Date</label><input id="d" type="date" value={when.date} onChange={(e) => setWhen({ ...when, date: e.target.value })} /></div><div className="field"><label htmlFor="tm">Time ({tz})</label><input id="tm" type="time" value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} /></div></div>
          <div className="row"><button className="btn" disabled={!targets.length} onClick={() => void submit('draft')}>Save draft</button><button className="btn" disabled={!targets.length} onClick={() => void submit('approval')}>Submit for approval</button><button className="btn p" disabled={!targets.length} onClick={() => void submit('schedule')}>Schedule</button><button className="btn p" disabled={!targets.length} onClick={() => void submit('now')}>Publish now</button></div>
          <p className="small muted">Publish now and Schedule need approval first unless this organization's approval policy is switched off (Console Admin).</p>
          {msg && <p className="small">{msg}</p>}
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          {options.filter((o) => targets.includes(o.id)).map((o) => { const c = checks[o.id]; return (
            <div className="card" key={o.id}><div className="row" style={{ justifyContent: 'space-between' }}><b>{o.label}</b>{c && <span className={`badge ${badge[c.status]}`}>{c.status.replace(/_/g, ' ')}</span>}</div>
              {chosenMedia[0]?.type === 'image' && <img src={`/m/${chosenMedia[0].storageKey}`} alt="" style={{ width: '100%', borderRadius: 10, margin: '10px 0', maxHeight: 220, objectFit: 'cover' }} />}
              <textarea aria-label={`Caption for ${o.label}`} rows={4} style={{ width: '100%', border: '1px solid var(--line)', borderRadius: 10, padding: 10 }} value={overrides[o.id] ?? caption} onChange={(e) => setOverrides({ ...overrides, [o.id]: e.target.value })} />
              {c?.issues.map((i) => <div key={i.code} className="small" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}><span className={`badge ${i.level === 'error' ? 'b-bad' : 'b-warn'}`}>{i.level === 'error' ? 'Blocked' : 'Adjust'}</span> {i.message}</div>)}
            </div>); })}
          {!targets.length && <Empty>Select accounts to see each platform's preview and checks.</Empty>}
        </div>
      </div>
    </>
  );
}
