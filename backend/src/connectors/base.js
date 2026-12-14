// Common connector interface. Each provider implements what it genuinely supports;
// unsupported operations throw NotSupportedError instead of pretending to work.
export class NotSupportedError extends Error {
  constructor(platform, op) { super(`${op} is not supported by the ${platform} connector`); this.code = 'not_supported'; }
}
export class NotImplementedYetError extends Error {
  constructor(platform, phase) { super(`${platform} connector is scheduled for ${phase} and is not implemented yet`); this.code = 'not_implemented'; }
}
// Errors a worker may retry (rate limits, 5xx, network) vs. permanent (auth, validation).
export class ConnectorError extends Error {
  constructor(message, { retryable = false, code = 'connector_error', status } = {}) { super(message); this.retryable = retryable; this.code = code; this.status = status; }
}

export class BaseConnector {
  constructor(platform) { this.platform = platform; }
  async authenticate() { throw new NotSupportedError(this.platform, 'authenticate'); }
  async refreshToken() { throw new NotSupportedError(this.platform, 'refreshToken'); }
  async getAccounts() { throw new NotSupportedError(this.platform, 'getAccounts'); }
  async publish() { throw new NotSupportedError(this.platform, 'publish'); }
  async getPublishingStatus() { throw new NotSupportedError(this.platform, 'getPublishingStatus'); }
  async getAnalytics() { throw new NotSupportedError(this.platform, 'getAnalytics'); }
  async handleWebhook() { throw new NotSupportedError(this.platform, 'handleWebhook'); }
  async testConnection() { throw new NotSupportedError(this.platform, 'testConnection'); }
  async disconnect() { return { ok: true }; }
}

export function classifyHttpError(status, body = '') {
  const retryable = status === 429 || status >= 500;
  return new ConnectorError(`HTTP ${status}: ${String(body).slice(0, 300)}`, { retryable, status, code: retryable ? 'transient' : 'permanent' });
}
