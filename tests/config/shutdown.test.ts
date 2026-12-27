import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const failure = new Error('failed');
const never = () => new Promise<void>(() => {});
const throwError = () => {
    throw failure;
};

describe('shutdown', () => {
    let steps: string[];

    beforeEach(() => {
        steps = [];
        vi.spyOn(process, 'exit').mockImplementation(((code: number) => steps.push(`exit ${code}`)) as any);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        for (const signal of ['SIGINT', 'SIGTERM']) process.removeAllListeners(signal);
        delete (globalThis as any)[Symbol.for('@pookiesoft/bongbot-core/shutdown')];
    });

    /** Each package bundles its own copy of Core, so every call loads a new one. */
    async function loadCore() {
        vi.resetModules();
        const { default: LOGGER } = await import('../../src/services/logging_service.js');
        const logger = { info: vi.fn(), debug: vi.fn(), error: vi.fn() };
        vi.spyOn(LOGGER, 'default', 'get').mockReturnValue(logger);
        vi.spyOn(LOGGER, 'closeAll').mockImplementation(() => void steps.push('close loggers'));
        return { ...(await import('../../src/config/shutdown.js')), LOGGER, logger };
    }

    /** Runs the signal's listeners without stopping the test process, then lets the cleanup finish. */
    async function stopWith(signal: NodeJS.Signals) {
        process.emit(signal, signal);
        await new Promise((resolve) => setTimeout(resolve, 20));
    }

    describe('onShutdown', () => {
        test.each([
            ['SIGINT', 130],
            ['SIGTERM', 143],
        ] as const)('closes what every copy of Core registered, then exits on %s', async (signal, code) => {
            (await loadCore()).onShutdown('quotes', async () => {
                await Promise.resolve();
                steps.push('close quotes');
            });
            (await loadCore()).onShutdown('chat', () => void steps.push('close chat'));

            await stopWith(signal);

            expect(steps).toEqual(['close chat', 'close quotes', `exit ${code}`]);
        });

        test.each(['before', 'after'])(
            'leaves exiting to a bot that added its own handler %s the package',
            async (when) => {
                const { onShutdown } = await loadCore();
                const addBotHandler = () => process.once('SIGTERM', () => void steps.push('bot handler'));
                if (when === 'before') addBotHandler();
                onShutdown('quotes', () => void steps.push('close quotes'));
                if (when === 'after') addBotHandler();

                await stopWith('SIGTERM');

                // Closing starts first, so that a bot that exits at once cannot skip it
                expect(steps).toEqual(['close quotes', 'bot handler']);
            }
        );
    });

    describe('closeOnStopSignal', () => {
        /** Starts a bot through Core, next to a package with its own copy of Core. */
        async function startBot() {
            const bot = { destroy: vi.fn(async () => void steps.push('disconnect')) };
            const { onShutdown } = await loadCore();
            const core = await loadCore();
            core.closeOnStopSignal(bot as any);
            return { ...core, bot, onShutdown };
        }

        test.each(['SIGINT', 'SIGTERM'] as const)(
            'closes packages, disconnects, closes loggers and exits on %s',
            async (signal) => {
                const { onShutdown } = await startBot();
                onShutdown('quotes', () => void steps.push('close quotes'));

                await stopWith(signal);

                expect(steps).toEqual(['close quotes', 'disconnect', 'close loggers', 'exit 0']);
            }
        );

        test.each([
            ['throws', throwError],
            ['rejects', async () => throwError()],
        ])('logs the error and finishes the other steps when a cleanup %s', async (_label, close) => {
            const { closeOnStopSignal, logger, onShutdown } = await loadCore();
            closeOnStopSignal({ destroy: async () => void steps.push('disconnect') } as any);
            onShutdown('broken', close);
            onShutdown('quotes', () => void steps.push('close quotes'));

            await stopWith('SIGTERM');

            expect(logger.error).toHaveBeenCalledExactlyOnceWith(failure);
            expect(steps).toEqual(['close quotes', 'disconnect', 'close loggers', 'exit 0']);
        });

        test('logs the error and exits when disconnecting fails', async () => {
            const { bot, logger } = await startBot();
            bot.destroy.mockImplementation(async () => throwError());

            await stopWith('SIGTERM');

            expect(logger.error).toHaveBeenCalledExactlyOnceWith(failure);
            expect(steps).toEqual(['close loggers', 'exit 0']);
        });

        test('exits when the loggers cannot be closed', async () => {
            const { LOGGER } = await startBot();
            vi.mocked(LOGGER.closeAll).mockImplementation(throwError);
            const consoleError = vi.spyOn(console, 'error').mockReturnValue();

            await stopWith('SIGTERM');

            expect(consoleError).toHaveBeenCalledWith('Failed to close the loggers:', failure);
            expect(steps).toEqual(['disconnect', 'exit 0']);
        });

        test('finishes the other steps when a failure cannot be logged', async () => {
            const { bot, logger } = await startBot();
            vi.spyOn(console, 'error').mockReturnValue();
            logger.error.mockImplementation(throwError);
            bot.destroy.mockImplementation(async () => throwError());

            await stopWith('SIGTERM');

            expect(steps).toEqual(['close loggers', 'exit 0']);
        });

        test.each([
            ['closing quotes', 5],
            ['disconnecting from Discord', 2],
        ])('gives up on %s after %i seconds', async (name, limitSeconds) => {
            const { closeOnStopSignal, logger, onShutdown } = await loadCore();
            closeOnStopSignal({ destroy: limitSeconds === 2 ? never : async () => {} } as any);
            if (limitSeconds === 5) onShutdown('quotes', never);
            vi.useFakeTimers();
            process.emit('SIGTERM', 'SIGTERM');

            await vi.advanceTimersByTimeAsync(limitSeconds * 1000 - 1);
            expect(steps).toEqual([]);
            await vi.advanceTimersByTimeAsync(1);

            expect(steps).toEqual(['close loggers', 'exit 0']);
            expect(logger.error).toHaveBeenCalledExactlyOnceWith(
                new Error(`Gave up on ${name} after ${limitSeconds} seconds`)
            );
        });
    });
});
