import path from 'path';
import { tmpdir } from 'os';
import { mkdirSync, mkdtempSync, rmSync } from 'fs';
import { DatabaseSync } from 'node:sqlite';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteLogger } from '../../src/loggers/sqlite_logger.js';

vi.unmock('fs');

const DAY_ONE = '2026-12-19';

describe('SqliteLogger files', () => {
    let folder: string;
    let logger: SqliteLogger;

    beforeEach(() => {
        folder = mkdtempSync(path.join(tmpdir(), 'core-logs-'));
        mkdirSync(path.join(folder, 'logs'));
        vi.spyOn(process, 'cwd').mockReturnValue(folder);
        vi.spyOn(console, 'log').mockReturnValue();
        vi.spyOn(console, 'info').mockReturnValue();
        vi.spyOn(console, 'error').mockReturnValue();
        vi.stubEnv('SESSION_ID', 'session-1');
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${DAY_ONE}T23:59:59Z`) });
    });

    afterEach(() => {
        logger.close();
        vi.useRealTimers();
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
        rmSync(folder, { recursive: true, force: true });
    });

    it('waits for a locked database instead of failing at once', () => {
        const databases: DatabaseSync[] = [];
        const exec = DatabaseSync.prototype.exec;
        vi.spyOn(DatabaseSync.prototype, 'exec').mockImplementation(function (this: DatabaseSync, sql) {
            databases.push(this);
            return exec.call(this, sql);
        });

        logger = new SqliteLogger();

        expect(databases[0].prepare('PRAGMA busy_timeout').get()).toEqual({ timeout: 5000 });
    });
});
