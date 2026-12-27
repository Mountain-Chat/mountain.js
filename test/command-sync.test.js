'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Bot } = require('../lib/client');

test('registered commands are published to Mountain', async () => {
  let captured;
  const bot = new Bot({
    token: 'mtc_test_token',
    fetch: async (url, options) => {
      captured = { url: String(url), method: options.method, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({ registered: 1 }), { status: 200 });
    },
  });
  bot.command('hello', 'Say hello', async () => {});
  await bot._syncCommands();
  assert.equal(captured.method, 'PUT');
  assert.match(captured.url, /bot\/commands$/);
  assert.deepEqual(captured.body, {
    commands: [{ name: 'hello', description: 'Say hello', options: [] }],
  });
});

test('createMessage sends the reply reference', async () => {
  let captured;
  const bot = new Bot({
    token: 'mtc_test_token',
    fetch: async (_url, options) => {
      captured = JSON.parse(options.body);
      return new Response(JSON.stringify({ message: { id: 'reply_1' } }), { status: 201 });
    },
  });
  await bot.createMessage('channel_1', 'Pong!', { replyTo: 'message_1' });
  assert.deepEqual(captured, { content: 'Pong!', reply_to: 'message_1' });
});

test('callback errors are posted to the bot log endpoint', async () => {
  let captured;
  const bot = new Bot({
    token: 'mtc_test_token',
    fetch: async (url, options) => {
      captured = { url: String(url), body: JSON.parse(options.body) };
      return new Response(JSON.stringify({ logged: true }), { status: 201 });
    },
  });
  bot.user = { id: 'bot_1' };
  bot._reportCallbackError(new Error('handler failed'), 'command');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.match(captured.url, /bot\/logs$/);
  assert.equal(captured.body.level, 'error');
  assert.match(captured.body.message, /handler failed/);
});

test('command option metadata is synchronized and legacy commands stay compatible', async () => {
  let captured;
  const bot = new Bot({
    token: 'mtc_test_token',
    fetch: async (_url, options) => {
      captured = JSON.parse(options.body);
      return new Response(JSON.stringify({ registered: captured.commands.length }), { status: 200 });
    },
  });
  bot.command('lookup', 'Find a record', async () => {}, [
    { type: 3, name: 'query', description: 'Text to search', required: true },
  ]);
  bot.command('ping', 'Legacy command', async () => {});
  await bot._syncCommands();
  assert.deepEqual(captured.commands, [
    { name: 'lookup', description: 'Find a record', options: [
      { type: 3, name: 'query', description: 'Text to search', required: true },
    ] },
    { name: 'ping', description: 'Legacy command', options: [] },
  ]);
});

test('decorator-style command options are supported and validated', async () => {
  const bot = new Bot({ token: 'mtc_test_token' });
  bot.command('lookup', 'Find a record', [{ type: 3, name: 'query', description: 'Search text' }])(
    async () => {},
  );
  assert.equal(bot._commandOptions.get('lookup')[0].name, 'query');
  assert.throws(() => bot.command('bad', 'Bad options', async () => {}, [{ name: 'x'.repeat(33) }]), TypeError);
  assert.throws(() => bot.command('too-many', 'Too many', async () => {}, Array(26).fill({ name: 'x' })), RangeError);
});

test('fetchCommands returns the registered command catalog', async () => {
  const bot = new Bot({
    token: 'mtc_test_token',
    fetch: async (url, options) => {
      assert.match(String(url), /bot\\/commands$/);
      assert.equal(options.method, 'GET');
      return new Response(JSON.stringify({ commands: [
        { name: 'lookup', description: 'Find a record', options: [] },
      ] }), { status: 200 });
    },
  });
  assert.deepEqual(await bot.fetchCommands(), [
    { name: 'lookup', description: 'Find a record', options: [] },
  ]);
});
