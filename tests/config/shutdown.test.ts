import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { closeOnStopSignal } from '../../src/config/shutdown.js';
import LOGGER from '../../src/services/logging_service.js';

describe('closeOnStopSignal', () => {
    let steps: string[];
    let bot: any;

    beforeEach(() => {
        steps = [];
        // Spied on in every test, so the test process never gets these handlers and never exits
        vi.spyOn(process, 'once').mockReturnValue(process);
        vi.spyOn(process, 'exit').mockImplementation(((code: number) => steps.push(`exit ${code}`)) as any);
        vi.spyOn(LOGGER, 'closeAll').mockImplementation(() => void steps.push('close loggers'));
        bot = {
            commands: new Map<string, any>([
                ['slow', { close: async () => void (await Promise.resolve(), steps.push('close slow')) }],
                ['sync', { close: () => void steps.push('close sync') }],
                ['nothing-to-close', {}],
            ]),
            destroy: vi.fn(async () => void steps.push('disconnect')),
            logger: { error: vi.fn() },
        };
    });

    afterEach(() => {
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
});
