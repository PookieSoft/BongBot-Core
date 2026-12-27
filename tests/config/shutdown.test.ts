import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { closeOnStopSignal } from '../../src/config/shutdown.js';
import LOGGER from '../../src/services/logging_service.js';

const failure = new Error('failed');
const never = () => new Promise<void>(() => {});
const throwError = () => {
    throw failure;
};

describe('closeOnStopSignal', () => {
    let steps: string[];
    let bot: any;
    let logger: any;

    beforeEach(() => {
        steps = [];
        logger = { error: vi.fn() };
        // Spied on in every test, so the test process never gets these handlers and never exits
        vi.spyOn(process, 'once').mockReturnValue(process);
        vi.spyOn(process, 'exit').mockImplementation(((code: number) => steps.push(`exit ${code}`)) as any);
        vi.spyOn(LOGGER, 'closeAll').mockImplementation(() => void steps.push('close loggers'));
        vi.spyOn(LOGGER, 'default', 'get').mockReturnValue(logger);
        bot = {
            commands: new Map<string, any>([
                ['slow', { close: async () => void (await Promise.resolve(), steps.push('close slow')) }],
                ['sync', { close: () => void steps.push('close sync') }],
                ['nothing-to-close', {}],
            ]),
            destroy: vi.fn(async () => void steps.push('disconnect')),
        };
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    /** Registers the handlers, then runs the one for the signal. */
    async function stopWith(signal: string) {
        closeOnStopSignal(bot);
        await vi
            .mocked(process.once)
            .mock.calls.find(([event]) => event === signal)?.[1]();
    }

    test.each(['SIGINT', 'SIGTERM'])('closes commands, disconnects, closes loggers and exits on %s', async (signal) => {
        await stopWith(signal);

        expect(steps).toEqual(['close sync', 'close slow', 'disconnect', 'close loggers', 'exit 0']);
    });

    test.each([
        ['a command throws', () => (bot.commands.get('sync').close = throwError)],
        ['a command rejects', () => (bot.commands.get('sync').close = async () => throwError())],
        ['disconnecting rejects', () => bot.destroy.mockImplementation(async () => throwError())],
    ])('logs the error and finishes the other steps when %s', async (_label, breakStep) => {
        breakStep();

        await stopWith('SIGTERM');

        expect(logger.error).toHaveBeenCalledExactlyOnceWith(failure);
        expect(bot.destroy).toHaveBeenCalled();
        expect(steps).toContain('close slow');
        expect(steps.slice(-2)).toEqual(['close loggers', 'exit 0']);
    });

    test('exits when the loggers cannot be closed', async () => {
        vi.mocked(LOGGER.closeAll).mockImplementation(throwError);
        const consoleError = vi.spyOn(console, 'error').mockReturnValue();

        await stopWith('SIGTERM');

        expect(consoleError).toHaveBeenCalledWith('Failed to close the loggers:', failure);
        expect(steps.at(-1)).toBe('exit 0');
    });

    test.each([
        ['closing the sync command', 5_000, () => (bot.commands.get('sync').close = never)],
        ['disconnecting from Discord', 2_000, () => bot.destroy.mockImplementation(never)],
    ])('stops waiting for %s after %i ms', async (name, limit, hang) => {
        vi.useFakeTimers();
        hang();
        const stopped = stopWith('SIGTERM');

        await vi.advanceTimersByTimeAsync(limit - 1);
        expect(process.exit).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        expect(process.exit).toHaveBeenCalledWith(0);
        expect(logger.error).toHaveBeenCalledExactlyOnceWith(
            new Error(`Gave up on ${name} after ${limit / 1000} seconds`)
        );
        await stopped;
    });

    test('finishes the other steps when the failure cannot be logged', async () => {
        vi.spyOn(console, 'error').mockReturnValue();
        logger.error.mockImplementation(throwError);
        bot.commands.get('sync').close = throwError;

        await stopWith('SIGTERM');

        expect(steps).toEqual(['close slow', 'disconnect', 'close loggers', 'exit 0']);
    });
});
