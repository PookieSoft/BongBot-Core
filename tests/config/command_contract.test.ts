import { SlashCommandBuilder } from 'discord.js';
import { describe, expectTypeOf, test } from 'vitest';
import { buildError, buildUnknownError, LOGS_COMMAND } from '../../src/index.js';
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
        expectTypeOf(LOGS_COMMAND).toExtend<Command>();
    });

    test('rejects a command without fullDesc', () => {
        const { fullDesc, ...incomplete } = complete;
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
        expectTypeOf<ReturnType<Command['execute']>>().toEqualTypeOf<Promise<CommandResponse>>();
    });

    test('accepts what the error builders return', () => {
        expectTypeOf(buildError).returns.resolves.toExtend<CommandResponse>();
        expectTypeOf(buildUnknownError).returns.resolves.toExtend<MentionResponse>();
    });
});
