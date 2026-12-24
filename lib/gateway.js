'use strict';

const { EventEmitter } = require('node:events');
const { GatewayError } = require('./errors');
const { normalizeBaseUrl, gatewayUrl } = require('./urls');

const PRESENCE_STATUSES = ['online', 'idle', 'dnd', 'invisible'];
const MAX_MESSAGE_LENGTH = 4000;

/**
 * One live gateway connection.
 *
 * Emits `ready` (payload), `event` (every event `{op, d}`), each event by its `op`
 * (payload), `error` (GatewayError) and `close`. Heartbeats are sent for you.
 *
 * The gateway authenticates with an Authorization header. Node's built-in WebSocket
 * can send it; browsers cannot, so use a server-side process (or pass your own
 * `WebSocket` class through `options.WebSocket`, for example the `ws` package).
 */
class Gateway extends EventEmitter {
  constructor(baseUrl, token, options = {}) {
    super();
    if (!token) throw new GatewayError('A token is required to connect to the gateway');
    this.url = gatewayUrl(normalizeBaseUrl(baseUrl));
    this.ready = null;
    this._token = token;
    this._WebSocket = options.WebSocket || require('ws');
    this._socket = null;
    this._beat = null;
    this._sequence = 0;
  }

  toString() {
    return `Gateway(${this.url})`;
  }

  emit(eventName, ...args) {
    const listeners = this.listeners(eventName);
    if (!listeners.length && eventName === 'error') {
      if (args[0]) console.error('[mountain.js gateway]', args[0]);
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

  _reportCallbackError(error, eventName) {
    const handlers = this.listeners('error');
    if (eventName !== 'error' && handlers.length) {
      for (const handler of handlers) {
        try {
          const result = handler(error);
          if (result && typeof result.then === 'function') result.catch((nested) => console.error('[mountain.js gateway] error handler failed', nested));
        } catch (nested) {
          console.error('[mountain.js gateway] error handler failed', nested);
        }
      }
    } else {
      console.error(`[mountain.js gateway] callback for ${eventName} failed`, error);
    }
  }

  // Never reveal the token when the object is logged.
  [Symbol.for('nodejs.util.inspect.custom')]() {
    return this.toString();
  }

  /** Open the connection; resolves with the `ready` payload. */
  connect() {
    if (!this._WebSocket) {
      return Promise.reject(new GatewayError('No WebSocket implementation is available (Node 22 or newer, or options.WebSocket)'));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (error) => {
        if (settled) {
          this.emit('error', error);
          return;
        }
        settled = true;
        this._stop();
        reject(error);
      };
      let socket;
      try {
        socket = new this._WebSocket(this.url, { headers: { Authorization: `Bearer ${this._token}` } });
      } catch (error) {
        reject(new GatewayError(`Could not open the gateway: ${error.message}`));
        return;
      }
      this._socket = socket;
      socket.addEventListener('message', (message) => {
        let data;
        try {
          data = JSON.parse(String(message.data));
        } catch {
          fail(new GatewayError('The gateway sent invalid JSON'));
          return;
        }
        if (!data || typeof data.op !== 'string') {
          fail(new GatewayError('The gateway sent an unexpected message'));
          return;
        }
        if (!settled) {
          if (data.op !== 'ready' || typeof data.d !== 'object' || data.d === null) {
            fail(new GatewayError('The gateway did not send a ready event'));
            return;
          }
          settled = true;
          this.ready = data.d;
          const interval = Number(data.d.heartbeat_interval);
          const ms = Number.isFinite(interval) && interval >= 1000 ? interval : 30000;
          this._beat = setInterval(() => {
            this._sequence += 1;
            try {
              this.send('heartbeat', this._sequence);
            } catch (error) {
              this.emit('error', error);
              this.close();
            }
          }, ms);
          if (this._beat.unref) this._beat.unref();
          this.emit('ready', data.d);
          resolve(data.d);
          return;
        }
        this.emit('event', data);
        this.emit(data.op, data.d);
      });
      socket.addEventListener('error', (event) => {
        const status = Number(event?.statusCode || socket?._req?.res?.statusCode || 0);
        const detail = [502, 503, 504].includes(status)
          ? ` (HTTP ${status}: the gateway upstream or reverse proxy is unavailable; check WebSocket upgrade routing and upstream health)`
          : status ? ` (HTTP ${status})` : '';
        fail(new GatewayError(`The gateway connection failed${detail}`));
      });
      socket.addEventListener('close', () => {
        this._stop();
        if (!settled) {
          settled = true;
          reject(new GatewayError('The gateway refused the connection'));
        }
        this.emit('close');
      });
    });
  }

  _stop() {
    if (this._beat) clearInterval(this._beat);
    this._beat = null;
  }

  /** Close the connection. */
  close() {
    this._stop();
    if (this._socket) this._socket.close();
    this._socket = null;
  }

  /** Send one raw event. */
  send(op, data = null) {
    if (!this._socket || this._socket.readyState !== 1) {
      throw new GatewayError('The gateway is not connected');
    }
    this._socket.send(JSON.stringify({ op, d: data }));
  }

  /** Send a direct message (the server checks that you belong to the channel). */
  sendMessage(channelId, content, options = {}) {
    const text = String(content).trim();
    if (text.length < 1 || text.length > MAX_MESSAGE_LENGTH) {
      throw new RangeError(`A message must be 1 to ${MAX_MESSAGE_LENGTH} characters long`);
    }
    this.send('message_send', { channel_id: channelId, content: text, ephemeral: Boolean(options.ephemeral) });
  }

  sendDm(channelId, content, options = {}) {
    const text = String(content).trim();
    if (text.length < 1 || text.length > MAX_MESSAGE_LENGTH) {
      throw new RangeError(`A message must be 1 to ${MAX_MESSAGE_LENGTH} characters long`);
    }
    this.send('dm_send', { channel_id: channelId, content: text, ephemeral: Boolean(options.ephemeral) });
  }

  typingStart(channelId) {
    this.send('typing_start', { channel_id: channelId });
  }

  typingStop(channelId) {
    this.send('typing_stop', { channel_id: channelId });
  }

  /** Set your status: online, idle, dnd or invisible. */
  setPresence(status) {
    if (!PRESENCE_STATUSES.includes(status)) {
      throw new RangeError(`status must be one of ${PRESENCE_STATUSES.join(', ')}`);
    }
    this.send('presence_update', { status });
  }
}

module.exports = { Gateway, PRESENCE_STATUSES, MAX_MESSAGE_LENGTH };
