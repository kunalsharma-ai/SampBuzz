// Two ways to sign in: built-in SampBuzz accounts (email + password) and, when configured, SampGuard
// single sign-on (OIDC Authorization Code + PKCE). Built-in tokens live in sessionStorage, or in
// localStorage when "Keep me signed in" is ticked. SampGuard tokens stay in sessionStorage.
import { UserManager, WebStorageStateStore } from 'oidc-client-ts';

export const ssoConfigured = () => Boolean(import.meta.env.VITE_OIDC_AUTHORITY && import.meta.env.VITE_OIDC_CLIENT_ID);
export const oidc: UserManager | null = ssoConfigured() ? new UserManager({
  authority: import.meta.env.VITE_OIDC_AUTHORITY,
  client_id: import.meta.env.VITE_OIDC_CLIENT_ID,
  redirect_uri: `${window.location.origin}/auth/callback`,
  post_logout_redirect_uri: window.location.origin,
  scope: import.meta.env.VITE_OIDC_SCOPE || 'openid profile email',
  response_type: 'code',
  automaticSilentRenew: true,
  userStore: new WebStorageStateStore({ store: window.sessionStorage }),
}) : null;

const KEY = 'sb_token';
type Local = { token: string; exp: number };
function readLocal(): Local | null {
  for (const s of [sessionStorage, localStorage]) {
    try { const v = s.getItem(KEY); if (v) { const x = JSON.parse(v) as Local; if (x.exp > Date.now()) return x; s.removeItem(KEY); } } catch { /* storage blocked */ }
  }
  return null;
}
export function saveLocal(token: string, expiresIn: number, remember: boolean) {
  const v = JSON.stringify({ token, exp: Date.now() + expiresIn * 1000 - 60_000 });
  try { (remember ? localStorage : sessionStorage).setItem(KEY, v); } catch { /* storage blocked */ }
}
export function clearLocal() { try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch { /* ignore */ } }
export const usingLocal = () => !!readLocal();

// The bearer token for API calls, whichever way the person signed in.
export async function getToken(): Promise<string | null> {
  const l = readLocal(); if (l) return l.token;
  if (!oidc) return null;
  const u = await oidc.getUser();
  return u && !u.expired ? u.access_token : null;
}
export const signInSso = () => oidc?.signinRedirect({ state: window.location.pathname });
export async function signOut() {
  if (readLocal()) { clearLocal(); window.location.href = '/'; return; }
  if (oidc && (await oidc.getUser())) return oidc.signoutRedirect();
  window.location.href = '/';
}
