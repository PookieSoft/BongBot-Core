import type { ChatInputCommandInteraction } from 'discord.js';
import type { Logger } from '../helpers/interfaces.js';
import Utilities from '../helpers/utilities.js';

/**
 * @class ConsoleLogger
 * Logs to the console only. Used when the chosen logger cannot start, usually because there is no 'logs' directory.
 */
export default class ConsoleLogger implements Logger {
    info(message: string, stack?: string, interaction?: ChatInputCommandInteraction): void {
        console.info(formatMessage(message, stack, interaction));
    }

    debug(message: string, stack?: string, interaction?: ChatInputCommandInteraction): void {
        console.debug(formatMessage(message, stack, interaction));
    }

    error(error: Error, interaction?: ChatInputCommandInteraction): void {
        console.error(formatMessage('', undefined, interaction), error);
    }
}

function formatMessage(message: string, stack?: string, interaction?: ChatInputCommandInteraction) {
    const correlationId = interaction ? `[${interaction.id}] ` : '';
    return `${Utilities.formatLocalDateTime()} | ${correlationId}${message}${stack ? `\n${stack}` : ''}`;
}
