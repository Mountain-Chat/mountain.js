# mountain.js

The official JavaScript bot SDK for [Mountain](https://mountain.rustdactyl.tech).
It provides an EventEmitter-based client, Discord-style gateway events, REST
resource methods, intents, and prefix commands.

## Install

```sh
npm install @mountain-chat/mountain.js
```

Store your token in `.env` (never commit it):

```dotenv
MOUNTAIN_BOT_TOKEN=mtc_your_bot_token
```

## Quick start

```js
const { Bot, Intents } = require('@mountain-chat/mountain.js');

const bot = new Bot({
  intents: Intents.default(),
  commandPrefix: '!',
});

bot.on('ready', (user) => {
  console.log('Logged in as', bot.user?.name || user.actor?.id);
});

bot.command('ping', async (ctx) => {
  await ctx.reply('Pong!');
});

bot.on('messageCreate', (message) => {
  console.log(message.text || message.content);
});

bot.on('error', (error) => {
  console.error('Mountain bot error:', error);
});

bot.login().catch((error) => {
  console.error('Could not log in:', error);
});
```

## REST resources

- `await bot.fetchCurrentUser()`
- `await bot.fetchChannels()`
- `await bot.fetchChannel(channelId)`
- `await bot.fetchMessages(channelId, { limit: 50 })`
- `await bot.createMessage(channelId, 'Hello')`

Message creation uses the single REST method `createMessage()`. The API
checks channel membership and permissions. Bot HTTP requests authenticate with
`Authorization: Bot <token>` (not the user `Bearer` scheme). Bot profile reads
are limited to users who installed the bot personally or belong to a server
where it is installed.

## Gateway and events

The SDK uses Discord-style Hello, Identify, Dispatch, Heartbeat, and Heartbeat
ACK opcodes. Gateway events are emitted as camelCase names such as
`messageCreate`, `messageUpdate`, `presenceUpdate`, and `typingStart`.
Reconnects use backoff. Synchronous listener exceptions and rejected listener
promises are logged and isolated so they cannot crash the host process.

`Intents.default()` enables the standard event groups; `Intents.all()` enables
all currently supported groups. You can pass an integer bitfield or an Intents
instance in the constructor.

The client publishes registered commands to Mountain when it logs in, so they appear in channel autocomplete with the bot name. Callback exceptions and rejected listener promises are logged locally and sent to the bot's private runtime log in the developer portal. Use `ctx.reply()` to create a reply that visibly references the original message.
The client retries transient API login and gateway connection failures with backoff.

## Development

```sh
npm test
```

## License

MIT

### Bot presence

While the bot is connected, update its visible presence with:

```js
bot.setPresence('idle'); // online, idle, dnd, or invisible
```
