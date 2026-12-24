'use strict';

require('dotenv').config();

const { APIError, MountainError } = require('./errors');
const { DEFAULT_BASE_URL, normalizeBaseUrl, httpUrl } = require('./urls');
const { Gateway } = require('./gateway');

class Bot {
  constructor(tokenOrOptions = process.env.MOUNTAIN_BOT_TOKEN, options = {}) {
    require('dotenv').config();
    let config;
    if (tokenOrOptions && typeof tokenOrOptions === 'object') {
      config = tokenOrOptions;
    } else if (typeof tokenOrOptions === 'string' && /^[a-z][a-z0-9+.-]*:\/\//i.test(tokenOrOptions)) {
      config = { ...(typeof options === 'object' ? options : {}), baseUrl: tokenOrOptions,
        token: typeof options === 'string' ? options : options.token };
    } else {
      config = { ...(typeof options === 'object' ? options : {}), token: tokenOrOptions };
    }
    this.baseUrl = normalizeBaseUrl(config.baseUrl || DEFAULT_BASE_URL);
    this._token = config.token || process.env.MOUNTAIN_BOT_TOKEN || null;
    this._fetch = config.fetch || globalThis.fetch;
    this._timeoutMs = config.timeoutMs || 15000;
    this._WebSocket = config.WebSocket;
    this._gateway = null;
  }

  toString() { return `Bot(${this.baseUrl}, token ${this._token ? 'set' : 'unset'})`; }
  [Symbol.for('nodejs.util.inspect.custom')]() { return this.toString(); }

  async request(method, path, body = undefined) {
    const headers = { Accept: 'application/json' };
    if (this._token) headers.Authorization = `Bearer ${this._token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await this._fetch(httpUrl(this.baseUrl, path), {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual', signal: AbortSignal.timeout(this._timeoutMs),
    });
    let payload = null;
    try { payload = await response.json(); } catch {}
    if (response.status >= 300 && response.status < 400) throw new MountainError('The API redirected the request; check baseUrl');
    if (response.status >= 400) {
      const error = (payload && payload.error) || {};
      throw new APIError(response.status, String(error.code || 'http_error'), String(error.message || response.statusText || 'Request failed'));
    }
    return payload;
  }

  discover() { return this.request('GET', ''); }
  async health() { return (await this.request('GET', 'healthz'))?.status === 'ok'; }
  me() { return this.request('GET', 'auth/me'); }

  async user(userId) {
    validateId(userId, 'userId');
    const identity = await this.me();
    if (identity.type === 'bot' && userId !== String(identity.id)) {
      throw new TypeError('Bots may only read their own profile');
    }
    return (await this.request('GET', `users/${encodeURIComponent(userId)}`)).user;
  }

  async botProfile() {
    const identity = await this.me();
    if (identity.type !== 'bot') throw new TypeError('Bot credentials are required');
    return (await this.request('GET', 'bot/profile')).bot;
  }

  async channels() {
    const channels = (await this.request('GET', 'channels')).channels;
    const identity = await this.me();
    if (identity.type !== 'bot') return channels;
    const botId = String(identity.id);
    return channels.map((channel) => {
      const item = { ...channel };
      if (item.kind === 'dm') item.title = 'Direct Message';
      if (Array.isArray(item.members)) {
        item.members = item.members.filter((member) => member && String(member.id) === botId);
      }
      for (const key of ['peer_id', 'peer_status_text', 'peer_status_emoji',
        'peer_presence', 'peer_presence_image_key']) delete item[key];
      return item;
    });
  }

  async channel(channelId) {
    validateId(channelId, 'channelId');
    const channel = (await this.request('GET', `channels/${encodeURIComponent(channelId)}`)).channel;
    const identity = await this.me();
    if (identity.type !== 'bot') return channel;
    const item = { ...channel };
    if (item.kind === 'dm') item.title = 'Direct Message';
    const botId = String(identity.id);
    if (Array.isArray(item.members)) {
      item.members = item.members.filter((member) => member && String(member.id) === botId);
    }
    for (const key of ['peer_id', 'peer_avatar_key', 'peer_status_text', 'peer_status_emoji',
      'peer_presence', 'peer_presence_image_key']) delete item[key];
    return item;
  }

  async messages(channelId, options = {}) {
    validateId(channelId, 'channelId');
    const limit = options.limit === undefined ? 50 : options.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('limit must be an integer from 1 to 100');
    return (await this.request('GET', `channels/${encodeURIComponent(channelId)}/messages?limit=${limit}`)).messages;
  }

  async commandPrefix(prefix = undefined) {
    if (prefix === undefined) return (await this.request('GET', 'bot')).command_prefix;
    if (typeof prefix !== 'string' || prefix.length < 1 || prefix.length > 8 || /\s/.test(prefix)) {
      throw new RangeError('prefix must be 1–8 non-whitespace characters');
    }
    return (await this.request('PATCH', 'bot', { command_prefix: prefix })).command_prefix;
  }

  gateway() {
    if (!this._token) throw new MountainError('Set MOUNTAIN_BOT_TOKEN or pass a token to new Bot()');
    return new Gateway(this.baseUrl, this._token, { WebSocket: this._WebSocket });
  }

  _ensureGateway() {
    if (!this._gateway) this._gateway = this.gateway();
    return this._gateway;
  }

  on(eventName, listener) {
    this._ensureGateway().on(eventName, listener);
    return this;
  }

  async connect() {
    return this._ensureGateway().connect();
  }

  sendMessage(channelId, content, options = {}) {
    if (!this._gateway) throw new MountainError('Call connect() before sending messages');
    return this._gateway.sendMessage(channelId, content, options);
  }

  sendDm(channelId, content, options = {}) {
    if (!this._gateway) throw new MountainError('Call connect() before sending messages');
    return this._gateway.sendDm(channelId, content, options);
  }

  close() {
    if (this._gateway) this._gateway.close();
    this._gateway = null;
  }
}

function validateId(value, name) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 64) throw new TypeError(`${name} must contain 1 to 64 characters`);
}

const Client = Bot;
module.exports = { Bot, Client };
