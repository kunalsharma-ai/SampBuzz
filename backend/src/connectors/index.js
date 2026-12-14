// Connector factory: maps a platform + stored (decrypted) credentials to its official-API connector.
// Restricted/unapproved targets use ManualExportConnector, which produces a ready-to-post package.
import { BaseConnector } from './base.js';
import { WordPressConnector } from './wordpress.js';
import { LinkedInConnector } from './linkedin.js';
import { FacebookConnector, InstagramConnector, ThreadsConnector } from './meta.js';
import { YouTubeConnector, PinterestConnector, XConnector, CustomSiteConnector } from './others.js';
import { WhatsAppConnector } from './whatsapp.js';

export class ManualExportConnector extends BaseConnector {
  async publish({ caption, media = [], link, title }) {
    return { manual: true, exportPackage: { platform: this.platform, title, caption, link, media: media.map((m) => ({ id: m.id, url: m.url, type: m.type })) } };
  }
}

// integration = { mode, baseUrl, approvedSpend, sandbox }, credentials = decrypted vault JSON, deps = { fetchImpl, loadMedia }
export function getConnector(platform, integration = {}, credentials = {}, deps = {}) {
  if (integration.mode === 'manual') return new ManualExportConnector(platform);
  const c = { ...deps, accessToken: credentials.accessToken };
  switch (platform) {
    case 'linkedin': return new LinkedInConnector(c);
    case 'facebook': return new FacebookConnector({ ...deps, pageToken: credentials.pageToken });
    case 'instagram': return new InstagramConnector({ ...deps, pageToken: credentials.pageToken });
    case 'threads': return new ThreadsConnector(c);
    case 'youtube': return new YouTubeConnector(c);
    case 'pinterest': return new PinterestConnector({ ...c, sandbox: integration.sandbox });
    case 'x': return integration.approvedSpend ? new XConnector({ ...c, approvedSpend: true }) : new ManualExportConnector('x');
    case 'whatsapp': return integration.approvedSpend && credentials.accessToken && credentials.phoneNumberId ? new WhatsAppConnector({ ...deps, accessToken: credentials.accessToken, phoneNumberId: credentials.phoneNumberId, approvedSpend: true }) : new ManualExportConnector('whatsapp');
    case 'wordpress': return new WordPressConnector({ ...deps, baseUrl: integration.baseUrl, username: credentials.username, appPassword: credentials.appPassword });
    case 'custom_site': return new CustomSiteConnector({ ...deps, apiBase: integration.baseUrl, apiKey: credentials.apiKey });
    default: return new ManualExportConnector(platform);
  }
}
