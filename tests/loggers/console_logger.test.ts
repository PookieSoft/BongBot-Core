import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { ChatInputCommandInteraction } from 'discord.js';
import ConsoleLogger from '../../src/loggers/console_logger.js';

const INTERACTION = { id: 'interaction-1' } as ChatInputCommandInteraction;

describe('ConsoleLogger', () => {
    beforeEach(() => {
        for (const level of ['info', 'debug', 'error'] as const) {
            vi.spyOn(console, level).mockReturnValue();
        }
    });
    afterEach(() => vi.restoreAllMocks());

    it.each(['info', 'debug'] as const)('writes %s messages with their stack and interaction', (level) => {
        new ConsoleLogger()[level]('a message', 'a stack', INTERACTION);
        expect(console[level]).toHaveBeenCalledExactlyOnceWith(
            expect.stringMatching(/ \| \[interaction-1\] a message\na stack$/)
        );
    });

    it.each(['info', 'debug'] as const)('writes %s messages on their own', (level) => {
        new ConsoleLogger()[level]('a message');
        expect(console[level]).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/ \| a message$/));
    });

    it('writes the whole error, as there is no log file to check', () => {
        const error = new Error('it broke');
        new ConsoleLogger().error(error, INTERACTION);
        expect(console.error).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/ \| \[interaction-1\] $/), error);
    });
});
