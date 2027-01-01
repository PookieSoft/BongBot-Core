# BongBot-Core

![Build Status](https://img.shields.io/github/actions/workflow/status/PookieSoft/BongBot-Core/deploy.yml?label=Production%20Deploy&logo=github)
![Coverage](https://codecov.io/gh/PookieSoft/BongBot-Core/branch/main/graph/badge.svg)
![License](https://img.shields.io/github/license/PookieSoft/BongBot-Core?v=2)
![Node Version](https://img.shields.io/badge/node-%3E%3D24.0.0-brightgreen?logo=node.js)

Core Package for re-usable aspects of BongBot family Discord Bots.
Functions included in the package include:

- Standard config validation to ensure bots will operate at runtime
- Logging Frameworks used by Bots
- Caller Utilities used by Bots
- Consolodated "infocard" used by bots
- Expanded embed builder and error builder frameworks
- common bot initialisation scripts

The package is published as an NPM package and has typescript compatability.
Install using `npm i @pookiesoft/bongbot-core

## Requirements

Node 24 or later, or Bun 1.4 or later. Older versions do not have the built-in `node:sqlite` module that the logger and `openSqliteDatabase` use.

## Logging

Logs are written to `./logs`, in the bot's working directory. The package does not create this folder. If it is missing, the logger warns once and logs to the console instead.

In Docker, attach a volume to the `logs` folder to keep logs when the container is removed.

The default logger writes to a SQLite database named after the date, such as `logs/2026-12-19.db`. The first write after midnight UTC starts a new file. Core never deletes old files, so set up a clean-up job on the host if you need one.

### Read logs in Discord

`LOGS_COMMAND` adds a `/logs` command, which shows recent logs, newest first. Add it to your bot's commands:

```ts
import { basicStart, commandBuilder, LOGS_COMMAND } from '@pookiesoft/bongbot-core';

await basicStart('PookieSoft', 'BongBot', (bot) => commandBuilder(bot, [LOGS_COMMAND]));
```

- **Only the owner of the Discord application can use it,** or any member of the team that owns it. Logs cover every server the bot is in, so server administrators are refused.
- Replies are only visible to the person who ran the command.
- Bots that share a `logs` folder also see each other's entries.
- It needs a logger that can read back its entries. The default one can. The `file` logger cannot, and a custom logger can by adding `read` and `readEntry`.

If your bot does not start through Core, pass button and menu presses whose ID starts with `logs:` to `LOGS_COMMAND.executeComponent(interaction, bot)`.

## Autocomplete and mentions

Core passes autocomplete to the `autocomplete(interaction)` method of the command being typed. A bot that forwards autocomplete itself should stop, or it answers twice.

Answering mentions is off by default. To turn it on, add `messageCreate` to `handlers`, and keep `interactionCreate` for slash commands:

```ts
import { commandBuilder, startBot } from '@pookiesoft/bongbot-core';

await startBot({
    owner: 'PookieSoft',
    repo: 'BongBot',
    commandBuilder: (bot) => commandBuilder(bot, [quote, chat]),
    handlers: ['interactionCreate', 'messageCreate'],
    mentionHint: 'You need to say something when you mention me.',
});
```

| The mention       | Goes to the first command with |
| ----------------- | ------------------------------ |
| Has no other text | `executeReply(message, bot)`   |
| Has text          | `executeLegacy(message, bot)`  |

Both methods return the reply to send. If no command has the method, Core replies with `mentionHint`, or not at all if you leave it out.

## Shutdown

Packages close what they opened when the process receives `SIGINT` or `SIGTERM`. A bot that uses them has nothing to add, whether or not it starts through Core.

### In a package

Call `onShutdown` when you open something, such as a database:

```ts
import { onShutdown, openSqliteDatabase } from '@pookiesoft/bongbot-core';

const database = openSqliteDatabase('./data/quotes.db');
onShutdown('the quotes database', () => database.close());
```

Every package's cleanup runs at the same time, for up to 5 seconds. If one fails or runs out of time, Core logs an error and carries on. This also works when each package bundles its own copy of Core.

The first call adds a handler for both signals to the process, even in a bot that never imports Core.

### In a bot

| The bot                         | After the packages have closed                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------ |
| Starts through Core             | Core disconnects from Discord, for up to 2 seconds, closes the loggers and exits with code 0     |
| Has no signal handler           | The process exits with code 130 for `SIGINT` or 143 for `SIGTERM`                                |
| Has a signal handler of its own | Nothing. The handler decides when to exit, and runs as soon as the packages have started closing |

If your own handler calls `process.exit()` straight away, any cleanup that has to wait is cut short, such as a request to Discord. A bot that starts through Core should not have a handler that exits.

Docker kills a container 10 seconds after asking it to stop, by default.

## Response images

Error replies attach a random image. Core comes with its own, so this needs no setup. To use yours instead, put them in `dist/responses`, in the folder your bot runs from.

If you bundle your bot into one file, Core's images are not in the bundle. Copy them, or your own, to a `responses` folder beside that file. If Core finds no images, it sends the reply without one.

## SQLite databases

`openSqliteDatabase` opens a database under Node or Bun, and creates the file and its folder if they are missing. If another program has locked the database, it waits up to 5 seconds.

```ts
import { openSqliteDatabase } from '@pookiesoft/bongbot-core';

const database = openSqliteDatabase('./data/bot.db');
```

If it cannot open the database, it throws an error that names the path and keeps the original error as its `cause`.

## Configuration

Configuration is loaded from environment variables. Required and optional variables:

| Variable               | Required                  | Default                                 | Description                                                                 |
| ---------------------- | ------------------------- | --------------------------------------- | --------------------------------------------------------------------------- |
| `DISCORD_API_KEY`      | Yes                       | —                                       | Discord bot token.                                                          |
| `QUOTEDB_URL`          | No                        | `https://quotes.elmu.dev/api/v1/quotes` | Base URL for the QuoteDB API. Override to point at a different instance.    |
| `QUOTEDB_API_KEY`      | No                        | `null`                                  | API key for QuoteDB.                                                        |
| `QUOTEDB_USER_ID`      | No                        | `null`                                  | User ID for QuoteDB.                                                        |
| `GOOGLE_API_KEY`       | No                        | `null`                                  | Google API key.                                                             |
| `GOOGLE_CX`            | No                        | `null`                                  | Google Custom Search engine ID.                                             |
| `OPENAI_ACTIVE`        | No                        | `false`                                 | Set to `true` to enable OpenAI integration. Requires `OPENAI_API_KEY`.      |
| `OPENAI_API_KEY`       | If `OPENAI_ACTIVE=true`   | `null`                                  | OpenAI API key.                                                             |
| `OPENAI_MODEL`         | No                        | `gpt-4o`                                | OpenAI model name.                                                          |
| `GOOGLEAI_ACTIVE`      | No                        | `false`                                 | Set to `true` to enable Google AI integration. Requires `GOOGLEAI_API_KEY`. |
| `GOOGLEAI_API_KEY`     | If `GOOGLEAI_ACTIVE=true` | `null`                                  | Google AI API key.                                                          |
| `GOOGLEAI_MODEL`       | No                        | `gemini-2.5-flash-lite`                 | Google AI text model.                                                       |
| `GOOGLEAI_IMAGE_MODEL` | No                        | `gemini-2.5-flash-image-preview`        | Google AI image model.                                                      |
