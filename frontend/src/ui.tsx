import type { ReactNode } from 'react';
import { useApi } from './hooks';
import type { Org } from './api';

export const fmt = (n: number | null | undefined) => (n == null ? 'n/a' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n * 100) / 100));
export const when = (d?: string) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const TONE: Record<string, string> = { published: 'b-ok', connected: 'b-ok', healthy: 'b-ok', active: 'b-ok', ready: 'b-ok', succeeded: 'b-ok', partially_published: 'b-warn', pending_approval: 'b-warn', token_expiring: 'b-warn', paused: 'b-warn', approval: 'b-warn', untested: 'b-warn', manual_required: 'b-warn', failed: 'b-bad', error: 'b-bad', needs_reauth: 'b-bad', disconnected: 'b-bad', restricted: 'b-bad' };
export const Badge = ({ s }: { s: string }) => <span className={`badge ${TONE[s] ?? ''}`}>{s.replace(/_/g, ' ')}</span>;
export const Page = ({ title, sub, actions, children }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode }) => (
  <><div className="ph"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{actions && <div className="row">{actions}</div>}</div>{children}</>
);
export function useOrgs() { return useApi<Org[]>('/organizations'); }
export function OrgSelect({ value, onChange, all }: { value: string; onChange: (v: string) => void; all?: boolean }) {
  const { data } = useOrgs();
  return <select aria-label="Organization" value={value} onChange={(e) => onChange(e.target.value)} className="btn">{all && <option value="">All organizations</option>}{data?.map((o) => <option key={o._id} value={o._id}>{o.name}</option>)}</select>;
}
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export const Err = ({ e }: { e: string | null }) => (e ? <div className="err">{e}</div> : null);
export const errText = (e: unknown) => { const b = (e as { body?: { message?: string; error?: string; errors?: string[] } })?.body; return b?.message || b?.errors?.join(', ') || b?.error || 'Something went wrong'; };
