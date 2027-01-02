import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { helpFor, type Help } from './help';
import { useApi } from './hooks';
import type { Org } from './api';

export const fmt = (n: number | null | undefined) => (n == null ? 'n/a' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n * 100) / 100));
export const when = (d?: string) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const TONE: Record<string, string> = { published: 'b-ok', connected: 'b-ok', healthy: 'b-ok', active: 'b-ok', ready: 'b-ok', succeeded: 'b-ok', partially_published: 'b-warn', pending_approval: 'b-warn', token_expiring: 'b-warn', paused: 'b-warn', approval: 'b-warn', untested: 'b-warn', manual_required: 'b-warn', failed: 'b-bad', error: 'b-bad', needs_reauth: 'b-bad', disconnected: 'b-bad', restricted: 'b-bad' };
export const Badge = ({ s }: { s: string }) => <span className={`badge ${TONE[s] ?? ''}`}>{s.replace(/_/g, ' ')}</span>;
export const Page = ({ title, sub, actions, children, help }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode; help?: string }) => (
  <><div className="ph"><div><h1>{title}<InfoTip k={help || title} /></h1>{sub && <p>{sub}</p>}</div>{actions && <div className="row">{actions}</div>}</div>{children}</>
);

// (i) button → a popover explaining what the feature is, why to use it, how, and where. Content: src/help.ts.
export function InfoTip({ k, label }: { k: string; label?: string }) {
  const h: Help | undefined = helpFor(k);
  const [open, setOpen] = useState(false); const [pos, setPos] = useState({ top: 0, left: 0, w: 380 });
  const btn = useRef<HTMLButtonElement>(null); const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc); box.current?.focus();
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!h) return null;
  const show = () => { const r = btn.current!.getBoundingClientRect(); const w = Math.min(400, window.innerWidth - 24); const left = Math.max(12, Math.min(r.left - 20, window.innerWidth - w - 12)); const below = r.bottom + 10; setPos({ top: below + 420 > window.innerHeight && r.top > 440 ? Math.max(12, r.top - 10 - 420) : below, left, w }); setOpen((o) => !o); };
  const name = label || (k.includes(':') ? 'this tool' : k);
  return <>
    <button ref={btn} type="button" className={`itip ${open ? 'on' : ''}`} aria-label={`About ${name}: what, why, how and where`} aria-expanded={open} onClick={show}>i</button>
    {open && createPortal(<div ref={box} className="ipop" role="dialog" aria-label={`About ${name}`} tabIndex={-1} style={{ top: pos.top, left: pos.left, width: pos.w }}>
      <div className="ipop-h"><span className="ipop-g">{h.group}</span><button type="button" className="ipop-x" aria-label="Close" onClick={() => setOpen(false)}>×</button></div>
      <div className="ipop-b">
        <section><b><i className="ic-what" />What it is</b><p>{h.what}</p></section>
        <section><b><i className="ic-why" />Why use it</b><p>{h.why}</p></section>
        <section><b><i className="ic-how" />How to use it</b><ol>{h.how.map((s) => <li key={s}>{s}</li>)}</ol></section>
        <section><b><i className="ic-where" />Where it’s used</b><p>{h.where}</p></section>
        {h.tip && <div className="ipop-tip">💡 {h.tip}</div>}
      </div>
      {h.group !== 'Client portal' && <Link className="ipop-f" to="/guide" onClick={() => setOpen(false)}>Open the full feature guide →</Link>}
    </div>, document.body)}
  </>;
}
export function useOrgs() { return useApi<Org[]>('/organizations'); }
export function OrgSelect({ value, onChange, all }: { value: string; onChange: (v: string) => void; all?: boolean }) {
  const { data } = useOrgs();
  return <select aria-label="Organization" value={value} onChange={(e) => onChange(e.target.value)} className="btn">{all && <option value="">All organizations</option>}{data?.map((o) => <option key={o._id} value={o._id}>{o.name}</option>)}</select>;
}
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export const Err = ({ e }: { e: string | null }) => (e ? <div className="err">{e}</div> : null);
export const errText = (e: unknown) => { const b = (e as { body?: { message?: string; error?: string; errors?: string[] } })?.body; return b?.message || b?.errors?.join(', ') || b?.error || 'Something went wrong'; };
