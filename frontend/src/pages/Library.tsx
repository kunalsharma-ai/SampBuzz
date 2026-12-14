// Media Library + Brand Kit
import { useEffect, useState } from 'react';
import { api, uploadMedia, type Media } from '../api';
import { useApi } from '../hooks';
import { Empty, Err, OrgSelect, Page, errText, fmt } from '../ui';

export function MediaLibrary() {
  const [org, setOrg] = useState('');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState('');
  const { data, error, reload } = useApi<{ items: Media[]; total: number }>(`/media?${new URLSearchParams({ ...(org && { organizationId: org }), ...(type && { type }), ...(q && { q }) })}`);
  const upload = async (files: FileList | null) => {
    if (!files || !org) { setBusy('Choose an organization first.'); return; }
    for (const [i, f] of [...files].entries()) {
      setBusy(`Uploading ${i + 1}/${files.length}: ${f.name}`);
      try { const r = await uploadMedia(f, org, folder); if (r.deduplicated) setBusy(`${f.name} already in the library — reused.`); } catch (e) { setBusy(`${f.name}: ${errText(e)}`); }
    }
    void reload();
  };
  const archive = async (m: Media) => { await api(`/media/${m._id}`, { method: 'PATCH', json: { archived: true } }); void reload(); };
  return (
    <Page title="Media library" sub="Each file is stored once (SHA-256) and reused across organizations, campaigns and platforms."
      actions={<><OrgSelect value={org} onChange={setOrg} all /><input className="btn" placeholder="Folder" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Folder" /><label className="btn p">Bulk upload<input type="file" multiple hidden accept="image/*,video/mp4,video/quicktime,application/pdf" onChange={(e) => void upload(e.target.files)} /></label></>}>
      <div className="row" style={{ marginBottom: 12 }}>{['', 'image', 'video', 'document'].map((t) => <button key={t} className={`chip ${type === t ? 'on' : ''}`} onClick={() => setType(t)}>{t || 'All'}</button>)}<input className="btn" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search media" /></div>
      <Err e={error} />{busy && <p className="small">{busy}</p>}
      {!data?.items.length ? <Empty>No media yet. Upload images, videos or PDFs.</Empty> : (
        <div className="media">{data.items.map((m) => <div key={m._id} className="mt"><div className="im">{m.type === 'image' ? <img src={`/m/${m.storageKey}`} alt={m.name || ''} loading="lazy" /> : m.format.toUpperCase()}</div><div className="m"><b>{decodeURIComponent(m.name || m.storageKey.slice(3, 15))}</b><div className="muted">{m.format} · {fmt(m.bytes)}B{m.width ? ` · ${m.width}×${m.height}` : ''}{m.durationSec ? ` · ${m.durationSec}s` : ''}</div><div className="muted">{m.folder || 'No folder'} · {new Date(m.createdAt).toLocaleDateString()}</div><button className="btn" style={{ marginTop: 6 }} onClick={() => void archive(m)}>Archive</button></div></div>)}</div>
      )}
    </Page>
  );
}

interface Brand { name: string; branding?: { colors?: string[]; fonts?: string[]; description?: string; hashtags?: string[]; guidelines?: string; contact?: { email?: string; phone?: string } }; templates: { _id: string; platform: string; name: string; body: string }[] }
export function BrandKit() {
  const [org, setOrg] = useState('');
  const { data, reload } = useApi<Brand>(org ? `/organizations/${org}/brand` : null);
  const [f, setF] = useState({ colors: '', fonts: '', description: '', hashtags: '', email: '', phone: '', guidelines: '' });
  const [t, setT] = useState({ platform: 'linkedin', name: '', body: '{{caption}}\n\n{{link}}\n{{hashtags}}' });
  const [msg, setMsg] = useState('');
  useEffect(() => { const b = data?.branding; if (b) setF({ colors: (b.colors || []).join(', '), fonts: (b.fonts || []).join(', '), description: b.description || '', hashtags: (b.hashtags || []).join(' '), email: b.contact?.email || '', phone: b.contact?.phone || '', guidelines: b.guidelines || '' }); }, [data]);
  const split = (s: string, re = /[,\s]+/) => s.split(re).map((x) => x.trim()).filter(Boolean);
  const save = async () => { try { await api(`/organizations/${org}/brand`, { method: 'PUT', json: { colors: split(f.colors), fonts: split(f.fonts, /,/), description: f.description, hashtags: split(f.hashtags), contact: { ...(f.email && { email: f.email }), ...(f.phone && { phone: f.phone }) }, guidelines: f.guidelines } }); setMsg('Saved.'); } catch (e) { setMsg(errText(e)); } };
  const addT = async () => { try { await api(`/organizations/${org}/templates`, { json: t }); setT({ ...t, name: '' }); void reload(); } catch (e) { setMsg(errText(e)); } };
  return (
    <Page title="Brand kit" sub="Each organization keeps its own identity and templates. Branding is never applied across organizations." actions={<OrgSelect value={org} onChange={setOrg} />}>
      {!org ? <Empty>Choose an organization.</Empty> : (
        <div className="grid g2">
          <div className="card"><h2>{data?.name}</h2>{msg && <p className="small">{msg}</p>}
            {([['colors', 'Brand colours (#hex, comma-separated)'], ['fonts', 'Fonts'], ['hashtags', 'Hashtag library (#tag #tag)'], ['email', 'Contact email'], ['phone', 'Contact phone']] as const).map(([k, l]) => <div className="field" key={k}><label htmlFor={k}>{l}</label><input id={k} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>)}
            <div className="field"><label htmlFor="desc">Standard description</label><textarea id="desc" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
            <div className="field"><label htmlFor="gl">Creative guidelines & dimensions</label><textarea id="gl" rows={3} value={f.guidelines} onChange={(e) => setF({ ...f, guidelines: e.target.value })} /></div>
            <div className="row">{split(f.colors).map((c) => <span key={c} style={{ width: 32, height: 32, borderRadius: 8, background: c, border: '1px solid var(--line)' }} title={c} />)}</div>
            <button className="btn p" style={{ marginTop: 12 }} onClick={() => void save()}>Save brand</button>
          </div>
          <div className="card"><h2>Templates</h2>
            {data?.templates.map((x) => <div key={x._id} style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}><b>{x.name}</b> <span className="badge">{x.platform}</span><pre className="small" style={{ whiteSpace: 'pre-wrap', margin: '4px 0' }}>{x.body}</pre><button className="btn" onClick={() => void api(`/templates/${x._id}`, { method: 'DELETE' }).then(reload)}>Delete</button></div>)}
            <div className="field" style={{ marginTop: 12 }}><label htmlFor="tp">Platform</label><select id="tp" value={t.platform} onChange={(e) => setT({ ...t, platform: e.target.value })}>{['linkedin', 'facebook', 'instagram', 'pinterest', 'youtube', 'whatsapp', 'website'].map((p) => <option key={p}>{p}</option>)}</select></div>
            <div className="field"><label htmlFor="tn">Name</label><input id="tn" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></div>
            <div className="field"><label htmlFor="tb">Body — placeholders: {'{{caption}} {{link}} {{hashtags}} {{org}} {{website}}'}</label><textarea id="tb" rows={4} value={t.body} onChange={(e) => setT({ ...t, body: e.target.value })} /></div>
            <button className="btn p" disabled={!t.name} onClick={() => void addT()}>Add template</button>
          </div>
        </div>
      )}
    </Page>
  );
}
