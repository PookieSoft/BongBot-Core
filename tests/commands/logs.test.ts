import { Collection, ComponentType, MessageFlags, TeamMemberMembershipState } from 'discord.js';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { LOGS_COMMAND } from '../../src/commands/logs.js';
import type { LogEntry, LogPage } from '../../src/loggers/types.js';

const OWNER_ID = 'owner-1';
const NOT_OWNER = "Only the bot's owner can read its logs.";

describe('/logs', () => {
    const read = vi.fn<(query: unknown) => LogPage>();
    const readEntry = vi.fn<(position: unknown) => LogEntry | undefined>();
    const fetchApplication = vi.fn<() => Promise<any>>();
    let bot: any;

    beforeEach(() => {
        vi.resetAllMocks();
        fetchApplication.mockResolvedValue({ owner: { id: OWNER_ID } });
        read.mockReturnValue(buildPage([buildEntry()]));
        bot = { application: { fetch: fetchApplication }, logger: { read, readEntry, error: vi.fn() } };
    });

    describe('command', () => {
        it('is hidden from ordinary members, and always replies privately', () => {
            expect(LOGS_COMMAND.data.toJSON()).toMatchObject({ name: 'logs', default_member_permissions: '0' });
            expect(LOGS_COMMAND.msgFlag).toBe(MessageFlags.Ephemeral);
        });

        it('offers each log level, and describes it for the help command', () => {
            expect(LOGS_COMMAND.data.toJSON().options).toMatchObject([
                {
                    name: 'level',
                    required: false,
                    choices: [{ value: 'ERROR' }, { value: 'INFO' }, { value: 'DEBUG' }],
                },
            ]);
            expect(LOGS_COMMAND.fullDesc).toEqual({
                description: expect.any(String),
                options: [{ name: 'level', description: expect.any(String) }],
            });
        });
    });

    describe('access', () => {
        const team = {
            owner: {
                members: new Collection([
                    ['member-1', { membershipState: TeamMemberMembershipState.Accepted }],
                    ['invited-1', { membershipState: TeamMemberMembershipState.Invited }],
                ]),
            },
        };

        it.each([
            ["the application's owner", { owner: { id: OWNER_ID } }, OWNER_ID],
            ['a member of the team that owns it', team, 'member-1'],
        ])('allows %s', async (_who, application, userId) => {
            fetchApplication.mockResolvedValue(application);

            const reply = await execute({ userId });

            expect(reply.embeds).toHaveLength(1);
        });

        it.each([
            ['anyone else', { owner: { id: OWNER_ID } }, 'someone'],
            ['anyone outside the team', team, 'someone'],
            ['someone who has not accepted their team invitation', team, 'invited-1'],
            ['everyone if the owner is unknown', { owner: null }, OWNER_ID],
        ])('refuses %s', async (_who, application, userId) => {
            fetchApplication.mockResolvedValue(application);

            expect(await execute({ userId })).toEqual({ content: NOT_OWNER });
            expect(read).not.toHaveBeenCalled();
        });

        it('refuses everyone, and logs why, if the owner cannot be fetched', async () => {
            const failure = new Error('Discord is down');
            fetchApplication.mockRejectedValue(failure);

            expect(await execute({ userId: OWNER_ID })).toEqual({ content: NOT_OWNER });
            expect(read).not.toHaveBeenCalled();
            expect(bot.logger.error).toHaveBeenCalledWith(failure);
        });

        it.each([
            ['a button', 'logs:older:2026-12-19:5:ALL', undefined],
            ['the menu', 'logs:entry', ['2026-12-19:5']],
        ])('checks again on %s', async (_what, customId, values) => {
            const interaction = await press(customId, { userId: 'someone', values });

            expect(interaction.followUp).toHaveBeenCalledExactlyOnceWith({
                content: NOT_OWNER,
                flags: MessageFlags.Ephemeral,
            });
            expect(interaction.editReply).not.toHaveBeenCalled();
            expect(read).not.toHaveBeenCalled();
            expect(readEntry).not.toHaveBeenCalled();
        });

        it('says so if the logger cannot read back its entries', async () => {
            bot.logger = { error: vi.fn() };

            expect(await execute()).toEqual({ content: "This bot's logger cannot read back its logs." });
        });
    });

    describe('page', () => {
        it('shows the newest entries of every level by default', async () => {
            const reply = await execute();

            expect(read).toHaveBeenCalledExactlyOnceWith({ limit: 10, level: undefined });
            const [embed] = toJson(reply).embeds;
            expect(embed.title).toBe('Logs');
            expect(embed.description).toBe('**1.** ERROR <t:1797715815:d> <t:1797715815:T>\n`something broke`');
        });

        it('shows only the chosen level', async () => {
            const reply = await execute({ level: 'ERROR' });

            expect(read).toHaveBeenCalledExactlyOnceWith({ limit: 10, level: 'ERROR' });
            expect(toJson(reply).embeds[0].title).toBe('Logs: ERROR');
        });

        it('holds the position and level in its buttons, and turns off those with nowhere to go', async () => {
            const entries = [buildEntry({ id: 9 }), buildEntry({ id: 4, date: '2026-12-18' })];
            read.mockReturnValue({ entries, hasOlder: true, hasNewer: false });

            const all = toJson(await execute()).components[0].components;
            const errors = toJson(await execute({ level: 'ERROR' })).components[0].components;

            expect(all).toMatchObject([
                { label: 'Newer', custom_id: 'logs:newer:2026-12-19:9:ALL', disabled: true },
                { label: 'Older', custom_id: 'logs:older:2026-12-18:4:ALL', disabled: false },
            ]);
            expect(errors[1].custom_id).toBe('logs:older:2026-12-18:4:ERROR');
        });

        it('lists its entries in a menu', async () => {
            const menu = toJson(await execute()).components[1].components[0];

            expect(menu).toMatchObject({
                type: ComponentType.StringSelect,
                custom_id: 'logs:entry',
                options: [{ label: '1. ERROR something broke', value: '2026-12-19:5' }],
            });
        });

        it('stays within Discord limits, however long the messages are', async () => {
            const entries = Array.from({ length: 10 }, (_, id) => buildEntry({ id, message: '😀`\n'.repeat(2_000) }));
            read.mockReturnValue(buildPage(entries));

            const { embeds, components } = toJson(await execute());

            expect(embeds[0].description.length).toBeLessThanOrEqual(4096);
            expect(embeds[0].description.isWellFormed()).toBe(true);
            for (const { label } of components[1].components[0].options) {
                expect(label.length).toBeLessThanOrEqual(100);
                expect(label.isWellFormed()).toBe(true);
            }
        });

        it('keeps each message on one line, and stops it ending its own formatting', async () => {
            read.mockReturnValue(buildPage([buildEntry({ message: 'first `code`\n  second' })]));

            expect(toJson(await execute()).embeds[0].description).toContain("\n`first 'code' second`");
        });

        it('shows a placeholder for an empty message', async () => {
            read.mockReturnValue(buildPage([buildEntry({ message: ' ' })]));

            expect(toJson(await execute()).embeds[0].description).toContain('`(no message)`');
        });

        it('says so when there are no entries', async () => {
            read.mockReturnValue(buildPage([]));

            const reply = toJson(await execute());

            expect(reply.embeds[0].description).toBe('No log entries found.');
            expect(reply.components).toEqual([]);
        });
    });

    describe('buttons', () => {
        it.each([
            ['older', 'ALL', undefined],
            ['newer', 'ERROR', 'ERROR'],
        ])('moves to the %s page, keeping the level %s', async (direction, levelId, level) => {
            const interaction = await press(`logs:${direction}:2026-12-19:5:${levelId}`);

            expect(read).toHaveBeenCalledExactlyOnceWith({
                limit: 10,
                level,
                direction,
                from: { date: '2026-12-19', id: 5 },
            });
            expect(interaction.editReply).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ embeds: [expect.anything()], components: expect.any(Array) })
            );
        });

        it('answers Discord before doing anything slow', async () => {
            const interaction = await press('logs:older:2026-12-19:5:ALL');

            expect(interaction.deferUpdate).toHaveBeenCalledBefore(fetchApplication);
        });

        it.each([
            'logs:older:2026-12-19:5:TRACE',
            'logs:sideways:2026-12-19:5:ALL',
            'logs:older:../../data/bot:5:ALL',
            'logs:older:2026-12-19:-1:ALL',
            'logs:older:2026-12-19:99999999999999999999:ALL',
            'logs:older',
            'logs:',
        ])('refuses the malformed ID "%s"', async (customId) => {
            const interaction = await press(customId);

            expect(interaction.followUp).toHaveBeenCalledExactlyOnceWith({
                content: 'That button no longer works. Run `/logs` again.',
                flags: MessageFlags.Ephemeral,
            });
            expect(read).not.toHaveBeenCalled();
        });
    });

    describe('menu', () => {
        const choose = (value = '2026-12-19:5') => press('logs:entry', { values: [value] });

        it('shows the full entry in a private message, leaving the page as it is', async () => {
            const stack = 'Error: something broke\n    at bot.ts:1';
            readEntry.mockReturnValue(buildEntry({ stack }));

            const interaction = await choose();

            expect(readEntry).toHaveBeenCalledExactlyOnceWith({ date: '2026-12-19', id: 5 });
            const reply = interaction.followUp.mock.calls[0][0];
            expect(reply.flags).toBe(MessageFlags.Ephemeral);
            expect(toJson(reply).embeds[0]).toMatchObject({
                title: 'ERROR',
                description: `\`\`\`\n${stack}\n\`\`\``,
                fields: [
                    { name: 'Time', value: '<t:1797715815:d> <t:1797715815:T>' },
                    { name: 'Session', value: 'session-1' },
                    { name: 'Interaction', value: 'interaction-1' },
                ],
            });
            expect(interaction.editReply).not.toHaveBeenCalled();
        });

        it.each([
            ['there is no stack trace', null, 'something broke'],
            ['the stack trace leaves it out', '    at bot.ts:1', 'something broke\n    at bot.ts:1'],
        ])('shows the message if %s', async (_when, stack, text) => {
            readEntry.mockReturnValue(buildEntry({ stack }));

            const interaction = await choose();

            const [embed] = toJson(interaction.followUp.mock.calls[0][0]).embeds;
            expect(embed.description).toBe(`\`\`\`\n${text}\n\`\`\``);
        });

        it('leaves out the interaction if the entry has none', async () => {
            readEntry.mockReturnValue(buildEntry({ correlationId: null }));

            const interaction = await choose();

            const [embed] = toJson(interaction.followUp.mock.calls[0][0]).embeds;
            expect(embed.fields.map(({ name }: { name: string }) => name)).toEqual(['Time', 'Session']);
        });

        it('stops an entry ending its own code block', async () => {
            readEntry.mockReturnValue(buildEntry({ message: 'a ``` b' }));

            const interaction = await choose();

            const { description } = toJson(interaction.followUp.mock.calls[0][0]).embeds[0];
            expect(description.split('```')).toHaveLength(3);
        });

        it('attaches an entry that is too long for an embed, in full', async () => {
            const message = 'x'.repeat(5_000);
            readEntry.mockReturnValue(buildEntry({ message }));

            const interaction = await choose();

            const { embeds, files } = interaction.followUp.mock.calls[0][0];
            expect(embeds[0].toJSON().description).toBeUndefined();
            expect(files).toHaveLength(1);
            expect(files[0].name).toBe('2026-12-19-5.txt');
            expect(files[0].attachment.toString()).toBe(message);
        });

        it('says so if the entry has been deleted', async () => {
            readEntry.mockReturnValue(undefined);

            const interaction = await choose();

            expect(interaction.followUp).toHaveBeenCalledExactlyOnceWith({
                content: 'That log entry no longer exists.',
                flags: MessageFlags.Ephemeral,
            });
        });

        it.each(['../bot:5', '2026-12-19', ''])('refuses the malformed value "%s"', async (value) => {
            const interaction = await choose(value);

            expect(interaction.followUp).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ content: expect.stringContaining('no longer works') })
            );
            expect(readEntry).not.toHaveBeenCalled();
        });
    });

    function execute({ userId = OWNER_ID, level = null }: { userId?: string; level?: string | null } = {}) {
        const interaction = { user: { id: userId }, options: { getString: () => level } };
        return LOGS_COMMAND.execute(interaction as any, bot) as Promise<any>;
    }

    async function press(customId: string, { userId = OWNER_ID, values }: { userId?: string; values?: string[] } = {}) {
        const interaction = {
            customId,
            values,
            user: { id: userId },
            isStringSelectMenu: () => values !== undefined,
            deferUpdate: vi.fn(),
            editReply: vi.fn(),
            followUp: vi.fn(),
        };
        await LOGS_COMMAND.executeComponent(interaction as any, bot);
        return interaction;
    }
});

/** what Discord would be sent, which also runs the builders' own checks */
function toJson({ embeds, components = [] }: any) {
    return {
        embeds: embeds.map((embed: any) => embed.toJSON()),
        components: components.map((row: any) => row.toJSON()),
    };
}

function buildPage(entries: LogEntry[]): LogPage {
    return { entries, hasOlder: false, hasNewer: false };
}

function buildEntry({
    id = 5,
    date = '2026-12-19',
    ...entry
}: Partial<LogEntry> & { id?: number; date?: string } = {}) {
    return {
        position: { date, id },
        timestamp: new Date('2026-12-19T21:30:15Z'),
        level: 'ERROR',
        message: 'something broke',
        stack: null,
        sessionId: 'session-1',
        correlationId: 'interaction-1',
        ...entry,
    };
}
