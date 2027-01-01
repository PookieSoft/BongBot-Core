import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    codeBlock,
    EmbedBuilder,
    escapeCodeBlock,
    MessageFlags,
    SlashCommandBuilder,
    StringSelectMenuBuilder,
    TeamMemberMembershipState,
    time,
    TimestampStyles,
} from 'discord.js';
import type {
    ChatInputCommandInteraction,
    InteractionReplyOptions,
    MessageComponentInteraction,
    Team,
} from 'discord.js';
import type { Command } from '../config/startups.js';
import type { ExtendedClient } from '../extended_client.js';
import type { Logger } from '../helpers/interfaces.js';
import { LOG_LEVELS } from '../loggers/types.js';
import type { LogEntry, LogLevel, LogPage, LogPosition, LogQuery } from '../loggers/types.js';

const PAGE_SIZE = 10;
const MAX_MESSAGE_LENGTH = 200;
const MAX_LABEL_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 4096;

const ALL_LEVELS = 'ALL';
const MENU_ID = 'logs:entry';
const PAGE_ID = new RegExp(
    `^logs:(older|newer):(\\d{4}-\\d{2}-\\d{2}):(\\d{1,15}):(${[ALL_LEVELS, ...LOG_LEVELS].join('|')})$`
);
const ENTRY_VALUE = /^(\d{4}-\d{2}-\d{2}):(\d{1,15})$/;

const LEVEL_DESCRIPTION = 'Show only this level';
const NOT_OWNER = "Only the bot's owner can read its logs.";
const NOT_READABLE = "This bot's logger cannot read back its logs.";
const EXPIRED = 'That button no longer works. Run `/logs` again.';
const ENTRY_GONE = 'That log entry no longer exists.';

/**
 * `/logs`: lets the owner of the Discord application, or its team, read the bot's logs. Logs cover every
 * server the bot is in, so a server's own administrators are refused.
 *
 * Its buttons hold their position in their ID, so they still work after a restart.
 */
export const LOGS_COMMAND = {
    data: new SlashCommandBuilder()
        .setName('logs')
        .setDescription("Read the bot's recent logs (bot owner only)")
        .setDefaultMemberPermissions(0)
        .addStringOption((option) =>
            option
                .setName('level')
                .setDescription(LEVEL_DESCRIPTION)
                .addChoices(LOG_LEVELS.map((level) => ({ name: level, value: level })))
        ),
    msgFlag: MessageFlags.Ephemeral,
    fullDesc: {
        description: "Reads the bot's recent logs, newest first. Only the bot's owner can use it.",
        options: [{ name: 'level', description: LEVEL_DESCRIPTION }],
    },

    async execute(interaction: ChatInputCommandInteraction, bot: ExtendedClient): Promise<InteractionReplyOptions> {
        const { logger, refusal } = await authorise(interaction.user.id, bot);
        if (!logger) return { content: refusal };
        const level = (interaction.options.getString('level') ?? undefined) as LogLevel | undefined;
        return buildPageReply(logger.read({ limit: PAGE_SIZE, level }), level);
    },

    /** Handles the buttons and menu under a page. Checks the user again, as anyone can forge a press. */
    async executeComponent(interaction: MessageComponentInteraction, bot: ExtendedClient): Promise<void> {
        await interaction.deferUpdate();
        const { logger, refusal } = await authorise(interaction.user.id, bot);
        if (!logger) {
            await replyPrivately(interaction, { content: refusal });
            return;
        }
        if (interaction.isStringSelectMenu()) {
            await replyPrivately(interaction, buildEntryReply(logger, interaction.values[0]));
            return;
        }
        const query = parsePageId(interaction.customId);
        if (!query) {
            await replyPrivately(interaction, { content: EXPIRED });
            return;
        }
        const { embeds, components } = buildPageReply(logger.read(query), query.level);
        await interaction.editReply({ embeds, components });
    },
} satisfies Command;

async function authorise(userId: string, bot: ExtendedClient): Promise<Authorisation> {
    if (!(await isOwner(userId, bot))) return { refusal: NOT_OWNER };
    if (!isReadable(bot.logger)) return { refusal: NOT_READABLE };
    return { logger: bot.logger };
}

async function isOwner(userId: string, bot: ExtendedClient): Promise<boolean> {
    try {
        const { owner } = await bot.application!.fetch();
        if (!owner) return false;
        if (!isTeam(owner)) return owner.id === userId;
        return owner.members.get(userId)?.membershipState === TeamMemberMembershipState.Accepted;
    } catch (error) {
        bot.logger.error(error as Error);
        return false;
    }
}

function isTeam(owner: object): owner is Team {
    return 'members' in owner;
}

function isReadable(logger: Logger): logger is ReadableLogger {
    return Boolean(logger.read && logger.readEntry);
}

function buildPageReply({ entries, hasOlder, hasNewer }: LogPage, level?: LogLevel) {
    const embed = new EmbedBuilder().setTitle(level ? `Logs: ${level}` : 'Logs');
    if (entries.length === 0) return { embeds: [embed.setDescription('No log entries found.')], components: [] };

    embed.setDescription(entries.map(formatLine).join('\n'));
    const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
        buildPageButton('newer', entries[0].position, level).setLabel('Newer').setDisabled(!hasNewer),
        buildPageButton('older', entries.at(-1)!.position, level).setLabel('Older').setDisabled(!hasOlder)
    );
    const menu = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(MENU_ID)
            .setPlaceholder('Show an entry in full')
            .addOptions(entries.map(toOption))
    );
    return { embeds: [embed], components: [buttons, menu] };
}

function formatLine({ level, timestamp, message }: LogEntry, index: number): string {
    const text = toSingleLine(message).replaceAll('`', "'") || '(no message)';
    return `**${index + 1}.** ${level} ${formatTime(timestamp)}\n\`${truncate(text, MAX_MESSAGE_LENGTH)}\``;
}

function toOption({ level, message, position }: LogEntry, index: number) {
    return {
        label: truncate(`${index + 1}. ${level} ${toSingleLine(message)}`, MAX_LABEL_LENGTH),
        value: `${position.date}:${position.id}`,
    };
}

function buildPageButton(direction: string, { date, id }: LogPosition, level?: LogLevel): ButtonBuilder {
    return new ButtonBuilder()
        .setCustomId(`logs:${direction}:${date}:${id}:${level ?? ALL_LEVELS}`)
        .setStyle(ButtonStyle.Secondary);
}

function parsePageId(customId: string): LogQuery | undefined {
    const match = PAGE_ID.exec(customId);
    if (!match) return undefined;
    const [, direction, date, id, level] = match;
    return {
        limit: PAGE_SIZE,
        level: level === ALL_LEVELS ? undefined : (level as LogLevel),
        direction: direction as LogQuery['direction'],
        from: { date, id: Number(id) },
    };
}

function buildEntryReply(logger: ReadableLogger, value: string): InteractionReplyOptions {
    const match = ENTRY_VALUE.exec(value);
    if (!match) return { content: EXPIRED };
    const entry = logger.readEntry({ date: match[1], id: Number(match[2]) });
    if (!entry) return { content: ENTRY_GONE };

    const embed = new EmbedBuilder()
        .setTitle(entry.level)
        .addFields({ name: 'Time', value: formatTime(entry.timestamp) }, { name: 'Session', value: entry.sessionId });
    if (entry.correlationId) embed.addFields({ name: 'Interaction', value: entry.correlationId });

    const text = getFullText(entry);
    const description = codeBlock(escapeCodeBlock(text));
    if (description.length <= MAX_DESCRIPTION_LENGTH) return { embeds: [embed.setDescription(description)] };
    return {
        embeds: [embed],
        files: [new AttachmentBuilder(Buffer.from(text), { name: `${entry.position.date}-${entry.position.id}.txt` })],
    };
}

/** a stack trace usually starts with the message */
function getFullText({ message, stack }: LogEntry): string {
    if (!stack) return message;
    return stack.includes(message) ? stack : `${message}\n${stack}`;
}

function formatTime(timestamp: Date): string {
    return `${time(timestamp, TimestampStyles.ShortDate)} ${time(timestamp, TimestampStyles.LongTime)}`;
}

function toSingleLine(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
}

/** `toWellFormed` replaces an emoji that the cut splits in half, which Discord would reject */
function truncate(text: string, maxLength: number): string {
    return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1).toWellFormed()}…`;
}

async function replyPrivately(interaction: MessageComponentInteraction, reply: InteractionReplyOptions) {
    await interaction.followUp({ ...reply, flags: MessageFlags.Ephemeral });
}

type ReadableLogger = Logger & Required<Pick<Logger, 'read' | 'readEntry'>>;

type Authorisation = { logger: ReadableLogger; refusal?: undefined } | { logger?: undefined; refusal: string };
