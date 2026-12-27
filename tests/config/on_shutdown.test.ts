import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

describe('onShutdown', () => {
    let steps: string[];

    beforeEach(() => {
        steps = [];
        vi.spyOn(process, 'exit').mockImplementation(((code: number) => steps.push(`exit ${code}`)) as any);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        for (const signal of ['SIGINT', 'SIGTERM']) process.removeAllListeners(signal);
        delete (globalThis as any)[Symbol.for('@pookiesoft/bongbot-core/shutdown')];
    });

    /** Each package bundles its own copy of Core, so every call loads a new one. */
    async function loadCore() {
        vi.resetModules();
        return await import('../../src/config/shutdown.js');
    }

    /** Runs the signal's listeners without stopping the test process, then lets the cleanup finish. */
    async function stopWith(signal: NodeJS.Signals) {
        process.emit(signal, signal);
        await new Promise((resolve) => setTimeout(resolve, 20));
    }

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
