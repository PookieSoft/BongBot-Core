import { GatewayIntentBits, MessageFlags, SlashCommandBuilder } from 'discord.js';
import type {
    Message,
    MessageReplyOptions,
    InteractionReplyOptions,
    TextBasedChannel,
    Interaction,
    ApplicationCommandDataResolvable,
    ChatInputCommandInteraction,
    MessageComponentInteraction,
    SlashCommandOptionsOnlyBuilder,
    SlashCommandSubcommandsOnlyBuilder,
    CacheType,
} from 'discord.js';
import { ExtendedClient } from '../extended_client.js';
import { validateRequiredConfig } from './index.js';
import { closeOnStopSignal } from './shutdown.js';
import LOGGER from '../services/logging_service.js';
import { buildUnknownError } from '../helpers/error_builder.js';
import { getRepoInfoFromAPI, generateCard } from '../helpers/info_card.js';
import crypto from 'crypto';

/** How many old deployment cards are deleted at once, to stay clear of Discord's rate limits. */
const DELETE_CONCURRENCY = 5;

/** Discord JSON error codes (see discord.js `RESTJSONErrorCodes`). */
const UNKNOWN_MESSAGE = 10008;
const MISSING_ACCESS = 50001;
const MISSING_PERMISSIONS = 50013;

type BotEventHandler = (bot: ExtendedClient, config: BotStartConfig, ...args: any[]) => Promise<void>;

const handlerMap: Map<string, BotEventHandler> = new Map([
    [
        'interactionCreate',
        async (bot, { additionalFunctions = [] }, interaction) =>
            await interactionCreateHandler(interaction, bot, additionalFunctions),
    ],
    ['messageCreate', async (bot, { mentionHint }, message) => await messageCreateHandler(message, bot, mentionHint)],
]);

/**
 * Spins up a BongBot with only the default `interactionCreate` handler wired
 * in. This is the fastest way to get a working bot for simple use cases.
 *
 * Internally delegates to {@link startBot}.
 *
 * @param owner           GitHub owner/org the bot runs for (used for the info card).
 * @param repo            GitHub repository name the bot runs for.
 * @param commandBuilder  Factory that receives the constructed client and returns
 *                        the list of slash commands to register.
 * @returns A logged-in, ready-to-use {@link ExtendedClient}.
 *
 * @example
 * ```ts
 * import { basicStart } from 'bongbot-core';
 * const bot = await basicStart('PookieSoft', 'BongBot', (client) => [...]);
 * ```
 */
export async function basicStart(
    owner: string,
    repo: string,
    commandBuilder: (bot: ExtendedClient) => Array<ApplicationCommandDataResolvable>
): Promise<ExtendedClient> {
    return await startBot({
        owner: owner,
        repo: repo,
        commandBuilder: commandBuilder,
    });
}

/**
 * Starts a BongBot and attaches an explicit list of Discord event handlers on
 * top of the defaults. Use this when you want the bot to respond to events
 * beyond plain slash commands.
 *
 * Internally delegates to {@link startBot}.
 *
 * @param owner           GitHub owner/org the bot runs for.
 * @param repo            GitHub repository name the bot runs for.
 * @param commandBuilder  Factory returning the list of slash commands to register.
 * @param handlers        Discord.js event names to enable (e.g. `['interactionCreate']`).
 *                        Only handlers present in the internal handler map are wired up.
 * @returns A logged-in, ready-to-use {@link ExtendedClient}.
 */
export async function startWithHandlers(
    owner: string,
    repo: string,
    commandBuilder: (bot: ExtendedClient) => Array<ApplicationCommandDataResolvable>,
    handlers: string[]
): Promise<ExtendedClient> {
    return await startBot({
        owner: owner,
        repo: repo,
        commandBuilder: commandBuilder,
        handlers: handlers,
    });
}

/**
 * Starts a BongBot and wires up additional per-command hook functions that run
 * after a command's `execute` completes. Each name in `additionalFunctions`
 * must exist as a method on the command object to be invoked.
 *
 * Internally delegates to {@link startBot}.
 *
 * @param owner               GitHub owner/org the bot runs for.
 * @param repo                GitHub repository name the bot runs for.
 * @param commandBuilder      Factory returning the list of slash commands to register.
 * @param additionalFunctions Names of extra post-execute hook functions to invoke
 *                            on each command (e.g. `['trackUsage']`).
 * @returns A logged-in, ready-to-use {@link ExtendedClient}.
 */
export async function startWithFunctions(
    owner: string,
    repo: string,
    commandBuilder: (bot: ExtendedClient) => Array<ApplicationCommandDataResolvable>,
    additionalFunctions: string[]
): Promise<ExtendedClient> {
    return await startBot({
        owner: owner,
        repo: repo,
        commandBuilder: commandBuilder,
        additionalFunctions: additionalFunctions,
    });
}

/**
 * Core bootstrap routine that all `*Start` helpers ultimately call. Prefer
 * this directly when you need the full set of options in one place.
 *
 * Responsibilities:
 * 1. Validates required environment variables via {@link validateRequiredConfig}.
 * 2. Generates a fresh session id (`process.env.SESSION_ID`) for correlation.
 * 3. Fetches GitHub deployment info for the info card.
 * 4. Constructs an {@link ExtendedClient} with sensible default intents.
 * 5. Registers the requested event handlers and slash commands.
 * 6. Closes the packages, the connection and the loggers when the process is told to stop.
 * 7. Logs in with `DISCORD_API_KEY` and posts the deployment info card on ready.
 *
 * @param config See {@link BotStartConfig} for the accepted fields.
 * @returns A logged-in, ready-to-use {@link ExtendedClient}.
 * @throws If required env vars are missing, or if command registration fails.
 */
export async function startBot(config: BotStartConfig): Promise<ExtendedClient> {
    const { owner, repo, commandBuilder, handlers = ['interactionCreate'] } = config;

    /** validate and assign session */
    validateRequiredConfig();
    process.env.SESSION_ID = crypto.randomUUID();

    const data = await getRepoInfoFromAPI(owner, repo);
    const token: string = process.env.DISCORD_API_KEY!;
    const bot: ExtendedClient = new ExtendedClient(
        { intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] },
        LOGGER.default,
        data
    );
    const commands: Array<ApplicationCommandDataResolvable> = commandBuilder(bot);
    for (const [eventName, handler] of handlerMap) {
        if (!handlers?.includes(eventName)) continue;
        bot.on(eventName, async (...args) => {
            try {
                await handler(bot, config, ...args);
            } catch (err) {
                bot.logger!.error(err as Error);
            }
        });
    }
    bot.on('clientReady', async () => {
        try {
            await bot.application!.commands.set(commands);
            console.log('Commands Initiated!');
            await postDeploymentMessage(bot);
        } catch (error) {
            bot.logger!.error(error as Error);
            throw new Error('Issue setting up commands or post-deployment message');
        }
    });
    closeOnStopSignal(bot);
    /** login to bot */
    bot.login(token);
    console.log('BongBot Online!');
    console.log(`sessionId: ${process.env.SESSION_ID}`);
    return bot;
}
async function interactionCreateHandler(
    interaction: Interaction,
    bot: ExtendedClient,
    additionalFunctions: string[]
): Promise<void> {
    if (interaction.isMessageComponent()) {
        await bot.commands.get(interaction.customId.split(':')[0])?.executeComponent?.(interaction, bot);
        return;
    }
    if (interaction.isAutocomplete()) {
        await bot.commands.get(interaction.commandName)?.autocomplete?.(interaction);
        return;
    }
    if (!interaction.isCommand()) {
        return;
    }

    try {
        const command = bot.commands!.get(interaction.commandName);
        if (!command) return;
        await interaction.deferReply({ flags: command.msgFlag || MessageFlags.Loading });
        const response = await command.execute(interaction, bot);
        if (response?.isError === true && interaction.replied) {
            await interaction.deleteReply();
        }
        const message = await interaction.followUp(response);
        for (const funcName of additionalFunctions) {
            if (command && typeof (command as any)[funcName] === 'function') {
                await (command as any)[funcName](interaction, message);
            }
        }
    } catch (error) {
        if (interaction.replied) {
            await interaction.deleteReply();
        }
        await interaction.followUp((await buildUnknownError(error)) as InteractionReplyOptions);
    }
}

/** Answers a message that mentions the bot with the first command that has the hook for it. */
async function messageCreateHandler(message: Message, bot: ExtendedClient, mentionHint?: string): Promise<void> {
    const botId = bot.user!.id;
    if (message.author.bot || !message.mentions.users.has(botId)) return;
    const text = message.content.replace(new RegExp(`<@!?${botId}>`, 'g'), '').trim();
    const hook = text ? 'executeLegacy' : 'executeReply';
    const command = bot.commands.find((candidate) => candidate[hook]);
    if (!command) {
        if (mentionHint) await message.reply(mentionHint);
        return;
    }

    let thinking: Message | undefined;
    let response: unknown;
    try {
        thinking = await message.reply({ content: 'BongBot is thinking...', allowedMentions: { repliedUser: false } });
        response = await command[hook]!(message, bot);
    } catch (error) {
        response = await buildUnknownError(error);
    }
    try {
        await thinking?.delete();
    } catch (error) {
        bot.logger.error(error as Error);
    }
    await message.reply(response as MessageReplyOptions);
}

const postDeploymentMessage = async (bot: ExtendedClient) => {
    if (!process.env.DISCORD_CHANNEL_ID) {
        bot.logger!.error(new Error('DISCORD_CHANNEL_ID not set'));
        return;
    }
    const channel = await bot.channels.fetch(process.env.DISCORD_CHANNEL_ID);
    if (!channel || !channel.isTextBased()) return;
    if (!('send' in channel && typeof channel.send === 'function')) return;
    const previousCards = await fetchPreviousDeploymentCards(bot, channel);
    await runWithConcurrency(previousCards, DELETE_CONCURRENCY, (m) => deleteDeploymentMessage(bot, m));
    // Send the composed embed to the channel.
    const card = await generateCard(bot);
    await channel.send({ embeds: [card] });
};

async function fetchPreviousDeploymentCards(bot: ExtendedClient, channel: TextBasedChannel): Promise<Message[]> {
    try {
        const messages = await channel.messages.fetch({ limit: 100 });
        const previousCards = messages.filter(
            (msg: Message) =>
                msg.author.id === bot.user!.id &&
                msg.embeds.some(
                    (embed) =>
                        embed.title?.includes(bot.deploymentInfo.repo) ||
                        embed.description?.includes(bot.deploymentInfo.repo)
                )
        );
        return [...previousCards.values()];
    } catch (err) {
        if ((err as DiscordError).code === MISSING_ACCESS) {
            bot.logger.error(
                new Error(
                    'Could not fetch recent messages to clean up old deployment cards: the bot is missing the View Channel or Read Message History permission'
                )
            );
            return [];
        }
        bot.logger.error(
            new Error(`Could not fetch recent messages to clean up old deployment cards: ${(err as Error).message}`)
        );
        return [];
    }
}

async function runWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
    const queue = [...items];
    const runNext = async (): Promise<void> => {
        for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
            await worker(item);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, runNext));
}

async function deleteDeploymentMessage(bot: ExtendedClient, message: Message): Promise<void> {
    try {
        await message.delete();
    } catch (err) {
        if ((err as DiscordError).code === UNKNOWN_MESSAGE) {
            bot.logger.info(`Deployment message ${message.id} was already deleted`);
            return;
        }
        if ((err as DiscordError).code === MISSING_PERMISSIONS) {
            bot.logger.error(
                new Error(
                    `Could not delete deployment message ${message.id}: the bot is missing the Manage Messages permission`
                )
            );
            return;
        }
        bot.logger.error(new Error(`Failed to delete deployment message ${message.id}: ${(err as Error).message}`));
    }
}

/**
 * Registers an array of {@link Command} objects onto a bot and returns the
 * JSON command payload ready to pass to Discord's application command API.
 *
 * Skips `null`, `undefined` and `false`, so callers can include commands
 * conditionally without guarding the array themselves.
 *
 * @param bot            The bot instance whose `commands` collection will be populated.
 * @param commandsArray  Commands to register.
 * @returns Array of command payloads suitable for `client.application.commands.set(...)`.
 * @throws {Error} If a command lacks `data.name` or `execute`, or its name is already registered.
 *
 * @example
 * ```ts
 * import { basicStart, commandBuilder } from 'bongbot-core';
 * import quote from './commands/quote.js';
 *
 * const bot = await basicStart('PookieSoft', 'BongBot', (client) =>
 *   commandBuilder(client, [quote])
 * );
 * ```
 */
export function commandBuilder(bot: ExtendedClient, commandsArray: (Command | null | undefined | false)[]): Array<any> {
    const commands: Array<any> = [];
    for (const [index, command] of commandsArray.entries()) {
        if (command === null || command === undefined || command === false) continue;
        assertComplete(command, index);
        const name = command.data.name;
        if (bot.commands.has(name)) throw new Error(`The command "${name}" is already registered`);
        bot.commands.set(name, command);
        commands.push(command.data.toJSON());
    }
    return commands;
}

/** Types do not cover this, because esbuild and Vitest strip them. */
function assertComplete({ data, execute }: Partial<Command>, index: number): void {
    const missing: string[] = [];
    if (!data?.name) missing.push('data.name');
    if (typeof execute !== 'function') missing.push('execute');
    if (missing.length === 0) return;
    const label = data?.name ? `"${data.name}"` : `at index ${index}`;
    throw new Error(`The command ${label} is missing ${missing.join(', ')}`);
}

/** The parts of a discord.js `DiscordAPIError` this file reads. */
interface DiscordError extends Error {
    code?: number | string;
}

/**
 * Options accepted by {@link startBot}.
 */
export interface BotStartConfig {
    /** GitHub owner/org used to fetch repository info for the deployment card. */
    owner: string;
    /** GitHub repository name used to fetch repository info for the deployment card. */
    repo: string;
    /** Factory that receives the constructed client and returns the slash commands to register. */
    commandBuilder: (bot: ExtendedClient) => Array<ApplicationCommandDataResolvable>;
    /** Optional list of post-execute hook method names to invoke on each command. */
    additionalFunctions?: string[];
    /** Discord.js event names to enable. Defaults to `['interactionCreate']`. Add `messageCreate` to answer mentions. */
    handlers?: string[];
    /** Reply to a mention that no command handles. Leave it out to send nothing. */
    mentionHint?: string;
}

/**
 * Shape of a slash command module registered with the bot.
 *
 * Extra properties are allowed so individual commands can expose hook functions
 * such as analytics trackers, which are then invoked via `additionalFunctions`.
 */
export interface Command {
    /** The slash command definition as built with discord.js builders. */
    data: SlashCommandBuilder | SlashCommandOptionsOnlyBuilder | SlashCommandSubcommandsOnlyBuilder;
    /**
     * Called when a user invokes this command. Returned value is forwarded to
     * `interaction.followUp(...)`.
     */
    execute(interaction: ChatInputCommandInteraction<CacheType>, client: any): Promise<any>;
    /**
     * Called when a user presses a button or uses a menu whose custom ID starts with this command's name
     * and a colon, e.g. `logs:entry`. Leave it out if the command collects its own components.
     */
    executeComponent?(interaction: MessageComponentInteraction, client: any): Promise<void>;
    /** Arbitrary hook functions referenced by `additionalFunctions` in {@link BotStartConfig}. */
    [key: string]: any;
}
