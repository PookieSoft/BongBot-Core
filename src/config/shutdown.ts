import type { ExtendedClient } from '../extended_client.js';
import LOGGER from '../services/logging_service.js';

/** Together these stay under the 10 seconds Docker waits before it kills a container. */
const COMMANDS_LIMIT_SECONDS = 5;
const DISCONNECT_LIMIT_SECONDS = 2;

/**
 * On `SIGINT` or `SIGTERM`, closes every command that has a `close` method, disconnects from Discord,
 * closes the loggers and exits. Commands close first, so they can still use the connection.
 * A step that fails or takes too long is logged and does not hold up the rest.
 */
export function closeOnStopSignal(bot: ExtendedClient): void {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => shutDown(bot));
}

async function shutDown(bot: ExtendedClient): Promise<void> {
    await Promise.all(
        [...bot.commands].map(([name, command]) =>
            runStep(bot, `closing the ${name} command`, COMMANDS_LIMIT_SECONDS, () => command.close?.())
        )
    );
    await runStep(bot, 'disconnecting from Discord', DISCONNECT_LIMIT_SECONDS, () => bot.destroy());
    try {
        LOGGER.closeAll();
    } catch (error) {
        console.error('Failed to close the loggers:', error);
    }
    process.exit(0);
}

/** Logs a failure or a timeout instead of throwing it, so the steps after this one still run. */
async function runStep(
    bot: ExtendedClient,
    name: string,
    limitSeconds: number,
    step: () => void | Promise<void>
): Promise<void> {
    const timeout = Promise.withResolvers<never>();
    const timer = setTimeout(
        () => timeout.reject(new Error(`Gave up on ${name} after ${limitSeconds} seconds`)),
        limitSeconds * 1000
    );
    try {
        await Promise.race([step(), timeout.promise]);
    } catch (error) {
        bot.logger.error(error as Error);
    } finally {
        clearTimeout(timer);
    }
}
