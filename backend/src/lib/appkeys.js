// App keys set from the admin screen (Setup → Connect apps), so no developer has to edit .env.
// Values are encrypted with the credential vault and stored one document per provider. At runtime
// they overlay process.env (same variable names), so everything that reads env keeps working and
// a value in .env is only a fallback. Secrets are never sent back to the browser — only "••••1234".
import crypto from 'node:crypto';

let overlay = {};
export const currentEnv = () => ({ ...process.env, ...overlay });
export const setOverlay = (o) => { overlay = { ...o }; };

const G = (v) => `https://graph.facebook.com/${v || 'v21.0'}`;
const txt = (k, label, hint = '', extra = {}) => ({ k, label, hint, type: 'text', ...extra });
const sec = (k, label, hint = '') => ({ k, label, hint, type: 'secret' });

// `urls` are what the admin pastes into the provider console. `paid` = stays restricted until a
// Console Administrator approves spend (Integration Center → Paid APIs).
export const PROVIDERS = [
  {
    id: 'meta', name: 'Facebook & Instagram', group: 'Social pages', uses: 'Post to Facebook Pages and Instagram business accounts, read insights',
    console: 'https://developers.facebook.com/apps',
    fields: [txt('META_APP_ID', 'App ID', 'Numbers only, from App settings → Basic', { pattern: '^\\d{6,20}$' }), sec('META_APP_SECRET', 'App secret', 'App settings → Basic → App secret → Show')],
    urls: (b) => [{ label: 'Valid OAuth redirect URI', value: `${b}/api/v1/oauth/callback/meta` }, { label: 'Second redirect URI (clients connect their own pages)', value: `${b}/api/v1/portal-oauth/callback/meta` }, { label: 'Privacy policy URL', value: 'https://www.frequentresearch.com/privacy-policy' }],
    steps: [
      'Open developers.facebook.com/apps and sign in with the Facebook account that manages your Business Manager.',
      'Create app → choose "Other" → type "Business" → pick your Business portfolio.',
      'Add the products "Facebook Login for Business" and "Instagram" (Instagram API with Facebook Login).',
      'Facebook Login for Business → Settings → paste the redirect URI shown below into "Valid OAuth Redirect URIs" and save.',
      'App settings → Basic: fill Privacy policy URL, App icon and Category, then copy the App ID and App secret into the boxes here.',
      'App Review → Permissions: request pages_show_list, pages_manage_posts, pages_read_engagement, read_insights, instagram_basic, instagram_content_publish, instagram_manage_insights, business_management. Record a short screen video of SampBuzz posting when Meta asks for one.',
      'Once approved, switch the app from Development to Live. Then go to Social Accounts → Connect → Facebook/Instagram.',
    ],
  },
  {
    id: 'threads', name: 'Threads', group: 'Social pages', uses: 'Post to Threads profiles', console: 'https://developers.facebook.com/apps',
    fields: [txt('THREADS_APP_ID', 'Threads app ID', 'Use case "Access the Threads API" → Settings'), sec('THREADS_APP_SECRET', 'Threads app secret')],
    urls: (b) => [{ label: 'Redirect callback URL', value: `${b}/api/v1/oauth/callback/threads` }],
    steps: ['In your Meta app (same as above) add the use case "Access the Threads API".', 'Use case → Settings: paste the callback URL below into Redirect callback URLs, and use it for Uninstall/Delete callbacks too.', 'Copy the Threads app ID and Threads app secret (they differ from the main App ID) into the boxes here.', 'Request threads_basic, threads_content_publish and threads_manage_insights in App Review, then switch to Live.'],
  },
  {
    id: 'linkedin', name: 'LinkedIn', group: 'Social pages', uses: 'Post to LinkedIn company pages, read page statistics', console: 'https://www.linkedin.com/developers/apps',
    fields: [txt('LINKEDIN_CLIENT_ID', 'Client ID', 'Auth tab → Client ID'), sec('LINKEDIN_CLIENT_SECRET', 'Primary client secret', 'Auth tab → Primary Client Secret')],
    urls: (b) => [{ label: 'Authorized redirect URL', value: `${b}/api/v1/oauth/callback/linkedin` }, { label: 'Second redirect URL (clients connect their own pages)', value: `${b}/api/v1/portal-oauth/callback/linkedin` }],
    steps: ['Open linkedin.com/developers/apps → Create app. Use your company page (e.g. Frequent Research) and a logo.', 'Settings tab → Verify: send the verification link to a page admin and approve it.', 'Products tab → request "Community Management API" (LinkedIn asks a few questions about your company; approval can take a few days).', 'Auth tab → add the redirect URL shown below under "Authorized redirect URLs for your app".', 'Copy the Client ID and Primary Client Secret into the boxes here, then go to Social Accounts → Connect → LinkedIn.'],
  },
  {
    id: 'google', name: 'Google (YouTube)', group: 'Social pages', uses: 'Upload to YouTube channels, read YouTube analytics; also the sign-in used by Google Ads', console: 'https://console.cloud.google.com/apis/credentials',
    fields: [txt('GOOGLE_CLIENT_ID', 'OAuth client ID', 'Ends with .apps.googleusercontent.com', { pattern: '\\.apps\\.googleusercontent\\.com$' }), sec('GOOGLE_CLIENT_SECRET', 'OAuth client secret')],
    urls: (b) => [{ label: 'Authorized redirect URI', value: `${b}/api/v1/oauth/callback/youtube` }, { label: 'Authorized JavaScript origin', value: b }],
    steps: ['Open console.cloud.google.com and create a project (e.g. "SampBuzz").', 'APIs & Services → Library: enable "YouTube Data API v3" and "YouTube Analytics API" (and "Google Ads API" if you will run Google Ads).', 'OAuth consent screen: type External, app name SampBuzz, your support email, add your domain, then Publish the app.', 'Credentials → Create credentials → OAuth client ID → Web application. Add the redirect URI and origin shown below.', 'Copy the client ID and client secret into the boxes here. YouTube upload scopes need Google verification before other people can connect.'],
  },
  {
    id: 'pinterest', name: 'Pinterest', group: 'Social pages', uses: 'Create Pins on your boards', console: 'https://developers.pinterest.com/apps/',
    fields: [txt('PINTEREST_CLIENT_ID', 'App ID'), sec('PINTEREST_CLIENT_SECRET', 'App secret key')],
    urls: (b) => [{ label: 'Redirect URI', value: `${b}/api/v1/oauth/callback/pinterest` }],
    steps: ['Open developers.pinterest.com/apps → Connect app (needs a Pinterest business account).', 'Add the redirect URI below, then copy the App ID and App secret key here.', 'New apps get "Trial" access (Pins are visible only to you); request Standard access from the app page.'],
  },
  {
    id: 'x', name: 'X (Twitter)', group: 'Social pages', paid: true, uses: 'Post to X — every post is billed by X (pay per use)', console: 'https://developer.x.com/en/portal/dashboard',
    fields: [txt('X_CLIENT_ID', 'OAuth 2.0 Client ID'), sec('X_CLIENT_SECRET', 'OAuth 2.0 Client Secret')],
    urls: (b) => [{ label: 'Callback URI / Redirect URL', value: `${b}/api/v1/oauth/callback/x` }, { label: 'Website URL', value: b }],
    steps: ['Open the X developer portal and create a Project and App; add a payment method for pay-per-use.', 'App → User authentication settings: type "Web App", permissions "Read and write", paste the callback URL below.', 'Keys and tokens → OAuth 2.0 Client ID and Client Secret → copy them here.', 'Approve spend for X in Integration Center → Paid APIs; until then posts for X are prepared as a manual package.'],
  },
  {
    id: 'whatsapp', name: 'WhatsApp Business (Cloud API)', group: 'Messaging', paid: true, uses: 'Send approved template messages to opted-in members and WhatsApp Audience contacts; Meta bills per conversation', console: 'https://business.facebook.com/wa/manage/home/',
    fields: [txt('WHATSAPP_PHONE_NUMBER_ID', 'Phone number ID', 'WhatsApp → API Setup → Phone number ID (not the phone number)', { pattern: '^\\d{6,20}$' }), txt('WHATSAPP_WABA_ID', 'WhatsApp Business Account ID', 'Needed to read your approved templates', { pattern: '^\\d{6,20}$' }), sec('WHATSAPP_TOKEN', 'Permanent access token', 'System user token with whatsapp_business_messaging + whatsapp_business_management'), sec('WHATSAPP_APP_SECRET', 'App secret', 'Same as the Meta App secret; used to verify webhooks'), txt('WHATSAPP_VERIFY_TOKEN', 'Webhook verify token', 'Any random text — press Generate', { generate: true })],
    urls: (b) => [{ label: 'Webhook callback URL', value: `${b}/api/v1/webhooks/whatsapp` }],
    steps: ['In your Meta app add the product "WhatsApp" and connect (or create) the WhatsApp Business Account for your brand number.', 'Business settings → System users → Add an admin system user → Add assets (the app and the WhatsApp account) → Generate token with whatsapp_business_messaging and whatsapp_business_management, expiry "Never". Copy it here.', 'WhatsApp → API Setup: copy the Phone number ID and WhatsApp Business Account ID here.', 'WhatsApp → Configuration → Webhook: paste the callback URL below and the verify token from here, then subscribe to "messages".', 'Create your marketing templates in WhatsApp Manager and wait for Meta to approve them — SampBuzz only sends approved templates.', 'Add a payment method in WhatsApp Manager, then approve spend for WhatsApp in Integration Center → Paid APIs.'],
  },
  {
    id: 'ai', name: 'AI tools (self-hosted)', group: 'AI (optional)', uses: 'Background removal, headline ideas and translation in the Design Editor — open-source models on your own server, no paid AI',
    fields: [txt('AI_REMBG_URL', 'Background removal service', 'Leave empty for the built-in one: http://ai-rembg:7000'), txt('AI_LLM_URL', 'Headline model service', 'Leave empty for the built-in one: http://ai-llm:11434'), txt('AI_LLM_MODEL', 'Headline model name', 'Default qwen2.5:3b (about 2 GB RAM)'), txt('AI_TRANSLATE_URL', 'Translation service', 'Leave empty for the built-in one: http://ai-translate:5000')],
    urls: () => [],
    steps: ['On the server, start the AI services once: ./scripts/deploy-ai.sh (creates the ai stack; needs the ai-stack Docker network; downloads the open-source models; needs about 6 GB of free RAM in total).', 'Download the headline model once: ./scripts/stack.sh ai model', 'Press Test connection here — it shows which of the three models are answering.', 'In the Design Editor → AI, a super-workspace admin switches AI tools on for the workspace. Until then the editor stays AI-free.'],
  },
  {
    id: 'login_google', name: 'Sign in with Google', group: 'Sign-in (optional)', uses: 'Lets people sign up and sign in with their Google account — no password to remember', console: 'https://console.cloud.google.com/apis/credentials',
    fields: [txt('GOOGLE_LOGIN_CLIENT_ID', 'OAuth client ID', 'Ends with .apps.googleusercontent.com', { pattern: '\\.apps\\.googleusercontent\\.com$' }), sec('GOOGLE_LOGIN_CLIENT_SECRET', 'OAuth client secret')],
    urls: (b) => [{ label: 'Authorized redirect URI', value: `${b}/api/v1/auth/social/google/callback` }, { label: 'Authorized JavaScript origin', value: b }],
    steps: ['Open console.cloud.google.com (you can use the same project as YouTube).', 'OAuth consent screen: External, app name SampBuzz, support email, your domain; scopes: openid, email, profile (these need no Google review). Publish the app.', 'Credentials → Create credentials → OAuth client ID → Web application, name "SampBuzz sign-in". Add the redirect URI and origin shown below.', 'Copy the client ID and secret here and press Save & test connection.', 'In Sign-up & login, switch on "Sign in with Google".'],
  },
  {
    id: 'login_microsoft', name: 'Sign in with Microsoft', group: 'Sign-in (optional)', uses: 'Lets people sign in with Microsoft 365 / Outlook accounts', console: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
    fields: [txt('MS_LOGIN_CLIENT_ID', 'Application (client) ID', 'A GUID from the app overview page', { pattern: '^[0-9a-fA-F-]{36}$' }), sec('MS_LOGIN_CLIENT_SECRET', 'Client secret value', 'Copy the secret VALUE (not the secret ID)'), txt('MS_LOGIN_TENANT', 'Who can sign in', 'common = any Microsoft account · your tenant ID or domain = only your organisation')],
    urls: (b) => [{ label: 'Redirect URI (type: Web)', value: `${b}/api/v1/auth/social/microsoft/callback` }],
    steps: ['Open entra.microsoft.com → App registrations → New registration. Name: SampBuzz sign-in.', 'Supported account types: "Accounts in any organizational directory and personal Microsoft accounts" (or only your organisation).', 'Redirect URI: platform Web, paste the URI shown below. Register.', 'Certificates & secrets → New client secret → copy the VALUE. Copy the Application (client) ID from Overview.', 'Paste both here. "Who can sign in": common for everyone, or your tenant ID/domain for staff only. Save & test.', 'In Sign-up & login, switch on "Sign in with Microsoft".'],
  },
  {
    id: 'madp', name: 'MADP (panel members)', group: 'Messaging', uses: 'Turn2Opinion, MyFrequentRewards and MyHealthOpinions members and their consent arrive automatically from MADP',
    fields: [txt('MADP_INBOUND_KEY', 'Key for MADP → SampBuzz', 'Press Generate and give it to the MADP team', { generate: true })],
    urls: (b) => [{ label: 'Member sync URL (MADP calls this)', value: `${b}/api/v1/madp/members` }],
    steps: ['Mark this workspace as “Panel network” (top of this page).', 'Press Generate, Save, and give the key and the sync URL to the MADP team together with docs/MADP.md from the SampBuzz code.', 'MADP sends each member when they join, update their profile or change consent, plus a nightly full sync.', 'Check Ads Manager → Audience Builder: it shows the last sync time and how many members arrived.'],
  },
  {
    id: 'sampconnect', name: 'SampConnect', group: 'Messaging', uses: 'Ads inside the SampConnect app, sponsored messages to opted-in members, and member sync from SampConnect client workspaces',
    fields: [txt('SAMPCONNECT_API_URL', 'SampConnect API base URL', 'e.g. https://api.sampconnect.com — your SampConnect team gives this'), sec('SAMPCONNECT_API_KEY', 'Key for SampBuzz → SampConnect', 'SampConnect checks this on /sampbuzz/messages'), txt('SAMPCONNECT_INBOUND_KEY', 'Key for SampConnect → SampBuzz', 'Press Generate and give it to the SampConnect team', { generate: true })],
    urls: (b) => [{ label: 'Member sync URL (SampConnect calls this)', value: `${b}/api/v1/sc/members` }, { label: 'Delivery & opt-out webhook', value: `${b}/api/v1/webhooks/sampconnect` }, { label: 'In-app ads URL (SampConnect server calls this)', value: `${b}/api/v1/ads/app/serve` }],
    steps: ['In Ads Manager → Placement Designer, add SampConnect as an app (“Add app”). Copy the app key it shows once — it goes only on the SampConnect server.', 'Give the SampConnect team the file docs/SAMPCONNECT.md from the SampBuzz code. It lists the four calls: in-app ads, events, member sync and sponsored messages.', 'Ask them for their API base URL and a key, and paste both here. Press Generate for the inbound key and send it to them.', 'Press Save & test connection — SampBuzz calls GET /sampbuzz/ping on SampConnect.', 'For each company that buys a SampConnect workspace: create a SampBuzz workspace for them (Console Admin) and set its type to “SampConnect client” with their SampConnect workspace id.'],
  },
  {
    id: 'email', name: 'Email (MailHub or SMTP)', group: 'Messaging', uses: 'Send email ads and notifications to opted-in members',
    fields: [{ k: 'EMAIL_MODE', label: 'Send through', type: 'select', options: [['mailhub', 'MailHub / any HTTP mail API'], ['smtp', 'SMTP server']] }, txt('EMAIL_API_URL', 'MailHub send URL', 'e.g. https://mail.frequentresearch.com/api/v1/send', { when: ['EMAIL_MODE', 'mailhub'] }), sec('EMAIL_API_KEY', 'MailHub API key'), txt('SMTP_HOST', 'SMTP host', 'e.g. smtp.zoho.in', { when: ['EMAIL_MODE', 'smtp'] }), txt('SMTP_PORT', 'SMTP port', '587 (STARTTLS) or 465 (SSL)', { when: ['EMAIL_MODE', 'smtp'], pattern: '^\\d{2,5}$' }), txt('SMTP_USER', 'SMTP username', '', { when: ['EMAIL_MODE', 'smtp'] }), sec('SMTP_PASS', 'SMTP password / app password'), txt('EMAIL_FROM', 'From address', 'e.g. Turn2Opinion <offers@turn2opinion.com>'), txt('EMAIL_REPLY_TO', 'Reply-to (optional)')],
    urls: (b) => [{ label: 'Unsubscribe link base (added to every email)', value: `${b}/api/v1/u/` }],
    steps: ['MailHub: open MailHub → API keys → create a key with "send" permission, and copy the send URL and key here.', 'SMTP instead: use your mail provider\'s SMTP host, port 587 and an app password (Zoho: Settings → Security → App passwords).', 'Set up SPF, DKIM and DMARC for the sending domain so emails don\'t land in spam.', 'Press "Send test" to email yourself, then check it arrived.'],
  },
  {
    id: 'razorpay', name: 'Razorpay', group: 'Payments', paid: true, uses: 'Clients add money to their ad wallet online; Razorpay keeps its fee per payment', console: 'https://dashboard.razorpay.com/app/website-app-settings/api-keys',
    fields: [txt('RAZORPAY_KEY_ID', 'Key ID', 'Starts with rzp_live_ (or rzp_test_ for testing)', { pattern: '^rzp_(live|test)_' }), sec('RAZORPAY_KEY_SECRET', 'Key secret'), txt('RAZORPAY_WEBHOOK_SECRET', 'Webhook secret', 'Any random text — press Generate, then paste the same in Razorpay', { generate: true })],
    urls: (b) => [{ label: 'Webhook URL (event: payment.captured)', value: `${b}/api/v1/pay/razorpay/webhook` }],
    steps: ['Razorpay Dashboard → Account & Settings → API keys → Generate key. Copy the Key ID and Key secret here (the secret is shown only once).', 'Account & Settings → Webhooks → Add new webhook: paste the URL below, the webhook secret from here, and tick the event "payment.captured".', 'Start with test keys (rzp_test_…) and make a test top-up from the client portal; switch to live keys when it works.', 'Approve Razorpay in Integration Center → Paid APIs to show "Add money online" to clients.'],
  },
  {
    id: 'meta_ads', name: 'Meta Ads (Facebook & Instagram ads)', group: 'Paid social ads', paid: true, uses: 'Create and track paid campaigns on Facebook and Instagram for clients; ad spend is billed by Meta', console: 'https://business.facebook.com/settings/ad-accounts',
    fields: [txt('META_ADS_ACCOUNT_ID', 'Ad account ID', 'Numbers only, without "act_"', { pattern: '^\\d{6,20}$' }), sec('META_ADS_TOKEN', 'System user token', 'Token with ads_management, ads_read and pages_read_engagement'), txt('META_ADS_PAGE_ID', 'Facebook Page ID the ads run from', 'Page settings → About → Page ID', { pattern: '^\\d{6,20}$' }), txt('META_ADS_IG_ID', 'Instagram account ID (optional)', 'To show the ads from your Instagram account')],
    urls: () => [],
    steps: ['In your Meta app add the product "Marketing API".', 'Business settings → System users → your admin system user → Add assets → the ad account (Manage campaigns).', 'Generate a token with ads_management and ads_read, expiry "Never", and copy it here with the ad account ID.', 'Request "Ads Management Standard Access" in App Review when you manage ads for client accounts.', 'Approve spend in Integration Center → Paid APIs.'],
  },
  {
    id: 'google_ads', name: 'Google Ads', group: 'Paid social ads', paid: true, uses: 'Create and track Google Search campaigns for clients; ad spend is billed by Google', console: 'https://ads.google.com/aw/apicenter', oauth: 'google_ads',
    fields: [sec('GOOGLE_ADS_DEVELOPER_TOKEN', 'Developer token', 'Google Ads manager account → Tools → API Center'), txt('GOOGLE_ADS_LOGIN_CUSTOMER_ID', 'Manager account ID', '10 digits, no dashes', { pattern: '^\\d{10}$' }), txt('GOOGLE_ADS_CUSTOMER_ID', 'Ad account (customer) ID to run ads in', '10 digits, no dashes', { pattern: '^\\d{10}$' }), sec('GOOGLE_ADS_REFRESH_TOKEN', 'Sign-in token', 'Filled in by the “Sign in with Google” button')],
    urls: (b) => [{ label: 'Authorized redirect URI (add to the Google OAuth client)', value: `${b}/api/v1/setup-oauth/callback/google_ads` }],
    steps: ['Sign in to your Google Ads manager (MCC) account → Tools → API Center → apply for a developer token (“Basic access” for live accounts).', 'Copy the developer token, the 10-digit manager account ID and the ad account ID to run client ads in.', 'In Google Cloud (same project as “Google (YouTube)”), enable “Google Ads API” and add the redirect URI below to the OAuth client.', 'Press Save, then “Sign in with Google” with a user who can manage the ad account — the sign-in token is saved automatically.', 'Approve spend below, then add “Paid social → Google” to a campaign.'],
  },
  {
    id: 'linkedin_ads', name: 'LinkedIn Ads', group: 'Paid social ads', paid: true, uses: 'Create and track LinkedIn sponsored content for clients; ad spend is billed by LinkedIn', console: 'https://www.linkedin.com/developers/apps', oauth: 'linkedin_ads',
    fields: [txt('LINKEDIN_ADS_ACCOUNT_ID', 'Ad account ID', 'Campaign Manager → account number', { pattern: '^\\d{5,15}$' }), txt('LINKEDIN_ADS_ORG_ID', 'Company page ID the ads run from', 'The number in your LinkedIn company admin URL', { pattern: '^\\d{3,15}$' }), sec('LINKEDIN_ADS_TOKEN', 'Sign-in token', 'Filled in by the “Sign in with LinkedIn” button'), sec('LINKEDIN_ADS_REFRESH_TOKEN', 'Refresh token', 'Filled in automatically when LinkedIn provides one')],
    urls: (b) => [{ label: 'Authorized redirect URL (add in the LinkedIn app → Auth)', value: `${b}/api/v1/setup-oauth/callback/linkedin_ads` }],
    steps: ['In your LinkedIn app (set up above) → Products → request “Advertising API”.', 'Campaign Manager → make sure your LinkedIn profile is an Account manager on the ad account; copy the account number and your company page ID here.', 'Add the redirect URL below in the LinkedIn app → Auth.', 'Press Save, then “Sign in with LinkedIn” — the token is saved automatically (LinkedIn tokens last 60 days; SampBuzz reminds you to sign in again).', 'Approve spend below, then add “Paid social → LinkedIn” to a campaign.'],
  },
];
export const PROVIDER = Object.fromEntries(PROVIDERS.map((p) => [p.id, p]));
const ALL_KEYS = new Set(PROVIDERS.flatMap((p) => p.fields.map((f) => f.k)));

const mask = (v) => (v ? `••••${String(v).slice(-4)}` : '');
const basic = (a, b) => 'Basic ' + Buffer.from(`${a}:${b}`).toString('base64');
async function hit(fetchImpl, url, opts = {}) {
  try { const r = await fetchImpl(url, opts); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { /* not json */ } return { status: r.status, j, t }; }
  catch (e) { return { status: 0, j: {}, t: e.message }; }
}
const errText = (j, t) => j?.error?.message || j?.error_description || j?.error?.description || (typeof j?.error === 'string' ? j.error : '') || String(t || '').slice(0, 160);
const ok = (message) => ({ ok: true, message });
const fail = (message) => ({ ok: false, message });
const partial = (message) => ({ ok: 'partial', message });

// Each test calls an official endpoint that proves the keys are right without posting anything.
// OAuth apps: exchanging a dummy code returns "invalid_client" only when the ID/secret are wrong.
async function oauthProbe(fetchImpl, url, form, headers = {}) {
  const r = await hit(fetchImpl, url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(form).toString() });
  const e = `${r.j?.error || ''} ${r.j?.error_description || ''} ${r.t}`.toLowerCase();
  if (r.status === 0) return fail(`Could not reach the provider: ${r.t}`);
  if (/invalid_client|unauthorized_client|client authentication failed|client_id.*(invalid|not found)/.test(e)) return fail('The provider rejected this client ID / secret. Copy them again from the console.');
  if (/invalid_grant|invalid_request|code/.test(e) || r.status === 200) return ok('Client ID and secret accepted. Now connect an account from Social Accounts.');
  return partial(`Saved. The provider answered: ${errText(r.j, r.t)}. The real check happens when you connect an account.`);
}

export async function testProvider(id, env, { fetchImpl = fetch, sendMail } = {}) {
  const v = (k) => env[k] || '';
  const p = PROVIDER[id];
  if (!p) return fail('Unknown app');
  const missing = p.fields.filter((f) => !f.when || v(f.when[0]) === f.when[1]).filter((f) => !['EMAIL_REPLY_TO', 'META_ADS_IG_ID', 'LINKEDIN_ADS_REFRESH_TOKEN', 'MS_LOGIN_TENANT'].includes(f.k) && !f.k.startsWith('AI_') && !(f.k === 'EMAIL_API_KEY' && v('EMAIL_MODE') === 'smtp') && !(f.k === 'SMTP_PASS' && v('EMAIL_MODE') !== 'smtp') && f.k !== 'EMAIL_MODE').filter((f) => !v(f.k));
  if (missing.length) return fail(`Fill in: ${missing.map((f) => f.label).join(', ')}`);
  const gv = env.META_GRAPH_VERSION;
  switch (id) {
    case 'meta': {
      const r = await hit(fetchImpl, `${G(gv)}/oauth/access_token?${new URLSearchParams({ client_id: v('META_APP_ID'), client_secret: v('META_APP_SECRET'), grant_type: 'client_credentials' })}`);
      return r.j.access_token ? ok('App ID and secret are correct.') : fail(`Meta says: ${errText(r.j, r.t)}`);
    }
    case 'threads': return oauthProbe(fetchImpl, 'https://graph.threads.net/oauth/access_token', { client_id: v('THREADS_APP_ID'), client_secret: v('THREADS_APP_SECRET'), grant_type: 'authorization_code', code: 'sampbuzz-check', redirect_uri: 'https://example.com' });
    case 'linkedin': return oauthProbe(fetchImpl, 'https://www.linkedin.com/oauth/v2/accessToken', { grant_type: 'authorization_code', code: 'sampbuzz-check', redirect_uri: 'https://example.com', client_id: v('LINKEDIN_CLIENT_ID'), client_secret: v('LINKEDIN_CLIENT_SECRET') });
    case 'google': return oauthProbe(fetchImpl, 'https://oauth2.googleapis.com/token', { grant_type: 'authorization_code', code: 'sampbuzz-check', redirect_uri: 'https://example.com', client_id: v('GOOGLE_CLIENT_ID'), client_secret: v('GOOGLE_CLIENT_SECRET') });
    case 'pinterest': return oauthProbe(fetchImpl, 'https://api.pinterest.com/v5/oauth/token', { grant_type: 'authorization_code', code: 'sampbuzz-check', redirect_uri: 'https://example.com' }, { Authorization: basic(v('PINTEREST_CLIENT_ID'), v('PINTEREST_CLIENT_SECRET')) });
    case 'x': return oauthProbe(fetchImpl, 'https://api.x.com/2/oauth2/token', { grant_type: 'authorization_code', code: 'sampbuzz-check', redirect_uri: 'https://example.com', code_verifier: 'x'.repeat(43), client_id: v('X_CLIENT_ID') }, { Authorization: basic(v('X_CLIENT_ID'), v('X_CLIENT_SECRET')) });
    case 'whatsapp': {
      const r = await hit(fetchImpl, `${G(gv)}/${v('WHATSAPP_PHONE_NUMBER_ID')}?fields=display_phone_number,verified_name,quality_rating`, { headers: { Authorization: `Bearer ${v('WHATSAPP_TOKEN')}` } });
      if (!r.j.display_phone_number) return fail(`Meta says: ${errText(r.j, r.t)}`);
      const t = await hit(fetchImpl, `${G(gv)}/${v('WHATSAPP_WABA_ID')}/message_templates?fields=name,status&limit=100`, { headers: { Authorization: `Bearer ${v('WHATSAPP_TOKEN')}` } });
      const approved = (t.j.data || []).filter((x) => x.status === 'APPROVED').length;
      return t.j.data ? ok(`Connected to ${r.j.verified_name || ''} (${r.j.display_phone_number}), quality ${r.j.quality_rating || 'unknown'}. Approved templates: ${approved}.`) : partial(`Phone number works (${r.j.display_phone_number}) but templates could not be read: ${errText(t.j, t.t)}. Check the WhatsApp Business Account ID.`);
    }
    case 'razorpay': {
      const r = await hit(fetchImpl, 'https://api.razorpay.com/v1/orders?count=1', { headers: { Authorization: basic(v('RAZORPAY_KEY_ID'), v('RAZORPAY_KEY_SECRET')) } });
      return r.status === 200 ? ok(`Keys are correct (${v('RAZORPAY_KEY_ID').startsWith('rzp_test_') ? 'TEST mode — no real money' : 'LIVE mode'}).`) : fail(`Razorpay says: ${errText(r.j, r.t)}`);
    }
    case 'meta_ads': {
      const r = await hit(fetchImpl, `${G(gv)}/act_${v('META_ADS_ACCOUNT_ID')}?fields=name,account_status,currency`, { headers: { Authorization: `Bearer ${v('META_ADS_TOKEN')}` } });
      const st = { 1: 'active', 2: 'disabled', 3: 'unsettled', 7: 'pending review', 9: 'in grace period', 101: 'closed' };
      return r.j.name ? (r.j.account_status === 1 ? ok(`Ad account "${r.j.name}" (${r.j.currency}) is active.`) : partial(`Ad account "${r.j.name}" found but it is ${st[r.j.account_status] || 'not active'}.`)) : fail(`Meta says: ${errText(r.j, r.t)}`);
    }
    case 'sampconnect': {
      const r = await hit(fetchImpl, `${v('SAMPCONNECT_API_URL').replace(/\/$/, '')}/sampbuzz/ping`, { headers: { Authorization: `Bearer ${v('SAMPCONNECT_API_KEY')}` } });
      return r.status === 200 && r.j.ok ? ok(`Connected to SampConnect${r.j.name ? ` (${r.j.name})` : ''}.`) : r.status === 401 || r.status === 403 ? fail('SampConnect refused the key. Check the key for SampBuzz → SampConnect.') : fail(`SampConnect answered ${r.status || 'nothing'}: ${errText(r.j, r.t)}`);
    }
    case 'ai': {
      const u = { rembg: (v('AI_REMBG_URL') || v('REMBG_URL') || 'http://ai-rembg:7000').replace(/\/$/, ''), llm: (v('AI_LLM_URL') || v('OLLAMA_URL') || 'http://ai-llm:11434').replace(/\/$/, ''), tr: (v('AI_TRANSLATE_URL') || v('TRANSLATE_URL') || 'http://ai-translate:5000').replace(/\/$/, ''), model: v('AI_LLM_MODEL') || 'qwen2.5:3b' };
      const a = await hit(fetchImpl, `${u.rembg}/api`), b = await hit(fetchImpl, `${u.llm}/api/tags`), c = await hit(fetchImpl, `${u.tr}/languages`);
      const hasModel = (b.j.models || []).some((m) => m.name === u.model || String(m.name).startsWith(`${u.model}:`));
      const parts = [`Background removal: ${a.status === 200 ? 'ready' : 'not running'}`, `Headlines: ${b.status === 200 ? (hasModel ? 'ready' : `running, but run “ollama pull ${u.model}”`) : 'not running'}`, `Translation: ${c.status === 200 ? 'ready' : 'not running'}`];
      const n = [a.status === 200, b.status === 200 && hasModel, c.status === 200].filter(Boolean).length;
      return n === 3 ? ok(parts.join(' · ')) : n ? partial(parts.join(' · ')) : fail(`${parts.join(' · ')}. Start them with: ./scripts/deploy-ai.sh`);
    }
    case 'login_google': {
      const r = await oauthProbe(fetchImpl, 'https://oauth2.googleapis.com/token', { grant_type: 'authorization_code', code: 'sampbuzz-test', redirect_uri: 'https://example.com', client_id: v('GOOGLE_LOGIN_CLIENT_ID'), client_secret: v('GOOGLE_LOGIN_CLIENT_SECRET') });
      return r.ok === true ? ok('Client ID and secret accepted. Switch on "Sign in with Google" in Sign-up & login.') : r;
    }
    case 'login_microsoft': {
      const t = v('MS_LOGIN_TENANT') || 'common';
      const d = await hit(fetchImpl, `https://login.microsoftonline.com/${encodeURIComponent(t)}/v2.0/.well-known/openid-configuration`);
      if (d.status !== 200) return fail(`Microsoft does not recognise "${t}" as a tenant. Use common, organizations, your tenant ID or your domain.`);
      const r = await oauthProbe(fetchImpl, `https://login.microsoftonline.com/${encodeURIComponent(t)}/oauth2/v2.0/token`, { grant_type: 'authorization_code', code: 'sampbuzz-test', redirect_uri: 'https://example.com', client_id: v('MS_LOGIN_CLIENT_ID'), client_secret: v('MS_LOGIN_CLIENT_SECRET'), scope: 'openid' });
      return r.ok === true ? ok('Application ID and secret accepted. Switch on "Sign in with Microsoft" in Sign-up & login.') : r;
    }
    case 'madp': return partial('Saved. MADP calls SampBuzz, so the check is the “last sync” time shown in Audience Builder after MADP sends members.');
    case 'google_ads': {
      const t = await hit(fetchImpl, 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: v('GOOGLE_ADS_REFRESH_TOKEN'), client_id: v('GOOGLE_CLIENT_ID'), client_secret: v('GOOGLE_CLIENT_SECRET') }).toString() });
      if (!t.j.access_token) return fail(`Google sign-in failed: ${errText(t.j, t.t)}. Press “Sign in with Google” again.`);
      const r = await hit(fetchImpl, `https://googleads.googleapis.com/${env.GOOGLE_ADS_API_VERSION || 'v18'}/customers/${v('GOOGLE_ADS_CUSTOMER_ID')}/googleAds:search`, { method: 'POST', headers: { Authorization: `Bearer ${t.j.access_token}`, 'developer-token': v('GOOGLE_ADS_DEVELOPER_TOKEN'), 'login-customer-id': v('GOOGLE_ADS_LOGIN_CUSTOMER_ID'), 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'SELECT customer.descriptive_name, customer.currency_code FROM customer LIMIT 1' }) });
      const c = r.j.results?.[0]?.customer;
      return c ? ok(`Connected to Google Ads account “${c.descriptiveName}” (${c.currencyCode}).`) : fail(`Google Ads says: ${errText(Array.isArray(r.j) ? r.j[0] : r.j, r.t)}`);
    }
    case 'linkedin_ads': {
      const r = await hit(fetchImpl, `https://api.linkedin.com/rest/adAccounts/${v('LINKEDIN_ADS_ACCOUNT_ID')}`, { headers: { Authorization: `Bearer ${v('LINKEDIN_ADS_TOKEN')}`, 'LinkedIn-Version': env.LINKEDIN_API_VERSION || '202411', 'X-Restli-Protocol-Version': '2.0.0' } });
      return r.j.name ? (r.j.status === 'ACTIVE' ? ok(`Ad account “${r.j.name}” (${r.j.currency}) is active.`) : partial(`Ad account “${r.j.name}” found but it is ${r.j.status}.`)) : fail(`LinkedIn says: ${errText(r.j, r.t)}. Press “Sign in with LinkedIn” again.`);
    }
    case 'email': {
      if (!sendMail) return partial('Saved. Use "Send test" to check delivery.');
      try { await sendMail(); return ok('Test email sent. Check the inbox (and spam folder) of your sign-in email.'); }
      catch (e) { return fail(`Could not send: ${e.message}`); }
    }
    default: return fail('No test for this app');
  }
}

// store: ads store (collection "appKeys"), one doc per provider: { provider, cipher, updatedBy, lastTest }
export function createAppKeys({ store, vault }) {
  const C = () => store.col('appKeys');
  const read = (d) => { try { return d?.cipher ? JSON.parse(vault.decrypt(d.cipher)) : {}; } catch { return {}; } };
  async function load() {
    const docs = await C().find({});
    const o = {};
    for (const d of docs) Object.assign(o, read(d));
    setOverlay(o);
    return o;
  }
  async function list(baseUrl) {
    const docs = Object.fromEntries((await C().find({})).map((d) => [d.provider, d]));
    const env = currentEnv();
    return PROVIDERS.map((p) => {
      const saved = read(docs[p.id]);
      const fields = p.fields.map(({ k, label, hint, type, options, pattern, when, generate }) => {
        const val = saved[k] ?? process.env[k] ?? '';
        return { k, label, hint, type, options, pattern, when, generate, set: !!val, fromEnv: !saved[k] && !!process.env[k], value: type === 'secret' ? mask(val) : val };
      });
      const filled = fields.filter((f) => f.set).length;
      return { id: p.id, name: p.name, group: p.group, uses: p.uses, paid: !!p.paid, console: p.console, oauth: p.oauth || null, steps: p.steps, urls: p.urls(baseUrl), fields, configured: filled > 0, complete: p.id === 'ai' || p.fields.every((f) => f.type === 'select' || ['EMAIL_REPLY_TO', 'META_ADS_IG_ID', 'LINKEDIN_ADS_REFRESH_TOKEN', 'MS_LOGIN_TENANT'].includes(f.k) || f.when || ['EMAIL_API_KEY', 'SMTP_PASS'].includes(f.k) || !!(saved[f.k] ?? env[f.k])), lastTest: docs[p.id]?.lastTest || null, updatedAt: docs[p.id]?.updatedAt || null, updatedBy: docs[p.id]?.updatedBy || null };
    });
  }
  // values: { KEY: 'new value' }. Empty string for a secret keeps the old value; null clears it.
  async function save(id, values, userId) {
    const p = PROVIDER[id];
    const cur = await C().findOne({ provider: id });
    const next = { ...read(cur) };
    for (const f of p.fields) {
      if (!(f.k in values)) continue;
      const raw = values[f.k];
      if (raw === null) { delete next[f.k]; continue; }
      const s = String(raw).trim();
      if (!s && f.type === 'secret') continue;
      if (!s) { delete next[f.k]; continue; }
      if (f.pattern && !new RegExp(f.pattern).test(s)) { const e = new Error(`${f.label}: ${f.hint || 'wrong format'}`); e.status = 400; throw e; }
      if (s.length > 4000) { const e = new Error(`${f.label} is too long`); e.status = 400; throw e; }
      next[f.k] = s;
    }
    for (const k of Object.keys(next)) if (!ALL_KEYS.has(k)) delete next[k];
    const patch = { provider: id, cipher: vault.encrypt(JSON.stringify(next)), updatedBy: userId, updatedAt: new Date(), lastTest: null };
    if (cur) await C().update({ _id: cur._id }, patch); else await C().create(patch);
    await load();
  }
  async function remove(id) { const cur = await C().findOne({ provider: id }); if (cur) await C().update({ _id: cur._id }, { cipher: vault.encrypt('{}'), lastTest: null, updatedAt: new Date() }); await load(); }
  async function recordTest(id, result) { const cur = await C().findOne({ provider: id }); const lastTest = { ...result, at: new Date() }; if (cur) await C().update({ _id: cur._id }, { lastTest }); else await C().create({ provider: id, cipher: vault.encrypt('{}'), lastTest }); return lastTest; }
  return { load, list, save, remove, recordTest };
}

export const randomSecret = () => crypto.randomBytes(24).toString('base64url');
