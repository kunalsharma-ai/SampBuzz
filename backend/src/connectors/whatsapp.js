// WhatsApp Business Cloud API (Meta). PAID: every delivered template message is charged per country
// and category. Only approved templates, only to contacts with recorded opt-in, and only after a
// Console Administrator has approved spend. Otherwise the worker uses the manual export instead.
import { BaseConnector, ConnectorError } from './base.js';
import { request, sleep } from './http.js';

const E164 = /^\+[1-9]\d{7,14}$/;

export class WhatsAppConnector extends BaseConnector {
  constructor({ accessToken, phoneNumberId, approvedSpend = false, fetchImpl = fetch, pauseMs = 70 }) {
    super('whatsapp');
    this.h = { Authorization: `Bearer ${accessToken}` }; this.id = phoneNumberId; this.ok = approvedSpend; this.fetch = fetchImpl; this.pause = pauseMs;
  }
  async listTemplates(wabaId) {
    const v = process.env.META_GRAPH_VERSION || 'v21.0';
    const r = await request(this.fetch, `https://graph.facebook.com/${v}/${wabaId}/message_templates?fields=name,status,category,language&limit=200`, { headers: this.h });
    return (r.data || []).filter((t) => t.status === 'APPROVED');
  }
  // recipients: [{ phone, optInAt, optedOutAt }]; variables fill {{1}}, {{2}} … in the template body.
  async publish({ templateName, language = 'en', variables = [], recipients = [] }) {
    if (!this.ok) throw new ConnectorError('WhatsApp spend not approved by a Console Administrator', { retryable: false, code: 'paid_not_approved' });
    if (!templateName) throw new ConnectorError('An approved WhatsApp template is required', { retryable: false });
    const v = process.env.META_GRAPH_VERSION || 'v21.0';
    const eligible = recipients.filter((r) => r.optInAt && !r.optedOutAt && E164.test(r.phone));
    const out = { sent: 0, failed: 0, skipped: recipients.length - eligible.length, errors: [] };
    for (const r of eligible) {
      try {
        await request(this.fetch, `https://graph.facebook.com/${v}/${this.id}/messages`, { method: 'POST', headers: this.h, json: {
          messaging_product: 'whatsapp', to: r.phone.slice(1), type: 'template',
          template: { name: templateName, language: { code: language }, components: variables.length ? [{ type: 'body', parameters: variables.map((t) => ({ type: 'text', text: String(t) })) }] : [] },
        } });
        out.sent++;
      } catch (e) { out.failed++; if (out.errors.length < 20) out.errors.push(`${r.phone.slice(0, 5)}…: ${e.message.slice(0, 120)}`); }
      await sleep(this.pause); // stay well under per-number throughput limits
    }
    return { externalId: `wa-broadcast-${Date.now()}`, billable: true, delivery: out };
  }
}
