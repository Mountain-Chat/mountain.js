'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Bot, Client, Gateway, APIError, GatewayError, MountainError } = require('..');

const TOKEN = 'secret-token';

function server() {
  const s = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/v1') return res.end(JSON.stringify({ name: 'Mountain API', version: 1 }));
    if (req.url === '/v1/healthz') return res.end(JSON.stringify({ status: 'ok' }));
    if (req.url === '/v1/users/bot_1') return res.end(JSON.stringify({ user: { id: 'bot_1', username: 'Shapes#1234' } }));
    if (req.url === '/v1/channels') return res.end(JSON.stringify({ channels: [{ id: 'c1', kind: 'dm', peer_id: 'peer_1', members: [{ id: 'bot_1' }, { id: 'peer_1', username: 'peer' }] }] }));
    if (req.url === '/v1/channels/c1') return res.end(JSON.stringify({ channel: { id: 'c1', kind: 'dm', peer_id: 'peer_1', members: [{ id: 'bot_1' }, { id: 'peer_1', username: 'peer' }] } }));
    if (req.url === '/v1/channels/c1/messages?limit=20') return res.end(JSON.stringify({ messages: [{ id: 'm1', text: 'hello' }], limit: 20, has_more: false }));
    if (req.url === '/v1/bot/profile') return res.end(JSON.stringify({ bot: { id: 'bot_1', owner_id: 'owner_1', name: 'Shapes', username: 'Shapes#1234', display_name: 'Shapes', server_count: 2, user_install_count: 3 } }));
    if (req.url === '/v1/bot' && req.method === 'GET') return res.end(JSON.stringify({ command_prefix: '/' }));
    if (req.url === '/v1/bot' && req.method === 'PATCH') { let body=''; req.on('data', chunk => body += chunk); req.on('end', () => res.end(JSON.stringify({ command_prefix: JSON.parse(body).command_prefix }))); return; }
    if (req.url === '/v1/auth/me') {
      if (req.headers.authorization !== `Bearer ${TOKEN}`) {
        res.statusCode = 401;
        return res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'A valid bearer token is required.' } }));
      }
      return res.end(JSON.stringify({ id: 'bot_1', type: 'bot', scopes: ['identity:read'] }));
    }
    res.statusCode = 404;
    return res.end('{}');
  });
  return new Promise((resolve) => s.listen(0, '127.0.0.1', () => resolve([s, `http://127.0.0.1:${s.address().port}`])));
}

class FakeSocket {
  static last = null;
  constructor(url, options) {
    this.url = url;
    this.options = options;
    this.readyState = 1;
    this.sent = [];
    this.handlers = {};
    FakeSocket.last = this;
    setImmediate(() => this.emit('message', { data: JSON.stringify({ op: 'ready', d: { session_id: 's1', heartbeat_interval: 30000 } }) }));
  }
  addEventListener(name, fn) { (this.handlers[name] ||= []).push(fn); }
  emit(name, payload) { (this.handlers[name] || []).forEach((fn) => fn(payload)); }
  send(text) { this.sent.push(JSON.parse(text)); }
  close() { this.readyState = 3; this.emit('close', {}); }
}

test('HTTP endpoints', async () => {
  const [s, base] = await server();
  try {
    const client = new Bot(TOKEN, { baseUrl: base });
    assert.equal((await client.discover()).name, 'Mountain API');
    assert.equal(await client.health(), true);
    assert.equal((await client.me()).type, 'bot');
    await assert.rejects(client.user('peer_1'), /Bots may only read their own profile/);
    assert.equal((await client.user('bot_1')).username, 'Shapes#1234');
    assert.equal((await client.botProfile()).owner_id, 'owner_1');
    const channels = await client.channels();
    assert.equal(channels[0].id, 'c1');
    assert.deepEqual(channels[0].members, [{ id: 'bot_1' }]);
    assert.equal('peer_id' in channels[0], false);
    const channel = await client.channel('c1');
    assert.equal(channel.kind, 'dm');
    assert.deepEqual(channel.members, [{ id: 'bot_1' }]);
    assert.equal('peer_id' in channel, false);
    assert.equal((await client.messages('c1', { limit: 20 }))[0].text, 'hello');
    assert.equal(await client.commandPrefix(), '/');
    assert.equal(await client.commandPrefix('!'), '!');
  } finally {
    s.close();
  }
});

test('API errors carry status and code', async () => {
  const [s, base] = await server();
  try {
    await assert.rejects(new Client(base, 'wrong').me(), (e) => e instanceof APIError && e.status === 401 && e.code === 'unauthorized');
  } finally {
    s.close();
  }
});

test('gateway ready, sending helpers and token header', async () => {
  const gateway = new Gateway('https://example.com/api', TOKEN, { WebSocket: FakeSocket });
  const ready = await gateway.connect();
  assert.equal(ready.session_id, 's1');
  assert.equal(FakeSocket.last.url, 'wss://example.com/api/v1/gateway');
  assert.equal(FakeSocket.last.options.headers.Authorization, `Bearer ${TOKEN}`);
  gateway.sendDm('c1', '  hi  ', { ephemeral: true });
  gateway.typingStart('c1');
  gateway.setPresence('idle');
  gateway.sendMessage('group_1', 'group message', { ephemeral: true });
  assert.deepEqual(FakeSocket.last.sent, [
    { op: 'dm_send', d: { channel_id: 'c1', content: 'hi', ephemeral: true } },
    { op: 'typing_start', d: { channel_id: 'c1' } },
    { op: 'presence_update', d: { status: 'idle' } },
    { op: 'message_send', d: { channel_id: 'group_1', content: 'group message', ephemeral: true } },
  ]);
  const seen = [];
  gateway.on('dm_message', (d) => seen.push(d));
  FakeSocket.last.emit('message', { data: JSON.stringify({ op: 'dm_message', d: { content: 'yo' } }) });
  assert.deepEqual(seen, [{ content: 'yo' }]);
  gateway.close();
});

test('validation, URL rules and token secrecy', async () => {
  const gateway = new Gateway('http://api.example.com', TOKEN, { WebSocket: FakeSocket });
  assert.equal(gateway.url, 'ws://api.example.com/v1/gateway');
  await gateway.connect();
  assert.throws(() => gateway.sendDm('c1', '   '), RangeError);
  assert.throws(() => gateway.sendDm('c1', 'x'.repeat(4001)), RangeError);
  assert.throws(() => gateway.setPresence('busy'), RangeError);
  gateway.close();
  for (const bad of ['ftp://x', 'https://u:p@example.com', 'https://x.com/?a=1']) {
    assert.throws(() => new Bot({ baseUrl: bad }), MountainError);
  }
  assert.ok(!String(new Bot(TOKEN)).includes(TOKEN));
  assert.throws(() => new Bot({ token: '' }).gateway(), MountainError);
  assert.throws(() => new Gateway('https://example.com', ''), GatewayError);
});


test('resource methods validate identifiers and pagination limits', async () => {
  const client = new Client('https://example.com', TOKEN);
  await assert.rejects(client.user(''), TypeError);
  await assert.rejects(client.channel(''), TypeError);
  await assert.rejects(client.messages('c1', { limit: 101 }), RangeError);
});


test('Bot defaults to Mountain and reads MOUNTAIN_BOT_TOKEN', () => {
  process.env.MOUNTAIN_BOT_TOKEN = TOKEN;
  const bot = new Bot();
  assert.equal(bot.baseUrl, 'https://mountain.rustdactyl.tech/api');
  assert.ok(!String(bot).includes(TOKEN));
  assert.equal(new Bot('explicit-token')._token, 'explicit-token');
  delete process.env.MOUNTAIN_BOT_TOKEN;
});

test('sendDm supports ephemeral messages', () => {
  const gateway = new Gateway('https://example.com', TOKEN, { WebSocket: FakeSocket });
  gateway._socket = new FakeSocket([]);
  gateway.sendDm('c1', 'secret reply', { ephemeral: true });
  assert.deepEqual(gateway._socket.sent[0], {
    op: 'dm_send',
    d: { channel_id: 'c1', content: 'secret reply', ephemeral: true },
  });
  gateway.close();
});


test('Bot loads MOUNTAIN_BOT_TOKEN from a project .env file', () => {
  const cwd = process.cwd();
  const previous = process.env.MOUNTAIN_BOT_TOKEN;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mountain-sdk-'));
  try {
    delete process.env.MOUNTAIN_BOT_TOKEN;
    fs.writeFileSync(path.join(temp, '.env'), 'MOUNTAIN_BOT_TOKEN=dotenv-token\n');
    process.chdir(temp);
    const bot = new Bot();
    assert.equal(bot._token, 'dotenv-token');
  } finally {
    process.chdir(cwd);
    if (previous === undefined) delete process.env.MOUNTAIN_BOT_TOKEN;
    else process.env.MOUNTAIN_BOT_TOKEN = previous;
    fs.rmSync(temp, { recursive: true, force: true });
  }
});



test('Bot event listeners cannot crash the application', async () => {
  const bot = new Bot(TOKEN);
  const seen = [];
  bot.on('messageCreate', () => { throw new Error('user listener failed'); });
  bot.on('messageCreate', async () => { seen.push('continued'); });
  bot.emit('messageCreate', { id: 'm1' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, ['continued']);
});


test('Bot login uses the current-user REST route and event handlers register before connect', async () => {
  const [s, base] = await server();
  try {
    const bot = new Bot({ token: TOKEN, baseUrl: base, WebSocket: FakeSocket });
    const seen = [];
    bot.on('ready', () => seen.push('ready'));
    await bot.login();
    assert.equal(bot.user.bot, true);
    assert.deepEqual(seen, ['ready']);
    bot.destroy();
  } finally {
    s.close();
  }
});
