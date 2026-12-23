import path from 'path';
import { tmpdir } from 'os';
import { existsSync, mkdtempSync, rmSync } from 'fs';
import { http, HttpResponse } from 'msw';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Caller } from '../../src/helpers/caller.js';
import LOGGER from '../../src/services/logging_service.js';
import { server } from '../mocks/server.js';

vi.unmock('fs');

describe('Caller without a logs folder', () => {
    let folder: string;

    beforeEach(() => {
        folder = mkdtempSync(path.join(tmpdir(), 'core-no-logs-'));
        vi.spyOn(process, 'cwd').mockReturnValue(folder);
        for (const method of ['log', 'warn', 'debug', 'error'] as const) vi.spyOn(console, method).mockReturnValue();
    });

    afterEach(() => {
        LOGGER.closeAll();
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
        rmSync(folder, { recursive: true, force: true });
    });

    // Vitest also fails the run if a rejection is left unhandled, which would end a real bot
    it.each(['default', 'file'])('warns once and logs failed requests to the console (%s logger)', async (name) => {
        vi.stubEnv('DEFAULT_LOGGER', name);
        server.use(http.get('http://test.com/down', () => HttpResponse.text('out of service', { status: 503 })));
        const caller = new Caller();

        await expect(caller.get('http://test.com/down')).rejects.toThrow('503');
        await expect(caller.get('http://test.com/down')).rejects.toThrow('503');

        expect(console.warn).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining(`Logger "${name}" could not start`)
        );
        expect(console.debug).toHaveBeenCalledTimes(2);
        expect(console.debug).toHaveBeenLastCalledWith(expect.stringContaining('out of service'));
        expect(existsSync(path.join(folder, 'logs'))).toBe(false);
    });
});
