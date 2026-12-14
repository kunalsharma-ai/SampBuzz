// SampGuard single sign-on (OIDC Authorization Code + PKCE). Tokens stay in session storage only.
import { UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';

export const oidc = new UserManager({
  authority: import.meta.env.VITE_OIDC_AUTHORITY,
  client_id: import.meta.env.VITE_OIDC_CLIENT_ID,
  redirect_uri: `${window.location.origin}/auth/callback`,
  post_logout_redirect_uri: window.location.origin,
  scope: import.meta.env.VITE_OIDC_SCOPE || 'openid profile email',
  response_type: 'code',
  automaticSilentRenew: true,
  userStore: new WebStorageStateStore({ store: window.sessionStorage }),
});

export const getUser = (): Promise<User | null> => oidc.getUser();
export const signIn = () => oidc.signinRedirect({ state: window.location.pathname });
export const signOut = () => oidc.signoutRedirect();
export const isConfigured = () => Boolean(import.meta.env.VITE_OIDC_AUTHORITY && import.meta.env.VITE_OIDC_CLIENT_ID);
