import type { ExtendedClient } from '../extended_client.js';
import LOGGER from '../services/logging_service.js';

/**
 * On `SIGINT` or `SIGTERM`, closes every command that has a `close` method, disconnects from Discord,
 * closes the loggers and exits. Commands close first, so they can still use the connection.
 */
export function closeOnStopSignal(bot: ExtendedClient): void {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => shutDown(bot));
}

async function shutDown(bot: ExtendedClient): Promise<void> {
    await Promise.all([...bot.commands.values()].map((command) => runStep(bot, () => command.close?.())));
    await runStep(bot, () => bot.destroy());
    try {
        LOGGER.closeAll();
    } catch (error) {
        console.error('Failed to close the loggers:', error);
    }
    process.exit(0);
}

/** Logs a failure instead of throwing it, so the steps after this one still run. */
async function runStep(bot: ExtendedClient, step: () => void | Promise<void>): Promise<void> {
    try {
        await step();
    } catch (error) {
        bot.logger.error(error as Error);
    }
}
