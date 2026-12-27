# mountain.js

The official JavaScript SDK for [Mountain](https://mountain.rustdactyl.tech). It includes the bot gateway client and a server-side OAuth2 client for third-party applications.

## Install

```sh
npm install @mountain-chat/mountain.js
```

## User OAuth2 (Login with Mountain)

Register an exact HTTPS redirect URL in the Developer Portal. Keep the client secret on your server; do not bundle it into browser JavaScript. Mountain uses authorization code + S256 PKCE. The current user scope is `identify`.

```js
const { OAuth2Client } = require('@mountain-chat/mountain.js');
const crypto = require('node:crypto');

const oauth = new OAuth2Client(process.env.MOUNTAIN_CLIENT_ID, process.env.MOUNTAIN_CLIENT_SECRET);
const state = crypto.randomBytes(32).toString('base64url');
const { url, codeVerifier } = oauth.authorizationUrl(
  'https://example.com/auth/mountain/callback',
  { state, scopes: ['identify'] },
);

// Store state and codeVerifier in the user's server-side session, then redirect to url.

// In the callback, compare the returned state with the session before exchanging code.
const tokens = await oauth.exchangeCode(
  callbackUrl.searchParams.get('code'),
  'https://example.com/auth/mountain/callback',
  { codeVerifier: session.codeVerifier },
);
const user = await oauth.fetchCurrentUser(tokens.access_token);

// Refresh tokens rotate: always persist the new refresh_token.
const refreshed = await oauth.refresh(tokens.refresh_token);

// Revoke the access/refresh pair when the user disconnects.
await oauth.revoke(refreshed.access_token);
```

The authorization helper returns the URL and generated PKCE verifier. Validate the callback state before exchanging the code. Access tokens expire after one hour; refresh tokens rotate on use. Never store client secrets or tokens in frontend code or source control.

## Bot quick start

Bot tokens are separate from user OAuth Bearer tokens.

```js
const { Bot, Intents } = require('@mountain-chat/mountain.js');

const bot = new Bot({ intents: Intents.default(), commandPrefix: '!' });
bot.on('ready', (user) => console.log('Logged in as', user.actor?.id));
bot.command('ping', async (ctx) => ctx.reply('Pong!'));
bot.login();
```

### Command options and discovery

Register typed options when defining a command. Existing calls without options remain compatible.

```js
bot.command('lookup', 'Find a record', async (ctx) => {
  await ctx.reply(`Searching for ${ctx.args[0]}`);
}, [
  { type: 3, name: 'query', description: 'Text to search', required: true },
]);

// Read the command catalog currently registered for this bot.
const commands = await bot.fetchCommands();
```

The options array is sent to Mountain when the command catalog is synchronized. Each command supports up to 25 JSON-compatible option definitions.

## License

MIT

### Bot presence

While the bot is connected, update its visible presence with:

```js
bot.setPresence('idle'); // online, idle, dnd, or invisible
```
