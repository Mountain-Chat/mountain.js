'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Bot, Client, Intents, Gateway, APIError, GatewayError, MountainError } = require('..');

const TOKEN = 'secret-token';

function server() {
  const s = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/v1') return res.end(JSON.stringify({ name: 'Mountain API', version: 1 }));
    if (req.url === '/v1/healthz') return res.end(JSON.stringify({ status: 'ok' }));
    if (req.url === '/v1/users/peer_1') return res.end(JSON.stringify({ user: { id: 'peer_1', username: 'peer', bot: false } }));
    if (req.url === '/v1/users/@me') return res.end(JSON.stringify({ user: { id: 'bot_1', username: 'Shapes#1234', display_name: 'Shapes', bot: true, owner_id: 'owner_1', application_name: 'Shapes', server_count: 2, user_install_count: 1 } }));
    if (req.url === '/v1/channels/c1/messages' && req.method === 'POST') { let body=''; req.on('data', chunk => body += chunk); req.on('end', () => res.end(JSON.stringify({ message: { id: 'm2', text: JSON.parse(body).content } }))); return; }
    if (req.url === '/v1/channels') return res.end(JSON.stringify({ channels: [{ id: 'c1', kind: 'dm', title: 'Direct Message', members: [{ id: 'bot_1', bot: true }] }] }));
    if (req.url === '/v1/channels/c1') return res.end(JSON.stringify({ channel: { id: 'c1', kind: 'dm', title: 'Direct Message', members: [{ id: 'bot_1', bot: true }] } }));
    if (req.url === '/v1/channels/c1/messages?limit=20') return res.end(JSON.stringify({ messages: [{ id: 'm1', text: 'hello' }], limit: 20, has_more: false }));

    if (req.url === '/v1/bot/commands' && req.method === 'GET') return res.end(JSON.stringify({ commands: [{ name: 'ping', description: 'Check status', options: [] }] }));
    if (req.url === '/v1/bot/commands' && req.method === 'PUT') {
      let body = ''; req.on('data', chunk => body += chunk);
      req.on('end', () => res.end(JSON.stringify({ registered: JSON.parse(body).commands.length })));
      return;
    }
    if (req.url === '/v1/bot/logs' && req.method === 'POST') {
      let body = ''; req.on('data', chunk => body += chunk);
      req.on('end', () => { res.statusCode = 201; res.end(JSON.stringify({ logged: true })); });
      return;
    }
    if (req.url === '/v1/bot' && req.method === 'GET') return res.end(JSON.stringify({ command_prefix: '/' }));
    if (req.url === '/v1/bot' && req.method === 'PATCH') { let body=''; req.on('data', chunk => body += chunk); req.on('end', () => res.end(JSON.stringify({ command_prefix: JSON.parse(body).command_prefix }))); return; }
    if (req.url === '/v1/auth/me') {
      if (req.headers.authorization !== `Bot ${TOKEN}`) {
        res.statusCode = 401;
        return res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'A valid bot token is required.' } }));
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
    setImmediate(() => this.emit('message', { data: JSON.stringify({ op: 10, d: { heartbeat_interval: 30000 } }) }));
  }
  addEventListener(name, fn) { (this.handlers[name] ||= []).push(fn); }
  emit(name, payload) { (this.handlers[name] || []).forEach((fn) => fn(payload)); }
  send(text) {
    const frame = JSON.parse(text);
    this.sent.push(frame);
    if (frame.op === 2) {
      setImmediate(() => this.emit('message', { data: JSON.stringify({
        op: 0, t: 'READY', s: 1, d: { session_id: 's1', actor: { id: 'bot_1', type: 'bot' } },
      }) }));
    }
  }
  close() { this.readyState = 3; this.emit('close', {}); }
}


test('HTTP endpoints', async () => {
  const [s, base] = await server();
  try {
    const client = new Bot(TOKEN, { baseUrl: base });
    assert.equal((await client.discover()).name, 'Mountain API');
    assert.equal(await client.health(), true);
    assert.equal((await client.me()).type, 'bot');
    assert.equal((await client.fetchUser('peer_1')).username, 'peer');
    const currentUser = await client.fetchCurrentUser();
    assert.equal(currentUser.bot, true);
    assert.equal(currentUser.owner_id, 'owner_1');
    assert.equal(currentUser.server_count, 2);
    assert.equal((await client.createMessage('c1', 'hello from REST')).text, 'hello from REST');
    const channels = await client.fetchChannels();
    assert.equal(channels[0].id, 'c1');
    assert.deepEqual(channels[0].members, [{ id: 'bot_1', bot: true }]);
    assert.equal('peer_id' in channels[0], false);
    const channel = await client.fetchChannel('c1');
    assert.equal(channel.kind, 'dm');
    assert.deepEqual(channel.members, [{ id: 'bot_1', bot: true }]);
    assert.equal('peer_id' in channel, false);
    assert.equal((await client.fetchMessages('c1', { limit: 20 }))[0].text, 'hello');
    assert.deepEqual(await client.fetchCommands(), [{ name: 'ping', description: 'Check status', options: [] }]);
    assert.equal(await client.fetchCommandPrefix(), '/');
    assert.equal(await client.setCommandPrefix('!'), '!');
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

test('gateway identifies and receives Discord-style dispatch events', async () => {
  const gateway = new Gateway('https://example.com/api', TOKEN, { WebSocket: FakeSocket });
  const ready = await gateway.connect();
  assert.equal(ready.session_id, 's1');
  assert.equal(FakeSocket.last.url, 'wss://example.com/api/v1/gateway?v=2');
  assert.equal(FakeSocket.last.sent[0].op, 2);
  assert.equal(FakeSocket.last.sent[0].d.token, TOKEN);
  gateway.setPresence('idle');
  assert.deepEqual(FakeSocket.last.sent[1], { op: 3, d: { status: 'idle' } });
  const seen = [];
  gateway.on('MESSAGE_CREATE', (d) => seen.push(d));
  FakeSocket.last.emit('message', { data: JSON.stringify({
    op: 0, t: 'MESSAGE_CREATE', s: 2, d: { content: 'yo' },
  }) });
  assert.deepEqual(seen, [{ content: 'yo' }]);
  gateway.close();
});

test('validation, URL rules and token secrecy', async () => {
  const gateway = new Gateway('http://api.example.com', TOKEN, { WebSocket: FakeSocket });
  assert.equal(gateway.url, 'ws://api.example.com/v1/gateway?v=2');
  await gateway.connect();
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
  await assert.rejects(client.fetchUser(''), TypeError);
  await assert.rejects(client.fetchChannel(''), TypeError);
  await assert.rejects(client.fetchMessages('c1', { limit: 101 }), RangeError);
});


test('Bot defaults to Mountain and reads MOUNTAIN_BOT_TOKEN', () => {
  process.env.MOUNTAIN_BOT_TOKEN = TOKEN;
  const bot = new Bot();
  assert.equal(bot.baseUrl, 'https://mountain.rustdactyl.tech/api');
  assert.ok(!String(bot).includes(TOKEN));
  assert.equal(new Bot('explicit-token')._token, 'explicit-token');
  delete process.env.MOUNTAIN_BOT_TOKEN;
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



test('Bot listener exceptions and rejected promises are isolated', async () => {
  const bot = new Bot(TOKEN);
  const seen = [];
  bot.on('messageCreate', () => { throw new Error('sync callback failed'); });
  bot.on('messageCreate', async () => { seen.push('async listener continued'); });
  bot.emit('messageCreate', { id: 'm1' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, ['async listener continued']);
});


test('Bot commands support decorator-style registration and REST replies', async () => {
  const [s, base] = await server();
  try {
    const bot = new Bot({ token: TOKEN, baseUrl: base, commandPrefix: '!', WebSocket: FakeSocket });
    const seen = [];
    bot.command('ping', async (ctx) => {
      seen.push(ctx.channelId);
      await ctx.send('Pong!');
    });
    bot._processCommand({ channel_id: 'c1', content: '!ping', command: { name: 'ping', arguments: [] } });
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(seen, ['c1']);
    bot.destroy();
  } finally {
    s.close();
  }
});


test('Bot login registers listeners before connecting', async () => {
  const [s, base] = await server();
  try {
    const bot = new Bot({ token: TOKEN, baseUrl: base, WebSocket: FakeSocket, intents: Intents.default() });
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


test('bot REST authentication uses Bot scheme rather than user Bearer scheme', async () => {
  const [s, base] = await server();
  try {
    const bot = new Bot(TOKEN, { baseUrl: base });
    assert.equal((await bot.me()).type, 'bot');
  } finally {
    s.close();
  }
});


test('command dispatch uses server-parsed command arguments', async () => {
  const bot = new Bot({ token: TOKEN, commandPrefix: '/' });
  let received;
  bot.command('ping', async (ctx) => { received = ctx.args; });
  bot._processCommand({ channel_id: 'c1', content: '/ping one two', command: { name: 'ping', arguments: ['one', 'two'] } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(received, ['one', 'two']);
});


test('Bot.setPresence delegates to its active gateway', () => {
  const bot = new Bot(TOKEN);
  const updates = [];
  bot._gateway = {
    ready: { session_id: 'session_1' },
    setPresence(status) { updates.push(status); },
  };
  bot.setPresence('idle');
  assert.deepEqual(updates, ['idle']);
  bot._gateway = null;
  assert.throws(() => bot.setPresence('online'), MountainError);
});


test('fetchCommands reads the bot command catalog with Bot authorization', async () => {
  const calls = [];
  const payload = { commands: [{ name: 'ping', description: 'Check the bot', options: [] }] };
  const bot = new Bot({
    token: TOKEN,
    fetch: async (url, options) => {
      calls.push({ url, options });
      return {
        status: 200,
        statusText: 'OK',
        headers: new Headers(),
        json: async () => payload,
      };
    },
  });
  assert.deepEqual(await bot.fetchCommands(), payload.commands);
  assert.equal(calls[0].options.headers.Authorization, `Bot ${TOKEN}`);
});


test('Bot accepts the prefix configuration alias', () => {
  assert.equal(new Bot({ token: TOKEN, prefix: '!' }).commandPrefix, '!');
});

test('command registration syncs optional Discord-style option metadata', async () => {
  const bot = new Bot(TOKEN);
  const captured = [];
  bot.command('lookup', 'Find a record', [{
    type: 3, name: 'query', description: 'Text to search', required: true,
  }])((context) => context.args);
  bot.command('ping', 'Legacy command', () => {});
  bot.request = async (method, path, body) => {
    captured.push({ method, path, body });
    return { registered: body.commands.length };
  };
  await bot._syncCommands();
  assert.equal(captured[0].method, 'PUT');
  assert.equal(captured[0].path, 'bot/commands');
  const commands = Object.fromEntries(captured[0].body.commands.map((item) => [item.name, item]));
  assert.deepEqual(commands.lookup.options, [{
    type: 3, name: 'query', description: 'Text to search', required: true,
  }]);
  assert.deepEqual(commands.ping.options, []);
});

test('command registration validates option metadata', () => {
  const bot = new Bot(TOKEN);
  assert.throws(() => bot.command('lookup', 'Find', [{ name: 'x'.repeat(33) }]), TypeError);
  assert.throws(() => bot.command('lookup', 'Find', Array.from({ length: 26 }, (_, i) => ({ name: `arg${i}` }))), RangeError);
});
