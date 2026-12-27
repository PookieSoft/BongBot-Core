import { constants } from 'node:os';
import type { ExtendedClient } from '../extended_client.js';
import LOGGER from '../services/logging_service.js';

/** Together these stay under the 10 seconds Docker waits before it kills a container. */
const CLEANUP_LIMIT_SECONDS = 5;
const DISCONNECT_LIMIT_SECONDS = 2;

/** Packages bundle their own copy of Core, and every copy shares the state under this key. Keep its shape stable. */
const STATE_KEY = Symbol.for('@pookiesoft/bongbot-core/shutdown');

/**
 * Runs `close` when the process receives `SIGINT` or `SIGTERM`. Packages call this when they open something,
 * such as a database, so the bot that uses them does not have to close it.
 *
 * @param name  What is being closed, for the log entry if it fails.
 * @param close Must be safe to call twice.
 */
export function onShutdown(name: string, close: () => void | Promise<void>): void {
    getState().cleanups.push({ name, close });
}

/**
 * Makes Core stop the bot on `SIGINT` or `SIGTERM`. Once the packages have closed, it disconnects from Discord,
 * closes the loggers and exits. A step that fails or takes too long is logged and does not hold up the rest.
 */
export function closeOnStopSignal(bot: ExtendedClient): void {
    getState().stopBot = async () => {
        await runStep('disconnecting from Discord', DISCONNECT_LIMIT_SECONDS, () => bot.destroy());
        try {
            LOGGER.closeAll();
        } catch (error) {
            console.error('Failed to close the loggers:', error);
        }
        process.exit(0);
    };
}

function getState(): ShutdownState {
    const shared = globalThis as { [STATE_KEY]?: ShutdownState };
    if (shared[STATE_KEY]) return shared[STATE_KEY];
    const state: ShutdownState = { cleanups: [] };
    shared[STATE_KEY] = state;
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
        process.prependOnceListener(signal, () => shutDown(state, signal));
    }
    return state;
}

async function shutDown(state: ShutdownState, signal: 'SIGINT' | 'SIGTERM'): Promise<void> {
    // Checked before any waiting, because a handler added with process.once() is gone after it has run
    const botHandlesSignal = process.listenerCount(signal) > 0;
    await Promise.all(
        state.cleanups.map(({ name, close }) => runStep(`closing ${name}`, CLEANUP_LIMIT_SECONDS, close))
    );
    if (state.stopBot) return state.stopBot();
    if (!botHandlesSignal) process.exit(128 + constants.signals[signal]);
}

/** Logs a failure or a timeout instead of throwing it, so the steps after this one still run. */
async function runStep(name: string, limitSeconds: number, step: () => void | Promise<void>): Promise<void> {
    const timeout = Promise.withResolvers<never>();
    const timer = setTimeout(
        () => timeout.reject(new Error(`Gave up on ${name} after ${limitSeconds} seconds`)),
        limitSeconds * 1000
    );
    try {
        await Promise.race([step(), timeout.promise]);
    } catch (error) {
        await LOGGER.log(error);
    } finally {
        clearTimeout(timer);
    }
}

interface ShutdownState {
    cleanups: { name: string; close: () => void | Promise<void> }[];
    /** Set when the bot started through Core, which then also disconnects and exits. */
    stopBot?: () => Promise<void>;
}
