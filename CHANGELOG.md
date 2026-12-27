# Changelog

## 0.8.0

- Add typed command option metadata to `Bot.command()` while preserving existing command registration signatures.
- Add `Bot.fetchCommands()` to retrieve the bot's registered command catalog.
- Keep existing HTTP, gateway, and OAuth2 APIs compatible.


## 0.4.0

- Add the beginner-friendly `Bot()` interface and keep `Client` as a compatibility alias.
- Load `MOUNTAIN_BOT_TOKEN` automatically from environment variables or `.env` using dotenv.
- Default to https://mountain.rustdactyl.tech while allowing custom server URLs.
- Add recipient-only ephemeral messages and bot command-prefix helpers.
- Forward gateway event subscriptions through the Bot instance.
