'use strict';

const { APIError, MountainError } = require('./errors');
const { normalizeBaseUrl, httpUrl } = require('./urls');
const { Gateway } = require('./gateway');

/** HTTP client for the Mountain API. Needs Node 22 or newer (global fetch). */
class Client {
  constructor(baseUrl, token = null, options = {}) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this._token = token;
    this._fetch = options.fetch || globalThis.fetch;
    this._timeoutMs = options.timeoutMs || 15000;
    this._WebSocket = options.WebSocket;
  }

  toString() {
    return `Client(${this.baseUrl}, token ${this._token ? 'set' : 'unset'})`;
  }

  [Symbol.for('nodejs.util.inspect.custom')]() {
    return this.toString();
  }

  /** Send one request to /v1/<path> and return the decoded JSON body. */
  async request(method, path) {
    const headers = { Accept: 'application/json' };
    if (this._token) headers.Authorization = `Bearer ${this._token}`;
    const response = await this._fetch(httpUrl(this.baseUrl, path), {
      method,
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(this._timeoutMs),
    });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (response.status >= 300 && response.status < 400) {
      throw new MountainError('The API redirected the request; check baseUrl');
    }
    if (response.status >= 400) {
      const error = (body && body.error) || {};
      throw new APIError(response.status, String(error.code || 'http_error'), String(error.message || response.statusText || 'Request failed'));
    }
    return body;
  }

  /** GET /v1: API name, version, gateway path and configuration status. */
  discover() {
    return this.request('GET', '');
  }

  /** GET /v1/healthz: true when the API reports ok. */
  async health() {
    const body = await this.request('GET', 'healthz');
    return Boolean(body) && body.status === 'ok';
  }

  /** GET /v1/auth/me: the id, type (user or bot) and scopes of the token. */
  me() {
    return this.request('GET', 'auth/me');
  }

  /** Read a public profile; requires users:read. */
  async user(userId) {
    if (typeof userId !== 'string' || userId.length < 1 || userId.length > 64) {
      throw new TypeError('userId must contain 1 to 64 characters');
    }
    const body = await this.request('GET', `users/${encodeURIComponent(userId)}`);
    return body.user;
  }

  /** List conversations the token's account belongs to; requires channels:read. */
  async channels() {
    const body = await this.request('GET', 'channels');
    return body.channels;
  }

  /** Read one conversation after the server verifies membership; requires channels:read. */
  async channel(channelId) {
    if (typeof channelId !== 'string' || channelId.length < 1 || channelId.length > 64) {
      throw new TypeError('channelId must contain 1 to 64 characters');
    }
    const body = await this.request('GET', `channels/${encodeURIComponent(channelId)}`);
    return body.channel;
  }

  /** Read the latest 1–100 messages in a conversation; requires messages:read. */
  async messages(channelId, options = {}) {
    if (typeof channelId !== 'string' || channelId.length < 1 || channelId.length > 64) {
      throw new TypeError('channelId must contain 1 to 64 characters');
    }
    const limit = options.limit === undefined ? 50 : options.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RangeError('limit must be an integer from 1 to 100');
    }
    const body = await this.request('GET', `channels/${encodeURIComponent(channelId)}/messages?limit=${limit}`);
    return body.messages;
  }

  /** A gateway connection using this client's address and token (call `.connect()`). */
  gateway() {
    if (!this._token) throw new MountainError('A token is required to connect to the gateway');
    return new Gateway(this.baseUrl, this._token, { WebSocket: this._WebSocket });
  }
}

module.exports = { Client };
