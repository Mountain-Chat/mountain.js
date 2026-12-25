'use strict';

const { httpUrl, normalizeBaseUrl, DEFAULT_BASE_URL } = require('./urls');
const { APIError, MountainError } = require('./errors');
const { createHash, randomBytes } = require('node:crypto');

class OAuth2Client {
  // Server-side helper. Never expose clientSecret in browser code.
  constructor(clientId, clientSecret, { baseUrl = DEFAULT_BASE_URL, timeout = 15000, fetchImpl = globalThis.fetch } = {}) {
    if (typeof clientId !== 'string' || !clientId.trim()) throw new TypeError('clientId must not be empty');
    if (typeof clientSecret !== 'string' || !clientSecret.trim()) throw new TypeError('clientSecret must not be empty');
    if (typeof fetchImpl !== 'function') throw new TypeError('A Fetch API implementation is required');
    this.clientId = clientId;
    this._clientSecret = clientSecret;
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.timeout = timeout;
    this._fetch = fetchImpl;
  }

  static createPkcePair() {
    const verifier = randomBytes(64).toString('base64url').slice(0, 96);
    const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');
    return { verifier, challenge };
  }

  authorizationUrl(redirectUri, { state, scopes = ['identify'], integrationType } = {}) {
    if (typeof state !== 'string' || state.length < 16) throw new TypeError('state must be a random string of at least 16 characters');
    let callback;
    try { callback = new URL(redirectUri); } catch { throw new TypeError('redirectUri must be an absolute URL'); }
    const localHttp = callback.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(callback.hostname);
    if ((callback.protocol !== 'https:' && !localHttp) || callback.username || callback.password || callback.hash) {
      throw new TypeError('redirectUri must use HTTPS (HTTP is allowed for localhost), without credentials or fragments');
    }
    if (!Array.isArray(scopes) || !scopes.length || scopes.some((scope) => scope !== 'identify')) {
      throw new TypeError('supported user OAuth scopes are: identify');
    }
    const pair = OAuth2Client.createPkcePair();
    const origin = new URL(this.baseUrl).origin;
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: redirectUri,
      scope: [...new Set(scopes)].join(' '),
      state,
      code_challenge: pair.challenge,
      code_challenge_method: 'S256',
    });
    if (integrationType !== undefined) params.set('integration_type', String(integrationType));
    return { url: origin + '/oauth2/authorize?' + params.toString(), codeVerifier: pair.verifier };
  }

  async _postForm(path, values) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeout);
    try {
      const basic = Buffer.from(this.clientId + ':' + this._clientSecret, 'utf8').toString('base64');
      const response = await this._fetch(httpUrl(this.baseUrl, path), {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + basic },
        body: new URLSearchParams(values),
        redirect: 'manual',
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new APIError(response.status, payload.error || 'oauth_error', payload.error_description || payload.message || 'OAuth2 request failed');
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new MountainError('Mountain returned an invalid OAuth2 response');
      return payload;
    } finally {
      clearTimeout(timeout);
    }
  }

  exchangeCode(code, redirectUri, { codeVerifier } = {}) {
    if (!code || !redirectUri) throw new TypeError('code and redirectUri are required');
    const values = { grant_type: 'authorization_code', client_id: this.clientId, client_secret: this._clientSecret, code, redirect_uri: redirectUri };
    if (codeVerifier) values.code_verifier = codeVerifier;
    return this._postForm('oauth2/token', values);
  }

  refresh(refreshToken) {
    if (!refreshToken) throw new TypeError('refreshToken is required');
    return this._postForm('oauth2/token', {
      grant_type: 'refresh_token', client_id: this.clientId, client_secret: this._clientSecret, refresh_token: refreshToken,
    });
  }

  revoke(token) {
    if (!token) throw new TypeError('token is required');
    return this._postForm('oauth2/revoke', { client_id: this.clientId, client_secret: this._clientSecret, token });
  }

  async fetchCurrentUser(accessToken) {
    if (!accessToken) throw new TypeError('accessToken is required');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeout);
    try {
      const response = await this._fetch(httpUrl(this.baseUrl, 'users/@me'), {
        headers: { Accept: 'application/json', Authorization: 'Bearer ' + accessToken },
        redirect: 'manual',
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = payload.detail || payload.error || {};
        throw new APIError(response.status, detail.code || 'http_error', detail.message || 'Request failed');
      }
      return payload.user || payload;
    } finally {
      clearTimeout(timeout);
    }
  }
}

module.exports = { OAuth2Client };
