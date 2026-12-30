# Changelog

## 0.8.0

- Complete bot command registration and retrieval against the versioned API.
- Use the Discord-style `Authorization: Bot` scheme for bot REST requests.
- Report bounded runtime diagnostics to Mountain; secrets are redacted server-side.
- Keep the existing gateway v2 handshake and all 0.7.0 public APIs compatible.
- Add `Bot.fetchCommands()` to inspect the command definitions registered for the authenticated bot.
- Preserve the existing 0.7.0 client, gateway, and command APIs.
## 0.7.1

- Add optional Discord-style command option metadata while keeping existing command registration compatible.
- Preserve the 0.7.0 HTTP, gateway, and event APIs.


## 0.4.0

- Add the beginner-friendly `Bot()` interface and keep `Client` as a compatibility alias.
- Load `MOUNTAIN_BOT_TOKEN` automatically from environment variables or `.env` using dotenv.
- Default to https://mountain.rustdactyl.tech while allowing custom server URLs.
- Add recipient-only ephemeral messages and bot command-prefix helpers.
- Forward gateway event subscriptions through the Bot instance.
