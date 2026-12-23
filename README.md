# mountain.js

The official JavaScript SDK for [Mountain](https://mountain.rustdactyl.tech). Requires
Node.js 22 or newer.

## Install

```sh
npm install @mountain-chat/mountain.js
```

The SDK loads `MOUNTAIN_BOT_TOKEN` from the process environment or a local `.env`
file automatically with dotenv. Keep `.env` out of version control.

```dotenv
MOUNTAIN_BOT_TOKEN=mtc_your_bot_token
```

## Quick start

```js
const { Bot } = require('@mountain-chat/mountain.js');

const bot = new Bot(); // reads MOUNTAIN_BOT_TOKEN automatically

bot.on('command_message', (message) => {
  console.log(message.command.name, message.command.arguments);
});

async function main() {
  console.log(await bot.me());
  console.log(await bot.channels());
  await bot.connect();
  bot.sendMessage('GROUP_CHANNEL_ID', 'Hello in a group!');
  bot.sendDm('INSTALLED_BOT_DM_ID', 'Hello in a private DM!');
}
main().catch(console.error);
```

Pass a token explicitly when preferred:

```js
const bot = new Bot('mtc_your_bot_token');
```

The default API address is `https://mountain.rustdactyl.tech`. For a self-hosted or
development server, override it:

```js
const bot = new Bot({ token: process.env.MOUNTAIN_BOT_TOKEN, baseUrl: 'https://chat.example.com/api' });
```

## API helpers

- `bot.discover()`, `bot.health()`, `bot.me()`
- `bot.user(userId)`
- `bot.channels()`, `bot.channel(channelId)`, `bot.messages(channelId, { limit: 50 })`
- `bot.commandPrefix()` reads the current prefix; `bot.commandPrefix('!')` updates it.
  The default prefix is `/`.

HTTP methods return promises, as is idiomatic in JavaScript. The WebSocket gateway
automatically sends heartbeats and emits `event` plus an event named after each opcode.

## Messages and commands

```js
await bot.connect();
bot.sendMessage('GROUP_CHANNEL_ID', 'A group message');
bot.sendDm('INSTALLED_BOT_DM_ID', 'A direct message');
bot.sendDm('INSTALLED_BOT_DM_ID', 'A private ephemeral response', { ephemeral: true });
```

Ephemeral messages are delivered only to the other DM participant and are not stored in
message history. Events include `expires_at`; recipient clients should remove the message
when it expires (15 minutes after delivery). Attachments are not currently supported.

Messages beginning with the configured command prefix are emitted as `command_message`
events with parsed `command.name`, `command.arguments`, and `command.prefix` fields.
The default prefix is `/`; use `await bot.commandPrefix('!')` to choose another prefix.

Use `sendMessage` for group conversations and `sendDm` for one-to-one DMs. Bots may DM only users who installed them for personal use. Bots cannot send unsolicited
direct messages. Server-installed bots follow the server's channel permissions.

## Errors and security

Errors derive from `MountainError`: `APIError` exposes `status` and `code`;
`GatewayError` describes gateway failures. The SDK never prints bearer tokens.

## Development

```sh
npm test
```

## Publishing

Releases are published by the GitHub release workflow using npm trusted publishing.

## License

MIT
