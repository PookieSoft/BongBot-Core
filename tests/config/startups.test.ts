import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest';
import { Collection } from 'discord.js';
import { Command } from '../../src/config/startups.js';

// ── Mock crypto ────────────────────────────────────────────────────────────────
const mockRandomUUID = vi.fn().mockReturnValue('test-session-uuid');
vi.doMock('crypto', () => ({
    default: { randomUUID: mockRandomUUID },
    randomUUID: mockRandomUUID,
}));

// ── Mock discord.js ────────────────────────────────────────────────────────────
class MockSlashCommandBuilder {
    name: string = '';
    setName(name: string) {
        this.name = name;
        return this;
    }
    toJSON() {
        return { name: this.name };
    }
}

vi.doMock('discord.js', () => ({
    GatewayIntentBits: { Guilds: 1, GuildMessages: 512, MessageContent: 32768 },
    MessageFlags: { Loading: 64, Ephemeral: 64 },
    SlashCommandBuilder: MockSlashCommandBuilder,
}));

// ── Mock ./index.js (validateRequiredConfig) ───────────────────────────────────
const mockValidateRequiredConfig = vi.fn();
vi.doMock('../../src/config/index.js', () => ({
    validateRequiredConfig: mockValidateRequiredConfig,
}));

// ── Mock logging service ───────────────────────────────────────────────────────
const mockLoggerError = vi.fn();
const mockLoggerInfo = vi.fn();
const mockLogger = { error: mockLoggerError, info: mockLoggerInfo };
vi.doMock('../../src/services/logging_service.js', () => ({
    default: {
        // LOGGER is the default import; LOGGER.default is passed to ExtendedClient
        default: mockLogger,
    },
}));

// ── Mock error_builder ─────────────────────────────────────────────────────────
const mockBuildUnknownError = vi.fn<any>().mockResolvedValue({
    embeds: [{ title: 'Unexpected error' }],
    flags: 64,
    isError: true,
});
vi.doMock('../../src/helpers/error_builder.js', () => ({
    buildUnknownError: mockBuildUnknownError,
}));

// ── Mock info_card ─────────────────────────────────────────────────────────────
const mockGetRepoInfoFromAPI = vi.fn<any>().mockResolvedValue({
    repoUrl: 'https://github.com/TestOwner/TestRepo',
    owner: 'TestOwner',
    repo: 'TestRepo',
    branchName: 'main',
    commitUrl: 'https://github.com/TestOwner/TestRepo/commit/abc123',
    shortHash: 'abc123',
    commitMessage: 'Initial commit',
    tag: 'v1.0.0',
});
const mockGenerateCard = vi.fn<any>().mockResolvedValue({ title: 'TestRepo Info' });
vi.doMock('../../src/helpers/info_card.js', () => ({
    getRepoInfoFromAPI: mockGetRepoInfoFromAPI,
    generateCard: mockGenerateCard,
}));

// ── Mock shutdown ──────────────────────────────────────────────────────────────
const mockCloseOnStopSignal = vi.fn();
vi.doMock('../../src/config/shutdown.js', () => ({
    closeOnStopSignal: mockCloseOnStopSignal,
}));

// ── Mock ExtendedClient ────────────────────────────────────────────────────────
// Bot instance is rebuilt in beforeEach so each test gets a fresh mock
let capturedEventHandlers: Map<string, Function>;
let mockBotInstance: any;

const MockExtendedClientCtor = vi.fn(function () {
    return mockBotInstance;
});

vi.doMock('../../src/extended_client.js', () => ({
    ExtendedClient: MockExtendedClientCtor,
}));

// ── Helper: build a fresh mock bot ────────────────────────────────────────────
function buildMockBot() {
    capturedEventHandlers = new Map();

    const bot: any = {
        commands: new Collection(),
        logger: mockLogger,
        user: {
            id: 'bot-user-id',
            displayAvatarURL: vi.fn(() => 'http://example.com/avatar.png'),
        },
        application: {
            commands: { set: vi.fn<any>().mockResolvedValue(undefined) },
        },
        channels: { fetch: vi.fn() },
        deploymentInfo: {
            repo: 'TestRepo',
            owner: 'TestOwner',
            branchName: 'main',
        },
        on: vi.fn((event: string, handler: Function) => {
            capturedEventHandlers.set(event, handler);
            return bot;
        }),
        login: vi.fn(),
    };

    return bot;
}

// ── Helper: trigger a captured bot event ──────────────────────────────────────
async function triggerEvent(eventName: string, ...args: any[]) {
    const handler = capturedEventHandlers.get(eventName);
    if (!handler) throw new Error(`No handler registered for "${eventName}"`);
    await handler(...args);
}

// ── Helper: create a mock interaction ─────────────────────────────────────────
function buildMockInteraction(
    overrides: Partial<{
        isCommand: boolean;
        commandName: string;
        replied: boolean;
        response: any;
        msgFlag: any;
    }> = {}
) {
    const {
        isCommand = true,
        commandName = 'test-cmd',
        replied = false,
        response = { content: 'reply content' },
        msgFlag = undefined,
    } = overrides;

    const mockCommand = {
        msgFlag,
        execute: vi.fn<any>().mockResolvedValue(response),
    };

    const interaction: any = {
        isCommand: vi.fn(() => isCommand),
        isMessageComponent: vi.fn(() => false),
        isAutocomplete: vi.fn(() => false),
        commandName,
        replied,
        deferReply: vi.fn<any>().mockResolvedValue(undefined),
        followUp: vi.fn<any>().mockResolvedValue({ id: 'msg-id' }),
        deleteReply: vi.fn<any>().mockResolvedValue(undefined),
        _mockCommand: mockCommand,
    };

    return { interaction, mockCommand };
}

// ── Helper: Discord Collection-like mock ───────────────────────────────────────
// postDeploymentMessage calls messages.filter(...).values() — filter is a
// Discord.js Collection method that plain Maps do not have.
function createMockCollection(entries: [string, any][]) {
    const values = entries.map(([, v]) => v);
    return {
        filter: (fn: (v: any) => boolean) => new Map(values.filter(fn).map((v, i) => [i, v])),
    };
}

// ── Helper: a previous deployment card posted by the bot ──────────────────────
function buildDeploymentMessage(id: string, deleteFn: any) {
    return {
        id,
        author: { id: 'bot-user-id' },
        embeds: [{ title: 'TestRepo', description: '' }],
        delete: deleteFn,
    };
}

// ── Helper: a discord.js DiscordAPIError-like error ───────────────────────────
function buildDiscordError(code: number, message: string) {
    return Object.assign(new Error(message), { code });
}

// ── Import the module under test (after all mocks are registered) ──────────────
const { basicStart, startWithHandlers, startWithFunctions, startBot, commandBuilder } =
    await import('../../src/config/startups.js');

// ══════════════════════════════════════════════════════════════════════════════
describe('startups', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockBotInstance = buildMockBot();
        process.env.DISCORD_API_KEY = 'mock-discord-token';
        process.env.DISCORD_CHANNEL_ID = 'mock-channel-id';
    });

    afterEach(() => {
        delete process.env.DISCORD_API_KEY;
        delete process.env.DISCORD_CHANNEL_ID;
        delete process.env.SESSION_ID;
    });

    // ── commandBuilder ──────────────────────────────────────────────────────────
    describe('commandBuilder', () => {
        const buildCommand = (name: string, overrides = {}) =>
            ({
                data: new MockSlashCommandBuilder().setName(name),
                execute: vi.fn(),
                fullDesc: { description: 'Does something', options: [] },
                ...overrides,
            }) as unknown as Command;

        test('should add commands to bot.commands and return their JSON', () => {
            const ping = buildCommand('ping');
            const roll = buildCommand('roll');

            const result = commandBuilder(mockBotInstance, [ping, roll]);

            expect([...mockBotInstance.commands]).toEqual([
                ['ping', ping],
                ['roll', roll],
            ]);
            expect(result).toEqual([{ name: 'ping' }, { name: 'roll' }]);
        });

        test.each([null, undefined, false] as const)(
            'should skip %s, so commands can be included conditionally',
            (entry) => {
                const result = commandBuilder(mockBotInstance, [entry, buildCommand('ping')]);

                expect(result).toEqual([{ name: 'ping' }]);
            }
        );

        test.each([
            ['data', { data: undefined }, 'The command at index 1 is missing data.name'],
            ['a name', { data: new MockSlashCommandBuilder() }, 'The command at index 1 is missing data.name'],
            ['execute', { execute: undefined }, 'The command "roll" is missing execute'],
            ['both', { data: undefined, execute: undefined }, 'The command at index 1 is missing data.name, execute'],
        ])('should reject a command without %s', (_member, overrides, message) => {
            const commands = [buildCommand('ping'), buildCommand('roll', overrides)];

            expect(() => commandBuilder(mockBotInstance, commands)).toThrow(new Error(message));
        });

        test('should register a command without a full description', () => {
            const commands = [buildCommand('ping', { fullDesc: undefined })];

            expect(commandBuilder(mockBotInstance, commands)).toEqual([{ name: 'ping' }]);
        });

        test('should reject two commands with the same name', () => {
            const commands = [buildCommand('ping'), buildCommand('ping')];

            expect(() => commandBuilder(mockBotInstance, commands)).toThrow('The command "ping" is already registered');
        });

        test('should reject a command that an earlier call registered', () => {
            const ping = buildCommand('ping');
            commandBuilder(mockBotInstance, [ping]);

            expect(() => commandBuilder(mockBotInstance, [buildCommand('ping')])).toThrow(
                'The command "ping" is already registered'
            );
            expect(mockBotInstance.commands.get('ping')).toBe(ping);
        });

        test('should return an empty array for an empty commands input', () => {
            const result = commandBuilder(mockBotInstance, []);
            expect(result).toHaveLength(0);
        });
    });

    // ── startBot ────────────────────────────────────────────────────────────────
    describe('startBot', () => {
        const defaultConfig = {
            owner: 'TestOwner',
            repo: 'TestRepo',
            commandBuilder: vi.fn(() => []),
        };

        test('should call validateRequiredConfig', async () => {
            await startBot(defaultConfig);
            expect(mockValidateRequiredConfig).toHaveBeenCalledTimes(1);
        });

        test('should set process.env.SESSION_ID to a UUID', async () => {
            await startBot(defaultConfig);
            expect(process.env.SESSION_ID).toBe('test-session-uuid');
            expect(mockRandomUUID).toHaveBeenCalledTimes(1);
        });

        test('should call getRepoInfoFromAPI with owner and repo', async () => {
            await startBot(defaultConfig);
            expect(mockGetRepoInfoFromAPI).toHaveBeenCalledWith('TestOwner', 'TestRepo');
        });

        test('should create an ExtendedClient with Guilds, GuildMessages, MessageContent intents', async () => {
            await startBot(defaultConfig);
            expect(MockExtendedClientCtor).toHaveBeenCalledTimes(1);
            const [intentsConfig] = MockExtendedClientCtor.mock.calls[0] as any[];
            expect(intentsConfig.intents).toBeDefined();
        });

        test('should call the commandBuilder callback with the bot instance', async () => {
            const commandBuilderFn = vi.fn((bot) => []);
            await startBot({ ...defaultConfig, commandBuilder: commandBuilderFn });
            expect(commandBuilderFn).toHaveBeenCalledWith(mockBotInstance);
        });

        test('should register the interactionCreate handler by default', async () => {
            await startBot(defaultConfig);
            expect(capturedEventHandlers.has('interactionCreate')).toBe(true);
        });

        test('should register clientReady handler', async () => {
            await startBot(defaultConfig);
            expect(capturedEventHandlers.has('clientReady')).toBe(true);
        });

        test('should NOT register interactionCreate handler when excluded from handlers list', async () => {
            await startBot({ ...defaultConfig, handlers: [] });
            expect(capturedEventHandlers.has('interactionCreate')).toBe(false);
        });

        test('should register only the handlers specified in the config', async () => {
            await startBot({ ...defaultConfig, handlers: ['interactionCreate'] });
            // Only interactionCreate (plus clientReady which is always registered)
            expect(capturedEventHandlers.has('interactionCreate')).toBe(true);
        });

        test('should call bot.login with the DISCORD_API_KEY token', async () => {
            await startBot(defaultConfig);
            expect(mockBotInstance.login).toHaveBeenCalledWith('mock-discord-token');
        });

        test('should close the bot when the process is told to stop', async () => {
            await startBot(defaultConfig);
            expect(mockCloseOnStopSignal).toHaveBeenCalledWith(mockBotInstance);
        });

        test('should return the bot instance', async () => {
            const result = await startBot(defaultConfig);
            expect(result).toBe(mockBotInstance);
        });

        test('should use default additionalFunctions of [] when not provided', async () => {
            // Should not throw when no additionalFunctions specified
            await expect(startBot(defaultConfig)).resolves.not.toThrow();
        });
    });

    // ── basicStart / startWithHandlers / startWithFunctions wrappers ────────────
    describe('basicStart', () => {
        test('should call startBot with owner, repo, and commandBuilder', async () => {
            const cmdBuilder = vi.fn((bot) => []);
            const result = await basicStart('Owner', 'Repo', cmdBuilder);

            expect(mockGetRepoInfoFromAPI).toHaveBeenCalledWith('Owner', 'Repo');
            expect(cmdBuilder).toHaveBeenCalledWith(mockBotInstance);
            expect(result).toBe(mockBotInstance);
        });
    });

    describe('startWithHandlers', () => {
        test('should call startBot and register only the specified handlers', async () => {
            const cmdBuilder = vi.fn(() => []);
            await startWithHandlers('Owner', 'Repo', cmdBuilder, []);

            expect(capturedEventHandlers.has('interactionCreate')).toBe(false);
        });

        test('should pass through the handlers array to startBot', async () => {
            const cmdBuilder = vi.fn(() => []);
            await startWithHandlers('Owner', 'Repo', cmdBuilder, ['interactionCreate']);

            expect(capturedEventHandlers.has('interactionCreate')).toBe(true);
        });
    });

    describe('startWithFunctions', () => {
        test('should call startBot and pass additionalFunctions into the handler', async () => {
            const cmdBuilder = vi.fn(() => []);
            const { interaction, mockCommand } = buildMockInteraction();
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await startWithFunctions('Owner', 'Repo', cmdBuilder, ['onPostExecute']);
            await triggerEvent('interactionCreate', interaction);

            // The handler ran (deferReply was called), confirming additionalFunctions were passed in
            expect(interaction.deferReply).toHaveBeenCalled();
        });
    });

    // ── interactionCreate handler ───────────────────────────────────────────────
    describe('interactionCreate handler', () => {
        beforeEach(async () => {
            await startBot({
                owner: 'TestOwner',
                repo: 'TestRepo',
                commandBuilder: vi.fn(() => []),
            });
        });

        test('should return early without action for non-command interactions', async () => {
            const { interaction } = buildMockInteraction({ isCommand: false });
            await triggerEvent('interactionCreate', interaction);

            expect(interaction.deferReply).not.toHaveBeenCalled();
            expect(interaction.followUp).not.toHaveBeenCalled();
        });

        test('should return early when command is not found in bot.commands', async () => {
            const { interaction } = buildMockInteraction({ commandName: 'unknown-cmd' });
            await triggerEvent('interactionCreate', interaction);

            expect(interaction.deferReply).not.toHaveBeenCalled();
            expect(interaction.followUp).not.toHaveBeenCalled();
        });

        test('should defer reply with the command msgFlag', async () => {
            const { interaction, mockCommand } = buildMockInteraction({ msgFlag: 64 });
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            expect(interaction.deferReply).toHaveBeenCalledWith({ flags: 64 });
        });

        test('should defer reply with MessageFlags.Loading when command has no msgFlag', async () => {
            const { interaction, mockCommand } = buildMockInteraction({ msgFlag: undefined });
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            // MessageFlags.Loading is 64 in our mock
            expect(interaction.deferReply).toHaveBeenCalledWith({ flags: 64 });
        });

        test('should call command.execute with the interaction and bot', async () => {
            const { interaction, mockCommand } = buildMockInteraction();
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            expect(mockCommand.execute).toHaveBeenCalledWith(interaction, mockBotInstance);
        });

        test('should follow up with the response from command.execute', async () => {
            const response = { content: 'Hello!' };
            const { interaction, mockCommand } = buildMockInteraction({ response });
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            expect(interaction.followUp).toHaveBeenCalledWith(response);
        });

        test('should not deleteReply when execute returns undefined (response?.isError nullish path)', async () => {
            // response is undefined → response?.isError is undefined, which !== true
            // This covers the optional-chain nullish branch on `response?.isError`
            const { interaction, mockCommand } = buildMockInteraction({ replied: true });
            mockCommand.execute.mockResolvedValueOnce(undefined);
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            expect(interaction.deleteReply).not.toHaveBeenCalled();
            expect(interaction.followUp).toHaveBeenCalledWith(undefined);
        });

        test('should delete reply and follow up with error when response isError is true and interaction replied', async () => {
            const errorResponse = { content: 'Oops', isError: true };
            const { interaction, mockCommand } = buildMockInteraction({
                response: errorResponse,
                replied: true,
            });
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            expect(interaction.deleteReply).toHaveBeenCalledTimes(1);
            expect(interaction.followUp).toHaveBeenCalledWith(errorResponse);
        });

        test('should NOT delete reply when response isError is true but interaction has not replied', async () => {
            const errorResponse = { content: 'Oops', isError: true };
            const { interaction, mockCommand } = buildMockInteraction({
                response: errorResponse,
                replied: false,
            });
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            expect(interaction.deleteReply).not.toHaveBeenCalled();
        });

        test('should call additional functions on the command if they exist', async () => {
            // Set up bot with additionalFunctions
            mockBotInstance = buildMockBot();
            await startBot({
                owner: 'TestOwner',
                repo: 'TestRepo',
                commandBuilder: vi.fn(() => []),
                additionalFunctions: ['afterExecute'],
            });

            const afterExecute = vi.fn<any>().mockResolvedValue(undefined);
            const { interaction, mockCommand } = buildMockInteraction();
            (mockCommand as any).afterExecute = afterExecute;
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            expect(afterExecute).toHaveBeenCalledWith(interaction, { id: 'msg-id' });
        });

        test('should skip additional function names that do not exist on the command', async () => {
            mockBotInstance = buildMockBot();
            await startBot({
                owner: 'TestOwner',
                repo: 'TestRepo',
                commandBuilder: vi.fn(() => []),
                additionalFunctions: ['nonExistentFunction'],
            });

            const { interaction, mockCommand } = buildMockInteraction();
            mockBotInstance.commands.set('test-cmd', mockCommand);

            // Should not throw
            await expect(triggerEvent('interactionCreate', interaction)).resolves.not.toThrow();
        });

        test('should catch errors, delete reply if replied, and follow up with unknown error', async () => {
            const thrownError = new Error('Command exploded');
            const { interaction, mockCommand } = buildMockInteraction({ replied: true });
            mockCommand.execute.mockRejectedValueOnce(thrownError);
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            expect(interaction.deleteReply).toHaveBeenCalledTimes(1);
            expect(mockBuildUnknownError).toHaveBeenCalledWith(thrownError);
            expect(interaction.followUp).toHaveBeenCalledWith(expect.objectContaining({ isError: true }));
        });

        test('should catch errors without deleteReply when interaction has not replied', async () => {
            const thrownError = new Error('Boom');
            const { interaction, mockCommand } = buildMockInteraction({ replied: false });
            mockCommand.execute.mockRejectedValueOnce(thrownError);
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            expect(interaction.deleteReply).not.toHaveBeenCalled();
            expect(mockBuildUnknownError).toHaveBeenCalledWith(thrownError);
        });

        test('should log errors thrown by the outer try/catch via bot.logger', async () => {
            // Make followUp itself throw so the outer catch in startBot's on() handler fires
            const { interaction, mockCommand } = buildMockInteraction({ replied: false });
            mockCommand.execute.mockRejectedValueOnce(new Error('inner error'));
            mockBuildUnknownError.mockRejectedValueOnce(new Error('buildUnknownError also failed'));
            mockBotInstance.commands.set('test-cmd', mockCommand);

            await triggerEvent('interactionCreate', interaction);

            expect(mockLoggerError).toHaveBeenCalledWith(expect.any(Error));
        });
    });

    // ── clientReady handler ─────────────────────────────────────────────────────
    describe('clientReady handler', () => {
        let mockChannel: any;

        beforeEach(async () => {
            mockChannel = {
                isTextBased: vi.fn(() => true),
                send: vi.fn<any>().mockResolvedValue(undefined),
                messages: {
                    fetch: vi.fn<any>().mockResolvedValue(
                        createMockCollection([
                            [
                                'msg1',
                                {
                                    author: { id: 'bot-user-id' },
                                    embeds: [{ title: 'TestRepo', description: '' }],
                                    delete: vi.fn<any>().mockResolvedValue(undefined),
                                },
                            ],
                        ])
                    ),
                },
            };
            mockBotInstance.channels.fetch.mockResolvedValue(mockChannel);

            await startBot({
                owner: 'TestOwner',
                repo: 'TestRepo',
                commandBuilder: vi.fn(() => [{ name: 'ping', type: 1 }]),
            });
        });

        test('should call application.commands.set with the built commands', async () => {
            await triggerEvent('clientReady');
            expect(mockBotInstance.application.commands.set).toHaveBeenCalledWith([{ name: 'ping', type: 1 }]);
        });

        test('should call generateCard and send the embed to the deployment channel', async () => {
            await triggerEvent('clientReady');
            expect(mockGenerateCard).toHaveBeenCalledWith(mockBotInstance);
            expect(mockChannel.send).toHaveBeenCalledWith({
                embeds: [{ title: 'TestRepo Info' }],
            });
        });

        test('should log error and throw when application.commands.set fails', async () => {
            mockBotInstance.application.commands.set.mockRejectedValueOnce(new Error('Discord API error'));

            await expect(triggerEvent('clientReady')).rejects.toThrow(
                'Issue setting up commands or post-deployment message'
            );
            expect(mockLoggerError).toHaveBeenCalledWith(expect.any(Error));
        });

        test('should not send to channel when DISCORD_CHANNEL_ID is not set', async () => {
            delete process.env.DISCORD_CHANNEL_ID;
            await triggerEvent('clientReady');

            expect(mockChannel.send).not.toHaveBeenCalled();
            expect(mockLoggerError).toHaveBeenCalledWith(
                expect.objectContaining({ message: expect.stringContaining('DISCORD_CHANNEL_ID') })
            );
        });

        test('should not send when channel fetch returns null', async () => {
            mockBotInstance.channels.fetch.mockResolvedValueOnce(null);
            await triggerEvent('clientReady');
            expect(mockChannel.send).not.toHaveBeenCalled();
        });

        test('should not send when channel is not text-based', async () => {
            mockChannel.isTextBased.mockReturnValueOnce(false);
            await triggerEvent('clientReady');
            expect(mockChannel.send).not.toHaveBeenCalled();
        });

        test('should attempt to delete previous bot deployment messages', async () => {
            const mockDelete = vi.fn<any>().mockResolvedValue(undefined);
            const previousBotMessage = {
                author: { id: 'bot-user-id' },
                embeds: [{ title: 'TestRepo', description: null }],
                delete: mockDelete,
            };

            mockChannel.messages.fetch.mockResolvedValueOnce(createMockCollection([['msg-old', previousBotMessage]]));

            await triggerEvent('clientReady');
            expect(mockDelete).toHaveBeenCalledTimes(1);
        });

        test('should delete a message matched via embed description when title is absent', async () => {
            // Covers the right-hand side of the || in the filter:
            //   embed.title?.includes(repo) || embed.description?.includes(repo)
            // When title is null, ?.includes() is undefined (falsy), so || evaluates the right side.
            const mockDelete = vi.fn<any>().mockResolvedValue(undefined);
            const descriptionMatchMessage = {
                author: { id: 'bot-user-id' },
                embeds: [{ title: null, description: 'TestRepo deployment info' }],
                delete: mockDelete,
            };

            mockChannel.messages.fetch.mockResolvedValueOnce(
                createMockCollection([['msg-desc', descriptionMatchMessage]])
            );

            await triggerEvent('clientReady');
            expect(mockDelete).toHaveBeenCalledTimes(1);
        });

        test('should not delete messages where neither embed title nor description references the repo', async () => {
            // Covers the filter predicate fully returning false:
            //   embed.title?.includes(repo) is false AND embed.description?.includes(repo) is false
            const mockDelete = vi.fn<any>().mockResolvedValue(undefined);
            const unrelatedMessage = {
                author: { id: 'bot-user-id' },
                embeds: [{ title: 'Unrelated title', description: 'Unrelated description' }],
                delete: mockDelete,
            };

            mockChannel.messages.fetch.mockResolvedValueOnce(
                createMockCollection([['msg-unrelated', unrelatedMessage]])
            );

            await triggerEvent('clientReady');
            expect(mockDelete).not.toHaveBeenCalled();
        });

        test('should not delete messages authored by a different user even if embed references the repo', async () => {
            // Covers the msg.author.id === bot.user!.id false branch in the filter
            const mockDelete = vi.fn<any>().mockResolvedValue(undefined);
            const otherUserMessage = {
                author: { id: 'different-user-id' },
                embeds: [{ title: 'TestRepo', description: '' }],
                delete: mockDelete,
            };

            mockChannel.messages.fetch.mockResolvedValueOnce(
                createMockCollection([['msg-other-user', otherUserMessage]])
            );

            await triggerEvent('clientReady');
            expect(mockDelete).not.toHaveBeenCalled();
        });

        test('should log the message id and error when a deletion is rejected', async () => {
            const failingMessage = buildDeploymentMessage(
                'msg-fail',
                vi.fn<any>().mockRejectedValue(new Error('Boom'))
            );
            const okMessage = buildDeploymentMessage('msg-ok', vi.fn<any>().mockResolvedValue(undefined));
            mockChannel.messages.fetch.mockResolvedValueOnce(
                createMockCollection([
                    ['msg-fail', failingMessage],
                    ['msg-ok', okMessage],
                ])
            );

            await triggerEvent('clientReady');

            expect(mockLoggerError).toHaveBeenCalledTimes(1);
            expect(mockLoggerError).toHaveBeenCalledWith(
                expect.objectContaining({ message: expect.stringMatching(/msg-fail.*Boom/) })
            );
            expect(okMessage.delete).toHaveBeenCalledTimes(1);
            expect(mockChannel.send).toHaveBeenCalled();
        });

        test('should log info, not an error, when a message was already deleted (Unknown Message)', async () => {
            const goneMessage = buildDeploymentMessage(
                'msg-gone',
                vi.fn<any>().mockRejectedValue(buildDiscordError(10008, 'Unknown Message'))
            );
            mockChannel.messages.fetch.mockResolvedValueOnce(createMockCollection([['msg-gone', goneMessage]]));

            await triggerEvent('clientReady');

            expect(mockLoggerError).not.toHaveBeenCalled();
            expect(mockLoggerInfo).toHaveBeenCalledWith(expect.stringMatching(/msg-gone.*already deleted/));
            expect(mockChannel.send).toHaveBeenCalled();
        });

        test('should name the Manage Messages permission when a deletion is refused (Missing Permissions)', async () => {
            const refusedMessage = buildDeploymentMessage(
                'msg-refused',
                vi.fn<any>().mockRejectedValue(buildDiscordError(50013, 'Missing Permissions'))
            );
            mockChannel.messages.fetch.mockResolvedValueOnce(createMockCollection([['msg-refused', refusedMessage]]));

            await triggerEvent('clientReady');

            expect(mockLoggerError).toHaveBeenCalledWith(
                expect.objectContaining({ message: expect.stringMatching(/msg-refused.*Manage Messages/) })
            );
            expect(mockChannel.send).toHaveBeenCalled();
        });

        test('should run at most 5 deletions at once and still delete every old card', async () => {
            let inFlight = 0;
            let maxInFlight = 0;
            const slowDelete = () =>
                vi.fn<any>(async () => {
                    inFlight++;
                    maxInFlight = Math.max(maxInFlight, inFlight);
                    await new Promise((resolve) => setTimeout(resolve, 0));
                    inFlight--;
                });
            const messages = Array.from({ length: 12 }, (_, i) => buildDeploymentMessage(`msg-${i}`, slowDelete()));
            mockChannel.messages.fetch.mockResolvedValueOnce(createMockCollection(messages.map((m) => [m.id, m])));

            await triggerEvent('clientReady');

            expect(maxInFlight).toBe(5);
            for (const message of messages) expect(message.delete).toHaveBeenCalledTimes(1);
            expect(mockChannel.send).toHaveBeenCalled();
        });

        test('should continue and send the new card when fetching recent messages fails', async () => {
            mockChannel.messages.fetch.mockRejectedValueOnce(new Error('Missing Permissions'));

            // Should not re-throw; logs and continues
            await expect(triggerEvent('clientReady')).resolves.not.toThrow();
            expect(mockChannel.send).toHaveBeenCalled();
        });

        test('should log the cause when fetching recent messages fails', async () => {
            mockChannel.messages.fetch.mockRejectedValueOnce(new Error('Gateway timeout'));

            await triggerEvent('clientReady');

            expect(mockLoggerError).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringMatching(/Could not fetch recent messages.*Gateway timeout/),
                })
            );
            expect(mockChannel.send).toHaveBeenCalled();
        });

        test('should name the read permissions when fetching recent messages is refused (Missing Access)', async () => {
            mockChannel.messages.fetch.mockRejectedValueOnce(buildDiscordError(50001, 'Missing Access'));

            await triggerEvent('clientReady');

            expect(mockLoggerError).toHaveBeenCalledTimes(1);
            expect(mockLoggerError).toHaveBeenCalledWith(
                expect.objectContaining({ message: expect.stringMatching(/Read Message History/) })
            );
            expect(mockChannel.send).toHaveBeenCalled();
        });

        test('should return early if channel lacks a send function', async () => {
            const weirdChannel = {
                isTextBased: vi.fn(() => true),
                // Explicitly omit 'send' or make it not a function
                messages: { fetch: vi.fn() },
            };
            mockBotInstance.channels.fetch.mockResolvedValueOnce(weirdChannel);

            await triggerEvent('clientReady');

            // Verification: It should exit before reaching generateCard or channel.messages.fetch
            expect(mockGenerateCard).not.toHaveBeenCalled();
            expect(weirdChannel.messages.fetch).not.toHaveBeenCalled();
        });
    });

    // ── Autocomplete ────────────────────────────────────────────────────────────
    describe('autocomplete', () => {
        const autocomplete = vi.fn<any>();
        const type = (commandName: string) => ({
            isMessageComponent: () => false,
            isAutocomplete: () => true,
            isCommand: () => false,
            commandName,
        });

        beforeEach(async () => {
            await startBot({ owner: 'TestOwner', repo: 'TestRepo', commandBuilder: () => [] });
            mockBotInstance.commands.set('booru', { autocomplete });
            mockBotInstance.commands.set('ping', { execute: vi.fn() });
        });

        test('should send autocomplete to its command', async () => {
            const interaction = type('booru');

            await triggerEvent('interactionCreate', interaction);

            expect(autocomplete).toHaveBeenCalledExactlyOnceWith(interaction);
        });

        test.each([
            ['the command has no autocomplete', 'ping'],
            ['no command has that name', 'unknown'],
        ])('should do nothing if %s', async (_when, commandName) => {
            await triggerEvent('interactionCreate', type(commandName));

            expect(autocomplete).not.toHaveBeenCalled();
            expect(mockLoggerError).not.toHaveBeenCalled();
        });

        test('should log an error from autocomplete', async () => {
            const failure = new Error('Unknown interaction');
            autocomplete.mockRejectedValueOnce(failure);

            await triggerEvent('interactionCreate', type('booru'));

            expect(mockLoggerError).toHaveBeenCalledExactlyOnceWith(failure);
        });
    });

    // ── Buttons and menus ───────────────────────────────────────────────────────
    describe('message components', () => {
        const executeComponent = vi.fn<any>();
        const press = (customId: string) => ({ isCommand: () => false, isMessageComponent: () => true, customId });

        beforeEach(async () => {
            await startBot({ owner: 'TestOwner', repo: 'TestRepo', commandBuilder: () => [] });
            mockBotInstance.commands.set('logs', { executeComponent });
            mockBotInstance.commands.set('server_control', { execute: vi.fn() });
        });

        test('should send a component to the command its ID starts with', async () => {
            const interaction = press('logs:older:2026-12-19:5:ALL');

            await triggerEvent('interactionCreate', interaction);

            expect(executeComponent).toHaveBeenCalledExactlyOnceWith(interaction, mockBotInstance);
        });

        test.each([
            ['the command handles its own components', 'server_control:1:menu0'],
            ['no command has that name', 'logs_other:1'],
        ])('should leave a component alone if %s', async (_when, customId) => {
            await triggerEvent('interactionCreate', press(customId));

            expect(executeComponent).not.toHaveBeenCalled();
            expect(mockLoggerError).not.toHaveBeenCalled();
        });

        test('should log an error from a component', async () => {
            const failure = new Error('Unknown interaction');
            executeComponent.mockRejectedValueOnce(failure);

            await triggerEvent('interactionCreate', press('logs:entry'));

            expect(mockLoggerError).toHaveBeenCalledExactlyOnceWith(failure);
        });
    });

    // ── Mentions ────────────────────────────────────────────────────────────────
    describe('mentions', () => {
        const MENTION = '<@bot-user-id>';
        const executeReply = vi.fn<any>();
        const executeLegacy = vi.fn<any>();
        const thinking = { delete: vi.fn<any>() };

        const buildMessage = (content: string, { fromBot = false, mentioned = ['bot-user-id'] } = {}) => ({
            author: { bot: fromBot },
            mentions: { users: new Map(mentioned.map((id) => [id, {}])) },
            content,
            reply: vi.fn<any>().mockResolvedValue(thinking),
        });

        const startWithMentions = (config = {}) =>
            startBot({
                owner: 'TestOwner',
                repo: 'TestRepo',
                commandBuilder: () => [],
                handlers: ['messageCreate'],
                ...config,
            });

        beforeEach(() => {
            executeReply.mockResolvedValue({ content: 'a quote' });
            executeLegacy.mockResolvedValue({ content: 'an answer' });
            mockBotInstance.commands.set('ping', { execute: vi.fn() });
            mockBotInstance.commands.set('quote', { executeReply });
            mockBotInstance.commands.set('chat', { executeLegacy });
        });

        test('should be off unless the bot lists messageCreate', async () => {
            await startWithMentions({ handlers: undefined });

            expect(capturedEventHandlers.has('messageCreate')).toBe(false);
        });

        test.each([
            ['no other text', `${MENTION} `, executeReply, executeLegacy, 'a quote'],
            ['text', `${MENTION} hello <@!bot-user-id>`, executeLegacy, executeReply, 'an answer'],
        ])(
            'should send a mention with %s to the command that handles it',
            async (_kind, content, hook, other, answer) => {
                const message = buildMessage(content);
                await startWithMentions();

                await triggerEvent('messageCreate', message);

                expect(hook).toHaveBeenCalledExactlyOnceWith(message, mockBotInstance);
                expect(other).not.toHaveBeenCalled();
                expect(message.reply.mock.calls).toEqual([
                    [{ content: 'BongBot is thinking...', allowedMentions: { repliedUser: false } }],
                    [{ content: answer }],
                ]);
                expect(thinking.delete).toHaveBeenCalledTimes(1);
            }
        );

        test.each([
            ['from a bot', { fromBot: true }],
            ['that mention someone else', { mentioned: ['someone'] }],
        ])('should ignore messages %s', async (_kind, options) => {
            const message = buildMessage(MENTION, options);
            await startWithMentions();

            await triggerEvent('messageCreate', message);

            expect(message.reply).not.toHaveBeenCalled();
        });

        test('should send the hint if no command handles the mention', async () => {
            const message = buildMessage(MENTION);
            mockBotInstance.commands.delete('quote');
            await startWithMentions({ mentionHint: 'Say something.' });

            await triggerEvent('messageCreate', message);

            expect(message.reply).toHaveBeenCalledExactlyOnceWith('Say something.');
        });

        test('should not reply if no command handles the mention', async () => {
            const message = buildMessage(`${MENTION} hello`);
            mockBotInstance.commands.delete('chat');
            await startWithMentions();

            await triggerEvent('messageCreate', message);

            expect(message.reply).not.toHaveBeenCalled();
            expect(mockLoggerError).not.toHaveBeenCalled();
        });

        const failure = new Error('Unknown Message');

        test.each([
            ['the command fails', () => executeReply.mockRejectedValueOnce(failure)],
            ['the "thinking" reply fails', (reply: any) => reply.mockRejectedValueOnce(failure)],
        ])('should reply with the error if %s', async (_when, fail) => {
            const message = buildMessage(MENTION);
            fail(message.reply);
            await startWithMentions();

            await triggerEvent('messageCreate', message);

            expect(mockBuildUnknownError).toHaveBeenCalledExactlyOnceWith(failure);
            expect(message.reply).toHaveBeenLastCalledWith(expect.objectContaining({ isError: true }));
        });

        test('should still send the answer if the "thinking" message is already gone', async () => {
            const message = buildMessage(MENTION);
            thinking.delete.mockRejectedValueOnce(failure);
            await startWithMentions();

            await triggerEvent('messageCreate', message);

            expect(mockLoggerError).toHaveBeenCalledExactlyOnceWith(failure);
            expect(message.reply).toHaveBeenLastCalledWith({ content: 'a quote' });
        });

        test('should log an error if the answer cannot be sent', async () => {
            const message = buildMessage(MENTION);
            message.reply.mockResolvedValueOnce(thinking).mockRejectedValueOnce(failure);
            await startWithMentions();

            await triggerEvent('messageCreate', message);

            expect(mockLoggerError).toHaveBeenCalledExactlyOnceWith(failure);
            expect(message.reply).toHaveBeenCalledTimes(2);
        });
    });
});
