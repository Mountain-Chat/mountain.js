# Changelog

## 0.8.0

- Complete bot command registration and retrieval against the versioned API.
- Use the Discord-style `Authorization: Bot` scheme for bot REST requests.
- Report bounded runtime diagnostics to Mountain; secrets are redacted server-side.
- Keep the existing gateway v2 handshake and all 0.7.0 public APIs compatible.


## 0.4.0

- Add the beginner-friendly `Bot()` interface and keep `Client` as a compatibility alias.
- Load `MOUNTAIN_BOT_TOKEN` automatically from environment variables or `.env` using dotenv.
- Default to https://mountain.rustdactyl.tech while allowing custom server URLs.
- Add recipient-only ephemeral messages and bot command-prefix helpers.
- Forward gateway event subscriptions through the Bot instance.
