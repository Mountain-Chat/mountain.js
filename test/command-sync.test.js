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
