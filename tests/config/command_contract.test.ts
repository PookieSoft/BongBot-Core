import { SlashCommandBuilder } from 'discord.js';
import { describe, expectTypeOf, test } from 'vitest';
import { buildError, buildUnknownError } from '../../src/index.js';
import type { Command, CommandResponse, ExtendedClient, MentionResponse } from '../../src/index.js';

// Checked by the compiler: nothing here can fail at runtime
describe('Command contract', () => {
    const complete = {
        data: new SlashCommandBuilder(),
        fullDesc: { description: 'Replies', options: [] },
        execute: async () => 'Pong',
    };

    test('accepts a complete command', () => {
        expectTypeOf(complete).toExtend<Command>();
    });

    test('accepts a command without fullDesc', () => {
        const { fullDesc, ...undescribed } = complete;
        expectTypeOf(undescribed).toExtend<Command>();
    });

    test('rejects a command without execute', () => {
        const { execute, ...incomplete } = complete;
        expectTypeOf(incomplete).not.toExtend<Command>();
    });

    test('rejects a misspelt hook', () => {
        // @ts-expect-error: the hook is called executeComponent
        const misspelt: Command = { ...complete, executeComponents: async () => {} };
    });

    test('rejects a hook with the wrong signature', () => {
        expectTypeOf({ ...complete, autocomplete: async (name: string) => {} }).not.toExtend<Command>();
    });

    test('types the commands on the client', () => {
        expectTypeOf<ExtendedClient['commands']['get']>().returns.toEqualTypeOf<Command | undefined>();
    });

    test('accepts what the error builders return', () => {
        expectTypeOf(buildError).returns.resolves.toExtend<CommandResponse>();
        expectTypeOf(buildUnknownError).returns.resolves.toExtend<MentionResponse>();
    });
});
