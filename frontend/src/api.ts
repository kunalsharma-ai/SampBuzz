import { getUser } from './auth';

export class ApiError extends Error {
  constructor(public status: number, public body: unknown) { super(`API ${status}`); }
}

let workspaceId = sessionStorage.getItem('sb_ws') || '';
export const setWorkspace = (id: string) => { workspaceId = id; sessionStorage.setItem('sb_ws', id); };
export const getWorkspace = () => workspaceId;

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const user = await getUser();
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    method: init.method || (init.json !== undefined ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${user.access_token}` } : {}), ...(workspaceId ? { 'X-Workspace-Id': workspaceId } : {}), ...init.headers },
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
  });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

export interface Membership { workspaceId: string; level: string; organizationIds: string[] }
export interface Me { id: string; name?: string; email?: string; isConsoleAdmin: boolean; memberships: Membership[]; advertisers?: { workspaceId: string; advertiserId: string; role: string }[] }
export interface Org { _id: string; name: string; slug: string; websiteUrl?: string; timezone: string; verifiedDomains: string[] }
export interface Capability { key: string; name: string; kind: string; paid: boolean; status: string; approval: string; publishing: string[]; analytics: string[]; limits: string }
export interface Issue { level: 'error' | 'warning'; code: string; message: string }
export interface CheckResult { platform: string; status: 'ready' | 'ready_with_warnings' | 'blocked'; issues: Issue[] }
export interface Link { _id: string; slug: string; destination: string; organizationId: string; utm: Record<string, string>; createdAt: string; shortUrl?: string }
export interface LinkStats { clicks: number; unique: number; filtered: number; byDevice: { key: string; count: number }[]; byCountry: { key: string; count: number }[] }
export interface Summary { organizations: number; published: number; scheduled: number; trackedLinks: number; trackedClicks: number; connectedAccounts: number; connectedWebsites: number }

// Raw upload (streams the file body; the API dedupes by SHA-256).
export async function uploadMedia(file: File, organizationId: string, folder = '') {
  const user = await getUser();
  const res = await fetch(`/api/v1/media?organizationId=${encodeURIComponent(organizationId)}&folder=${encodeURIComponent(folder)}`, {
    method: 'POST', body: file,
    headers: { 'Content-Type': file.type, 'X-Filename': encodeURIComponent(file.name), 'X-Workspace-Id': workspaceId, ...(user ? { Authorization: `Bearer ${user.access_token}` } : {}) },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body);
  return body;
}

// POST that returns a file (design PDF/MP4): fetch → blob.
export async function postBlob(path: string, body: BodyInit, contentType = 'application/json'): Promise<Blob> {
  const user = await getUser();
  const res = await fetch(`/api/v1${path}`, { method: 'POST', body, headers: { 'Content-Type': contentType, 'X-Workspace-Id': workspaceId, ...(user ? { Authorization: `Bearer ${user.access_token}` } : {}) } });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  return res.blob();
}

// Authenticated file download (reports): fetch → blob → object URL.
export async function download(path: string, filename: string) {
  const user = await getUser();
  const res = await fetch(`/api/v1${path}`, { headers: { 'X-Workspace-Id': workspaceId, ...(user ? { Authorization: `Bearer ${user.access_token}` } : {}) } });
  if (!res.ok) throw new ApiError(res.status, null);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export interface Member { _id: string; level: string; organizationIds: string[]; permissions: Record<string, boolean>; user?: { name?: string; email?: string; jobTitle?: string; lastLoginAt?: string } }
export interface SocialAccount { _id: string; platform: string; name: string; url?: string; organizationId: string; status: string; health: string; tokenExpiresAt?: string; lastSyncAt?: string; lastError?: string; grantedScopes?: string[]; mode: string; createdAt: string }
export interface Media { _id: string; name?: string; type: string; format: string; bytes: number; width?: number; height?: number; durationSec?: number; folder?: string; storageKey: string; createdAt: string; organizationIds: string[] }
export interface Campaign { _id: string; name: string; organizationId: string; objective: string; status: string; startAt?: string; endAt?: string; budget?: number; currency?: string; landingPage?: string; platforms: string[]; countries: string[]; description?: string; audience?: string }
export interface Website { _id: string; name: string; url: string; technology: string; organizationId: string; status: string; modules: string[]; trackingKey: string; lastError?: string; lastCheckedAt?: string }
export interface CalItem { _id: string; title?: string; caption?: string; status: string; scheduledAt?: string; organizationIds: string[]; jobs: { platform: string; state: string }[] }
export interface Workflow { _id: string; name: string; enabled: boolean; organizationId?: string; trigger: { event: string }; steps: { kind: string; params: Record<string, unknown> }[] }
export interface ReportRun { _id: string; type: string; format: string; status: string; period?: { from: string; to: string }; schedule?: string; createdAt: string }
export interface Notice { _id: string; kind: string; title: string; body?: string; link?: string; readAt?: string; createdAt: string }
