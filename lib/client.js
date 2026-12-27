'use strict';

const { EventEmitter } = require('node:events');
require('dotenv').config();

const { APIError, MountainError } = require('./errors');
const { DEFAULT_BASE_URL, normalizeBaseUrl, httpUrl } = require('./urls');
const { Gateway } = require('./gateway');

class Intents {
  constructor({ guilds = true, members = false, presence = false, messages = true, typing = false } = {}) {
    this.guilds = Boolean(guilds);
    this.members = Boolean(members);
    this.presence = Boolean(presence);
    this.messages = Boolean(messages);
    this.typing = Boolean(typing);
  }
  get bitfield() {
    return (this.guilds ? 1 : 0) | (this.members ? 2 : 0) |
      (this.presence ? 4 : 0) | (this.messages ? 8 : 0) | (this.typing ? 16 : 0);
  }
  static default() { return new Intents(); }
  static all() { return new Intents({ members: true, presence: true, typing: true }); }
}

class Bot extends EventEmitter {
  constructor(tokenOrOptions = process.env.MOUNTAIN_BOT_TOKEN, options = {}) {
    super();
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
    this._intents = Number.isInteger(config.intents) ? config.intents
      : config.intents && Number.isInteger(config.intents.bitfield) ? config.intents.bitfield : Intents.default().bitfield;
    this.commandPrefix = typeof config.commandPrefix === 'string' && config.commandPrefix
      ? config.commandPrefix : '/';
    this._commands = new Map();
    this._commandDescriptions = new Map();
    this._commandOptions = new Map();
    this._gateway = null;
    this._closing = false;
    this._loggingIn = false;
    this._reconnectDelay = config.reconnectDelay || 1000;
    this._maxReconnectDelay = config.maxReconnectDelay || 60000;
    this.user = null;
  }

  toString() { return `Bot(${this.baseUrl}, token ${this._token ? 'set' : 'unset'})`; }
  [Symbol.for('nodejs.util.inspect.custom')]() { return this.toString(); }

  async request(method, path, body = undefined) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      let response;
      try {
        const headers = { Accept: 'application/json' };
        if (this._token) headers.Authorization = `Bot ${this._token}`;
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        response = await this._fetch(httpUrl(this.baseUrl, path), {
          method, headers, body: body === undefined ? undefined : JSON.stringify(body),
          redirect: 'manual', signal: AbortSignal.timeout(this._timeoutMs),
        });
      } catch (error) {
        if (attempt === 4) throw new MountainError(`Could not reach Mountain API: ${error.message}`);
        await new Promise((resolve) => setTimeout(resolve, Math.min(2 ** attempt, 8) * 1000));
        continue;
      }
      let payload = null;
      try { payload = await response.json(); } catch {}
      if (response.status >= 300 && response.status < 400) {
        throw new MountainError('The API redirected the request; check baseUrl');
      }
      const detail = (payload && payload.error) || {};
      const headerDelay = Number(response.headers?.get?.('retry-after'));
      const bodyDelay = Number(payload?.retry_after ?? detail.retry_after);
      const retryAfter = Number.isFinite(headerDelay) && headerDelay >= 0 ? headerDelay
        : Number.isFinite(bodyDelay) && bodyDelay >= 0 ? bodyDelay : Math.min(2 ** attempt, 8);
      if (response.status === 429 && attempt < 4) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(Math.max(retryAfter, 0.1), 60) * 1000));
        continue;
      }
      if ([500, 502, 503, 504].includes(response.status) && attempt < 4) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(2 ** attempt, 8) * 1000));
        continue;
      }
      if (response.status >= 400) {
        throw new APIError(response.status, String(detail.code || 'http_error'),
          String(detail.message || response.statusText || 'Request failed'),
          response.status === 429 ? retryAfter : null);
      }
      return payload;
    }
    throw new MountainError('The API request could not be completed');
  }

  discover() { return this.request('GET', ''); }
  async health() { return (await this.request('GET', 'healthz'))?.status === 'ok'; }
  me() { return this.request('GET', 'auth/me'); }

  async fetchCurrentUser() {
    const result = await this.request('GET', 'users/@me');
    this.user = { ...result.user, name: result.user.name || result.user.display_name || result.user.username };
    return this.user;
  }

  async fetchUser(userId) {
    validateId(userId, 'userId');
    return (await this.request('GET', `users/${encodeURIComponent(userId)}`)).user;
  }

  async fetchChannels() { return (await this.request('GET', 'channels')).channels; }

  /** Return this bot's currently registered command catalog. */
  async fetchCommands() {
    const result = await this.request('GET', 'bot/commands');
    return Array.isArray(result?.commands) ? result.commands : [];
  }

  async fetchChannel(channelId) {
    validateId(channelId, 'channelId');
    return (await this.request('GET', `channels/${encodeURIComponent(channelId)}`)).channel;
  }

  async fetchMessages(channelId, options = {}) {
    validateId(channelId, 'channelId');
    const limit = options.limit === undefined ? 50 : options.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('limit must be an integer from 1 to 100');
    return (await this.request('GET', `channels/${encodeURIComponent(channelId)}/messages?limit=${limit}`)).messages;
  }

  async createMessage(channelId, content, options = {}) {
    validateId(channelId, 'channelId');
    if (typeof content !== 'string' || !content.trim()) throw new TypeError('content must not be empty');
    const payload = { content };
    if (options.replyTo) {
      validateId(options.replyTo, 'replyTo');
      payload.reply_to = options.replyTo;
    }
    return (await this.request('POST', `channels/${encodeURIComponent(channelId)}/messages`, payload)).message;
  }

  async editMessage(channelId, messageId, content) {
    validateId(channelId, 'channelId');
    validateId(messageId, 'messageId');
    if (typeof content !== 'string' || !content.trim()) throw new TypeError('content must not be empty');
    const path = `channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`;
    return (await this.request('PATCH', path, { content })).message;
  }

  async deleteMessage(channelId, messageId) {
    validateId(channelId, 'channelId');
    validateId(messageId, 'messageId');
    const path = `channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`;
    return (await this.request('DELETE', path)).ok === true;
  }

  async fetchCommandPrefix() {
    return (await this.request('GET', 'bot')).command_prefix;
  }

  async setCommandPrefix(prefix) {
    if (typeof prefix !== 'string' || prefix.length < 1 || prefix.length > 8 || /\s/.test(prefix)) {
      throw new RangeError('prefix must be 1–8 non-whitespace characters');
    }
    const value = (await this.request('PATCH', 'bot', { command_prefix: prefix })).command_prefix;
    this.commandPrefix = value;
    return value;
  }

  /** Set this bot's presence while its gateway connection is active. */
  setPresence(status) {
    if (!this._gateway || !this._gateway.ready) {
      throw new MountainError('The bot must be connected before changing presence');
    }
    this._gateway.setPresence(status);
  }

  gateway() {
    if (!this._token) throw new MountainError('Set MOUNTAIN_BOT_TOKEN or pass a token to new Bot()');
    return new Gateway(this.baseUrl, this._token, { WebSocket: this._WebSocket, intents: this._intents });
  }

  _ensureGateway() {
    if (!this._gateway) this._gateway = this.gateway();
    return this._gateway;
  }

  async connect() {
    this._closing = false;
    const gateway = this.gateway();
    this._gateway = gateway;
    gateway.on('event', (event) => {
      this.emit('gatewayEvent', event);
      const name = String(event.t || '');
      const discordName = ({
        MESSAGE_CREATE: 'messageCreate',
        MESSAGE_UPDATE: 'messageUpdate',
        MESSAGE_DELETE: 'messageDelete',
        PRESENCE_UPDATE: 'presenceUpdate',
        TYPING_START: 'typingStart',
        TYPING_STOP: 'typingStop',
        ERROR: 'error',
      })[name];
      if (discordName) this.emit(discordName, event.d);
      if (name === 'MESSAGE_CREATE') {
        this.emit('message', event.d);
        this._processCommand(event.d);
      }
    });
    gateway.on('error', (error) => {
      this._reportRuntimeError(error, 'gateway');
      this.emit('error', error);
    });
    gateway.on('close', () => {
      this.emit('disconnect');
      if (!this._closing && !this._loggingIn) this._scheduleReconnect();
    });
    const ready = await gateway.connect();
    this.emit('ready', ready);
    return ready;
  }

  command(name, description, callback, options = []) {
    if (typeof description === 'function' && callback === undefined) {
      callback = description;
      description = '';
    }
    // Decorator-style registration can pass the options array before its callback:
    // bot.command('lookup', 'Find a record', [{ name: 'query', ... }])(handler).
    if (Array.isArray(callback)) {
      const commandOptions = callback;
      return (handler) => this.command(name, description, handler, commandOptions);
    }
    if (typeof callback !== 'function') {
      return (handler) => this.command(name, description, handler, options);
    }
    const commandName = String(name || callback.name || '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,32}$/.test(commandName)) {
      throw new TypeError('Command names must be 1–32 lowercase letters, numbers, underscores, or hyphens');
    }
    const normalizedOptions = normalizeCommandOptions(options);
    this._commands.set(commandName, callback);
    this._commandDescriptions.set(commandName, String(description || '').slice(0, 100));
    this._commandOptions.set(commandName, normalizedOptions);
    if (this._gateway && this._gateway.ready) {
      this._syncCommands().catch((error) => this._reportCallbackError(error, 'commandRegistration'));
    }
    return callback;
  }

  async _syncCommands() {
    const commands = [...this._commands.keys()].sort().map((name) => ({
      name,
      description: this._commandDescriptions.get(name) || '',
      options: this._commandOptions.get(name) || [],
    }));
    await this.request('PUT', 'bot/commands', { commands });
  }

  _processCommand(message) {
    if (!message || typeof message !== 'object') return;
    const command = message.command;
    if (!command || typeof command !== 'object') return;
    const callback = this._commands.get(String(command.name || '').toLowerCase());
    if (!callback) return;
    const args = Array.isArray(command.arguments) ? command.arguments.map(String) : [];
    const sendReply = (content) => {
      const pending = this.createMessage(String(message.channel_id || ''), content, { replyTo: String(message.id || '') });
      pending.catch((error) => this.emit('error', error));
      return pending;
    };
    const context = {
      bot: this,
      message,
      channelId: String(message.channel_id || ''),
      authorId: String(message.author_id || ''),
      content: String(message.content || message.text || ''),
      command,
      args,
      argv: args.slice(),
      send: sendReply,
      reply: sendReply,
    };
    try {
      const result = callback(context);
      if (result && typeof result.then === 'function') {
        result.catch((error) => this._reportCallbackError(error, 'command'));
      }
    } catch (error) {
      this._reportCallbackError(error, 'command');
    }
  }

  async login(token = this._token) {
    if (token) this._token = token;
    if (!this._token) throw new MountainError('Pass a bot token or set MOUNTAIN_BOT_TOKEN');
    this._closing = false;
    this._loggingIn = true;
    let delay = this._reconnectDelay;
    while (!this._closing) {
      try {
        await this.fetchCurrentUser();
        await this._syncCommands();
        await this.connect();
        this._loggingIn = false;
        return this._token;
      } catch (error) {
        if (error instanceof APIError && [400, 401, 403].includes(error.status)) {
          this._loggingIn = false;
          throw error;
        }
        this.emit('error', error);
        await new Promise((resolve) => setTimeout(resolve, delay));
        delay = Math.min(delay * 2, this._maxReconnectDelay);
      }
    }
    this._loggingIn = false;
    throw new MountainError('Bot login was cancelled');
  }

  async _scheduleReconnect() {
    if (this._reconnectTask || this._closing) return;
    this._reconnectTask = (async () => {
      let delay = this._reconnectDelay;
      while (!this._closing) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (this._closing) break;
        try {
          await this.connect();
          return;
        } catch (error) {
          this.emit('error', error);
          delay = Math.min(delay * 2, this._maxReconnectDelay);
        }
      }
    })().finally(() => { this._reconnectTask = null; });
    return this._reconnectTask;
  }

  close() {
    this._closing = true;
    this._loggingIn = false;
    if (this._gateway) this._gateway.close();
    this._gateway = null;
  }

  destroy() { this.close(); }

  emit(eventName, ...args) {
    const listeners = this.rawListeners(eventName);
    if (!listeners.length && eventName === 'error') {
      const error = args[0];
      if (error) console.error('[mountain.js]', error);
      return false;
    }
    for (const listener of listeners) {
      try {
        const result = listener(...args);
        if (result && typeof result.then === 'function') {
          result.catch((error) => this._reportCallbackError(error, eventName));
        }
      } catch (error) {
        this._reportCallbackError(error, eventName);
      }
    }
    return listeners.length > 0;
  }

  _reportRuntimeError(error, eventName) {
    if (!this.user || !this._token) return;
    const message = `${eventName}: ${error?.name || 'Error'}: ${error?.message || String(error)}`.slice(0, 2000);
    this.request('POST', 'bot/logs', {
      level: 'error',
      event: String(eventName || 'runtime').slice(0, 80),
      message,
      details: { exception: String(error?.name || 'Error') },
    }).catch((loggingError) => console.error('[mountain.js] could not report bot error', loggingError));
  }

  _reportCallbackError(error, eventName) {
    this._reportRuntimeError(error, eventName || 'callback');
    const handlers = this.rawListeners('error');
    if (eventName !== 'error' && handlers.length) {
      for (const handler of handlers) {
        try {
          const result = handler(error);
          if (result && typeof result.then === 'function') result.catch((nested) => console.error('[mountain.js] error handler failed', nested));
        } catch (nested) {
          console.error('[mountain.js] error handler failed', nested);
        }
      }
    } else {
      console.error(`[mountain.js] callback for ${eventName} failed`, error);
    }
  }
}


function normalizeCommandOptions(options) {
  if (!Array.isArray(options) || options.length > 25) {
    throw new RangeError('Command options must be an array containing at most 25 entries');
  }
  return options.map((option) => {
    if (!option || typeof option !== 'object' || Array.isArray(option)) {
      throw new TypeError('Each command option must be an object');
    }
    const { name, description = '' } = option;
    if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(name)
        || typeof description !== 'string' || description.length > 100) {
      throw new TypeError('Command option names and descriptions are invalid');
    }
    try {
      return JSON.parse(JSON.stringify(option));
    } catch {
      throw new TypeError('Command options must contain JSON-compatible values');
    }
  });
}

function validateId(value, name) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 64) throw new TypeError(`${name} must contain 1 to 64 characters`);
}

const Client = Bot;
module.exports = { Bot, Client, Intents };
