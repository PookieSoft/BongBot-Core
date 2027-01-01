# Project: BongBot-Core

## Project Description

A shared TypeScript library for the BongBot family of Discord bots, published as `@pookiesoft/bongbot-core` on GitHub Packages. It provides config validation, logging, an HTTP caller, embed and error builders, the info card, and the common bot startup functions. Consumers run it under both Node and Bun.

## Tech Stack:

- Library: TypeScript (ESM)
- Peer dependency: discord.js
- Logging storage: SQLite (the built-in `node:sqlite`, under both Node and Bun)
- Testing: Vitest (v8 coverage), MSW for HTTP mocking

## Code Conventions

Follow the TypeScript conventions in [`.claude/skills/typescript/SKILL.md`](.claude/skills/typescript/SKILL.md): naming and casing (including `snake_case` file names), formatting, file layout order, early returns, `interface` vs `type`, imports, type co-location, constant naming and dependency injection. Read it before writing or reviewing code.

The rules in this file are specific to this project and take precedence over the skill where they are more detailed.

## Project Structure

- `src/` - Main source code
    - `index.ts` - Package exports. Anything consumers use must be exported here
    - `extended_client.ts` - `ExtendedClient`, the discord.js client with a commands collection
    - `commands/` - Commands any bot can register: `logs.ts`, the owner-only `/logs`
    - `config/` - Environment config (`index.ts`), bot startup functions (`startups.ts`) and shutdown (`shutdown.ts`)
    - `helpers/` - `Caller`, embed and error builders, info card, random file, SQLite opener, utilities and shared interfaces
    - `loggers/` - Logger implementations (SQLite, file and console), the SQLite log reader, and the log types
    - `services/` - `logging_service.ts`, the `LOGGER` facade
    - `responses/` - Image assets, copied into `dist/` at build time
- `tests/` - Test files, mirroring the `src/` layout
    - `setup.ts` - Global Vitest setup: mocks `fs` and starts the MSW server
    - `mocks/` - MSW handlers and server
    - `utils/testSetup.ts` - Shared MSW and console-mock setup helpers

## Public API

This package is consumed by the other BongBot repos. Treat `src/index.ts` as its contract:

- Removing or renaming an export, or changing its signature, breaks consumers. Call it out in the PR.
- Code must run under both Node and Bun. The minimum versions are Node 24 and Bun 1.4 (`engines`), because `SqliteLogger` uses the built-in `node:sqlite`.

## Important Notes

- API calls should use `Caller` (it carries the SSRF protection). It throws `HttpError`, with a `status`, for a non-`2xx` response. Its `openWebSocket` opens websockets
- New components should have an accompanying test file and aim for 100% coverage
- Dependency Injection should be used to reduce individual complexity

## Test-Driven Development (Mandatory)

Every change in behaviour MUST strictly follow TDD using the Red-Green-Refactor cycle, however small or trivial it seems.

Tests assert behaviour, not implementation. A change that does not alter behaviour (e.g. re-architecting a service) needs no new failing test. The existing tests must cover the code and pass before and after, without changing what they assert. If coverage is missing, first add tests for the current behaviour.

1. **Red** - Write a failing test first that describes the desired behaviour. Run it and confirm it fails for the expected reason (not a syntax/import error) before writing any production code.
2. **Green** - Write the minimum production code needed to make the failing test pass. Do not add untested behaviour, speculative features, or extra branches.
3. **Refactor** - With all tests green, clean up the code and tests while keeping the full suite passing. Re-run tests after every refactor. Read the whole diff for the cycle, looking for duplication, dead branches, needless types and overlapping tests.

Rules:

- Never change behaviour in `src/` without a failing test that requires the change.
- Work in small increments: one behaviour per Red-Green-Refactor cycle.
- Bug fixes start with a test that reproduces the bug and fails before the fix is applied.
- Do not delete, skip (`.skip`, `.todo`), or weaken existing tests to make a change pass. If a test is genuinely wrong, fix the test as its own explicit step and explain why.
- Run the relevant test file after each step, and run the full suite (`npm test`) before considering a task complete. Coverage must not decrease.
- When reporting work, state the test(s) written, that they were observed failing, and that they now pass.
- Commit each cycle in three steps: the test as one commit, the code that passes it as the second, then a separate `refactor:` commit.
- Every cycle needs its `refactor:` commit. If there is nothing to refactor, add an empty one that says so: `git commit --allow-empty -m "refactor: nothing to refactor in <cycle>"`.
- A PR that changes behaviour without a `refactor:` commit for each cycle will be rejected.
- Negative paths must be explicitly tested. If a branch is unreachable, ask "why". If it is truly unreachable, remove it.

### Final pass: remove verbosity

After complete, validate all code with a sub agent for verbose logic, and refactor away any verbosity as a final pass to ensure minimal code is the final output.

The sub agent gives an unbiased review, because it starts with a fresh context and has this one task.

## Build and Development Commands

```bash
# Build (tsc, then copies src/responses into dist/)
npm run build

# Run all tests with coverage
npm test

# Run the tests that need no HTTP under Bun (MSW cannot intercept requests there)
npm run test:bun

# Run a single test file
npx vitest run tests/helpers/caller.test.ts

# Run tests matching a pattern
npx vitest run -t "should return"

# Format with Prettier
npx prettier --write .
npx prettier --check .
```

### Bot Startup Functions

`src/config/startups.ts` provides the startup paths consumers call:

- `basicStart` - Start a bot with a list of commands
- `startWithHandlers` - Start with commands plus custom event handlers
- `startWithFunctions` - Start with commands plus functions run on startup
- `startBot` - The shared implementation, taking a `BotStartConfig`
- `commandBuilder` - Registers `Command` objects on the client and returns their JSON for Discord

### Command Contract

The `Command` interface in `startups.ts` defines what consumer commands export:

- `data`: SlashCommandBuilder definition
- `fullDesc` (optional): Object with `description` and `options` for the help command
- `execute(interaction, bot)`: Main handler for slash commands. Returns a `CommandResponse`
- `msgFlag` (optional): `MessageFlags.Ephemeral`, to show the reply only to the user who ran the command
- `executeComponent(interaction, bot)` (optional): Handles buttons and menus whose custom ID starts with the command's name and a colon
- `autocomplete(interaction)` (optional): Suggests values while a user types an option
- `setupCollector(interaction, message)` (optional): Runs after the reply is sent, if the bot lists `setupCollector` in `additionalFunctions`
- `executeReply(message, bot)` (optional): Answers a mention with no other text. Returns a `MentionResponse`
- `executeLegacy(message, bot)` (optional): Answers a mention with text. Returns a `MentionResponse`

### Testing Setup

Tests use **Vitest**, which handles TypeScript and ESM natively. Configuration lives in `vitest.config.ts`.

- `tests/setup.ts` runs before every file. It mocks `fs` globally. Tests that need real files call `vi.unmock('fs')` and use a temporary folder.
- HTTP is mocked with MSW. Add shared handlers in `tests/mocks/handlers.ts`, or override per test with `server.use(...)`.

Vitest conventions:

- Import `vi` (and `describe`, `it`, `expect`, etc.) from `vitest`. `globals: true` is set, so the lifecycle hooks also work unimported.
- Mock modules with `vi.doMock(path, factory)` and then `await import(...)` the module under test (or use the hoisted `vi.mock`).
- A mock that the code under test calls with `new` must use a `function` (or `class`) implementation, not an arrow function.
- Use `vi.useFakeTimers()` for time-dependent tests.
- `JEST_WORKER_ID` is set in `vitest.config.ts`, because `src/config/index.ts` uses it to pick `./src/` as the media root.
- `npm test` writes `report.json`, `coverage/` (including `coverage-summary.json` and `lcov.info`) and `test-results/junit.xml`, which CI reads. Keep those reporters when changing the config.
