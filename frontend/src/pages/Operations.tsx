// Automations, Team & approvals, Notifications
import { useState } from 'react';
import { api, type CalItem, type Member, type Notice, type Workflow } from '../api';
import { useApi } from '../hooks';
import { Badge, Empty, Err, Page, errText, when, useOrgs } from '../ui';
import { TeamPerformance } from './Extras';

const TRIGGERS = { blog_published: 'New blog published', campaign_created: 'Campaign created', publish_failed: 'Publishing failed', schedule_weekly: 'Weekly schedule', content_uploaded: 'New content uploaded', link_clicks_threshold: 'Link clicks pass a threshold' };
const ACTIONS = ['create_social_task', 'apply_templates', 'submit_for_approval', 'publish_to_accounts', 'generate_tracking_links', 'create_schedule', 'assign_executives', 'record_error', 'retry_publish', 'notify', 'collect_analytics', 'generate_report', 'create_drafts'];
type Step = { kind: string; params: Record<string, unknown> };
const PRESETS: { name: string; trigger: string; steps: Step[] }[] = [
  { name: 'New blog → social distribution', trigger: 'blog_published', steps: [{ kind: 'action', params: { type: 'create_social_task' } }, { kind: 'action', params: { type: 'apply_templates' } }, { kind: 'approval', params: { level: 'manager' } }, { kind: 'action', params: { type: 'publish_to_accounts' } }] },
  { name: 'Campaign created → links, schedule, assign', trigger: 'campaign_created', steps: [{ kind: 'action', params: { type: 'generate_tracking_links' } }, { kind: 'action', params: { type: 'create_schedule' } }, { kind: 'action', params: { type: 'assign_executives' } }] },
  { name: 'Publishing failed → retry & notify', trigger: 'publish_failed', steps: [{ kind: 'action', params: { type: 'record_error' } }, { kind: 'delay', params: { ms: 600000 } }, { kind: 'action', params: { type: 'retry_publish' } }, { kind: 'action', params: { type: 'notify', title: 'Publishing failed' } }] },
  { name: 'Weekly performance report', trigger: 'schedule_weekly', steps: [{ kind: 'action', params: { type: 'collect_analytics' } }, { kind: 'action', params: { type: 'generate_report', reportType: 'weekly', format: 'pdf' } }, { kind: 'action', params: { type: 'notify', title: 'Weekly report ready' } }] },
  { name: 'New upload → drafts for approval', trigger: 'content_uploaded', steps: [{ kind: 'action', params: { type: 'create_drafts' } }, { kind: 'action', params: { type: 'apply_templates' } }, { kind: 'action', params: { type: 'submit_for_approval' } }] },
];

export function Automations() {
  const { data, error, reload } = useApi<Workflow[]>('/automations');
  const [draft, setDraft] = useState<{ _id?: string; name: string; trigger: string; steps: Step[] } | null>(null);
  const [msg, setMsg] = useState('');
  const save = async () => {
    if (!draft) return;
    try { const body = { name: draft.name, enabled: false, trigger: { event: draft.trigger }, steps: [...draft.steps, { kind: 'complete', params: {} }].filter((s, i, a) => s.kind !== 'complete' || i === a.length - 1) };
      await api(draft._id ? `/automations/${draft._id}` : '/automations', { method: draft._id ? 'PUT' : 'POST', json: body }); setDraft(null); void reload(); } catch (e) { setMsg(errText(e)); }
  };
  const setStep = (i: number, s: Step) => setDraft((d) => d && { ...d, steps: d.steps.map((x, j) => (j === i ? s : x)) });
  return (
    <Page title="Automations" sub="Visual rule builder: trigger → condition → action → delay → approval → completion." actions={<><select className="btn" aria-label="Start from preset" value="" onChange={(e) => { const p = PRESETS[Number(e.target.value)]; if (p) setDraft({ ...p, steps: p.steps.map((s) => ({ ...s })) }); }}><option value="">Start from preset…</option>{PRESETS.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}</select><button className="btn p" onClick={() => setDraft({ name: '', trigger: 'campaign_created', steps: [] })}>+ New workflow</button></>}>
      <Err e={error} />{msg && <div className="err">{msg}</div>}
      {draft && <div className="card" style={{ marginBottom: 16, borderColor: 'var(--blue)' }}>
        <div className="row"><div className="field" style={{ flex: 1 }}><label htmlFor="wn">Workflow name</label><input id="wn" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div><div className="field"><label htmlFor="wt">Trigger</label><select id="wt" value={draft.trigger} onChange={(e) => setDraft({ ...draft, trigger: e.target.value })}>{Object.entries(TRIGGERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div></div>
        <div className="flow">{draft.steps.map((s, i) => (
          <div className="node" key={i}><b>{s.kind}</b>
            {s.kind === 'action' && <select aria-label="Action" value={String(s.params.type)} onChange={(e) => setStep(i, { ...s, params: { ...s.params, type: e.target.value } })}>{ACTIONS.map((a) => <option key={a}>{a}</option>)}</select>}
            {s.kind === 'delay' && <select aria-label="Delay" value={Number(s.params.ms)} onChange={(e) => setStep(i, { ...s, params: { ms: Number(e.target.value) } })}>{[[300000, '5 min'], [600000, '10 min'], [3600000, '1 hour'], [86400000, '1 day']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
            {s.kind === 'condition' && <span className="row"><input aria-label="Field" placeholder="event.platform" value={String(s.params.field || '')} onChange={(e) => setStep(i, { ...s, params: { ...s.params, field: e.target.value } })} style={{ width: 120 }} /><select aria-label="Operator" value={String(s.params.op || 'eq')} onChange={(e) => setStep(i, { ...s, params: { ...s.params, op: e.target.value } })}>{['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'exists'].map((o) => <option key={o}>{o}</option>)}</select><input aria-label="Value" value={String(s.params.value ?? '')} onChange={(e) => setStep(i, { ...s, params: { ...s.params, value: e.target.value } })} style={{ width: 90 }} /></span>}
            {s.kind === 'approval' && <select aria-label="Approver" value={String(s.params.level || 'manager')} onChange={(e) => setStep(i, { ...s, params: { level: e.target.value } })}><option value="manager">Manager</option><option value="super_workspace">Super Workspace</option></select>}
            <button className="btn" style={{ minHeight: 28, padding: '0 8px', marginLeft: 6 }} aria-label="Remove step" onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, j) => j !== i) })}>×</button>
          </div>))}</div>
        <div className="row" style={{ marginTop: 12 }}>{[['condition', { field: 'event.platform', op: 'neq', value: '' }], ['action', { type: 'notify' }], ['delay', { ms: 600000 }], ['approval', { level: 'manager' }]].map(([k, p]) => <button key={String(k)} className="btn" onClick={() => setDraft({ ...draft, steps: [...draft.steps, { kind: String(k), params: p as Record<string, unknown> }] })}>+ {String(k)}</button>)}<button className="btn p" disabled={!draft.name || !draft.steps.length} onClick={() => void save()}>Save workflow</button><button className="btn" onClick={() => setDraft(null)}>Cancel</button></div>
      </div>}
      {!data?.length ? <Empty>No workflows yet — start from a preset.</Empty> : <div className="grid">{data.map((w) => (
        <div className="card" key={w._id}><div className="row" style={{ justifyContent: 'space-between' }}><div><h2>{w.name}</h2><span className="small muted">{TRIGGERS[w.trigger.event as keyof typeof TRIGGERS] || w.trigger.event}</span></div>
          <div className="row"><button className="btn" onClick={() => setDraft({ _id: w._id, name: w.name, trigger: w.trigger.event, steps: w.steps.filter((s) => s.kind !== 'complete') })}>Edit</button><button className="btn" onClick={() => void api(`/automations/${w._id}/duplicate`, { json: {} }).then(reload)}>Duplicate</button><button className={`sw ${w.enabled ? 'on' : ''}`} aria-pressed={w.enabled} aria-label="Enabled" onClick={() => void api(`/automations/${w._id}/toggle`, { json: {} }).then(reload)} /></div></div>
          <div className="flow" style={{ marginTop: 10 }}>{w.steps.map((s, i) => <div key={i} className="node"><b>{s.kind}</b>{String(s.params.type || (s.params.ms ? `${Number(s.params.ms) / 60000} min` : '') || s.params.level || '')}</div>)}</div></div>))}</div>}
    </Page>
  );
}

export function Team() {
  const { data, error, reload } = useApi<Member[]>('/members');
  const pending = useApi<CalItem[]>('/calendar');
  const orgs = useOrgs();
  const [f, setF] = useState({ email: '', name: '', jobTitle: '', level: 'executive', organizationIds: [] as string[], publish: false, approve: false, manageCampaigns: false, manageIntegrations: false });
  const [msg, setMsg] = useState('');
  const add = async () => { try { await api('/members', { json: { email: f.email, name: f.name, jobTitle: f.jobTitle, level: f.level, organizationIds: f.organizationIds, permissions: { publish: f.publish, approve: f.approve, manageCampaigns: f.manageCampaigns, manageIntegrations: f.manageIntegrations } } }); setMsg('Member saved. They sign in with SampGuard.'); void reload(); } catch (e) { setMsg(errText(e)); } };
  const decide = async (id: string, ok: boolean) => { try { await api(`/content/${id}/${ok ? 'approve' : 'reject'}`, { json: { note: ok ? undefined : prompt0() } }); void pending.reload(); } catch (e) { setMsg(errText(e)); } };
  const orgName = (id: string) => orgs.data?.find((o) => o._id === id)?.name || id;
  return (
    <Page title="Team & approvals" sub="Workspace levels are separate from job titles. Every action is written to the audit log.">
      <Err e={error} />{msg && <p className="small">{msg}</p>}
      <h2 style={{ margin: '0 0 10px' }}>Waiting for approval</h2>
      {!(pending.data || []).filter((i) => i.status === 'pending_approval').length ? <Empty>Nothing waiting.</Empty> : <div className="grid g2" style={{ marginBottom: 20 }}>{pending.data!.filter((i) => i.status === 'pending_approval').map((i) => <div className="card" key={i._id}><b>{(i.title || i.caption || 'Untitled').slice(0, 80)}</b><p className="small muted">{i.organizationIds.map(orgName).join(', ')}</p><div className="row"><button className="btn p" onClick={() => void decide(i._id, true)}>Approve</button><button className="btn" onClick={() => void decide(i._id, false)}>Reject</button></div></div>)}</div>}
      <div className="grid g2">
        <div className="card scroll"><h2>Members</h2><table><thead><tr><th>Member</th><th>Job title</th><th>Workspace level</th><th>Organizations</th><th>Permissions</th><th /></tr></thead><tbody>{data?.map((m) => <tr key={m._id}><td><b>{m.user?.name || m.user?.email}</b><div className="small muted">{m.user?.email} · last login {when(m.user?.lastLoginAt)}</div></td><td className="small">{m.user?.jobTitle || '—'}</td><td><span className="badge">{m.level.replace('_', ' ')}</span></td><td className="small">{m.organizationIds.length ? m.organizationIds.map(orgName).join(', ') : 'All'}</td><td className="small">{Object.entries(m.permissions || {}).filter(([, v]) => v).map(([k]) => k).join(', ') || '—'}</td><td><button className="btn" onClick={() => void api(`/members/${m._id}`, { method: 'DELETE' }).then(reload)}>Remove</button></td></tr>)}</tbody></table></div>
        <div className="card"><h2>Add or update member</h2>
          {([['email', 'Email (SampGuard account)'], ['name', 'Name'], ['jobTitle', 'Job title (designation)']] as const).map(([k, l]) => <div className="field" key={k} style={{ marginTop: k === 'email' ? 12 : 0 }}><label htmlFor={k}>{l}</label><input id={k} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>)}
          <div className="field"><label htmlFor="lv">Workspace level</label><select id="lv" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}><option value="super_workspace">Super Workspace</option><option value="organization">Organization Workspace</option><option value="manager">Marketing Manager</option><option value="executive">Marketing Executive</option></select></div>
          <div className="field"><label>Organizations (none = all)</label><div className="row">{orgs.data?.map((o) => <button key={o._id} className={`chip ${f.organizationIds.includes(o._id) ? 'on' : ''}`} onClick={() => setF({ ...f, organizationIds: f.organizationIds.includes(o._id) ? f.organizationIds.filter((x) => x !== o._id) : [...f.organizationIds, o._id] })}>{o.name}</button>)}</div></div>
          <div className="row" style={{ marginBottom: 12 }}>{(['publish', 'approve', 'manageCampaigns', 'manageIntegrations'] as const).map((k) => <label key={k} className="row small"><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{k}</label>)}</div>
          <button className="btn p" disabled={!f.email} onClick={() => void add()}>Save member</button>
        </div>
      </div>
      <TeamPerformance />
      <Audit />
    </Page>
  );
}
const prompt0 = () => 'Returned for changes';
function Audit() {
  const { data } = useApi<{ _id: string; action: string; at: string; targetId?: string }[]>('/audit-logs');
  return <div className="card" style={{ marginTop: 16 }}><h2>Audit log</h2>{!data?.length ? <Empty>No entries (Super Workspace only).</Empty> : data.slice(0, 30).map((a) => <div key={a._id} className="small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}><b>{when(a.at)}</b> · {a.action} {a.targetId && <span className="muted">({a.targetId})</span>}</div>)}</div>;
}

export function Notifications() {
  const { data, reload } = useApi<Notice[]>('/notifications');
  const KINDS = ['publish_success', 'publish_failed', 'manual_publish', 'token_expiry', 'campaign_approval', 'automation', 'automation_approval', 'report_ready'];
  const [prefs, setPrefs] = useState<Record<string, boolean>>(Object.fromEntries(KINDS.map((k) => [k, true])));
  return (
    <Page title="Notifications" actions={<button className="btn" onClick={() => void api('/notifications/read-all', { json: {} }).then(reload)}>Mark all read</button>}>
      <div className="grid g2">
        <div className="card">{!data?.length ? <Empty>No notifications.</Empty> : data.map((n) => <div key={n._id} style={{ padding: '10px 0', borderBottom: '1px solid var(--line)', opacity: n.readAt ? 0.6 : 1 }}><div className="row" style={{ justifyContent: 'space-between' }}><b>{n.title}</b><Badge s={n.kind} /></div>{n.body && <div className="small">{n.body}</div>}<div className="row small muted">{when(n.createdAt)}{!n.readAt && <button className="btn" onClick={() => void api(`/notifications/${n._id}/read`, { json: {} }).then(reload)}>Mark read</button>}</div></div>)}</div>
        <div className="card"><h2>Preferences</h2><p className="small muted">In-app notices only — no sounds.</p>{KINDS.map((k) => <label key={k} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}><span>{k.replace(/_/g, ' ')}</span><input type="checkbox" checked={prefs[k]} onChange={(e) => setPrefs({ ...prefs, [k]: e.target.checked })} /></label>)}<button className="btn p" onClick={() => void api('/me/notification-prefs', { method: 'PUT', json: prefs })}>Save preferences</button></div>
      </div>
    </Page>
  );
}
