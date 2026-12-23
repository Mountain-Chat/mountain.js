# mountain.js

The official JavaScript SDK for [Mountain](https://mountain.rustdactyl.tech). It talks to
Mountain's public HTTP API and WebSocket gateway. Requires Node.js 22 or newer.

> **Early release.** Mountain's API is still being built, so this library covers only what
> the API offers today: discovery, health, token identity, and the gateway (heartbeat,
> direct messages, typing and presence). It will grow with the API.

## Installation

```sh
npm install @mountain-chat/mountain.js
```

## Usage

Pass the API address you use (`https://api.<domain>` or `https://<domain>/api`) and a bearer token.

```js
const { Client } = require('@mountain-chat/mountain.js');

const client = new Client('https://api.example.com', process.env.MOUNTAIN_TOKEN);

console.log(await client.discover());
console.log(await client.me()); // { id, type: 'user' | 'bot', scopes: [...] }
console.log(await client.user('USER_ID'));
console.log(await client.channels());
console.log(await client.messages('CHANNEL_ID', { limit: 50 }));

const gateway = client.gateway();
gateway.on('dm_message', (message) => console.log(message));
await gateway.connect(); // heartbeats are sent for you
gateway.setPresence('online');
```

Resource helpers: `user(userId)`, `channels()`, `channel(channelId)`, and `messages(channelId, { limit: 50 })`. Profile and conversation access is scope- and membership-checked by the server; message reads return the latest 1–100 messages.

Gateway helpers: `sendDm(channelId, content)`, `typingStart`, `typingStop`,
`setPresence(status)` (`online`, `idle`, `dnd`, `invisible`) and `send(op, data)` for raw
events. Every event is also emitted as `event` with `{ op, d }`. Typing and presence operations require a user token. A bot may DM only a human who installed it for personal use and only in a channel where the bot is a member; unsolicited DMs are not permitted.

The gateway authenticates with an `Authorization` header. Node's built-in WebSocket can send
it, but browsers cannot, so use the gateway from a server-side process (or pass a WebSocket
class such as the `ws` package as the `WebSocket` option).

Errors derive from `MountainError`: `APIError` (has `status` and `code`) and `GatewayError`.
Keep tokens out of source code and logs; the library never prints them.

## Development

```sh
npm test
```

## Publishing

Releases are published by `.github/workflows/publish.yml` when a GitHub release is
published, using npm trusted publishing (no token is stored in the repository).

## License

MIT
