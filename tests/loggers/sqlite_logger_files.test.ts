import path from 'path';
import { tmpdir } from 'os';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'fs';
import { DatabaseSync } from 'node:sqlite';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteLogger } from '../../src/loggers/sqlite_logger.js';

vi.unmock('fs');

const DAY_ONE = '2026-12-19';
const DAY_TWO = '2026-12-20';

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

    const fileOf = (date: string) => path.join(folder, 'logs', `${date}.db`);

    function readMessages(date: string) {
        const database = new DatabaseSync(fileOf(date), { readOnly: true });
        const rows = database.prepare('SELECT message FROM logs ORDER BY id').all();
        database.close();
        return rows.map((row) => row.message);
    }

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

    describe('rotation', () => {
        it('writes to a new file on the first write after midnight UTC', () => {
            logger = new SqliteLogger();
            logger.info('before midnight');
            vi.setSystemTime(new Date(`${DAY_TWO}T00:00:00Z`));
            expect(existsSync(fileOf(DAY_TWO))).toBe(false);

            logger.info('after midnight');
            logger.info('later that day');

            expect(readMessages(DAY_ONE)).toEqual(['before midnight']);
            expect(readMessages(DAY_TWO)).toEqual(['after midnight', 'later that day']);
        });

        it('closes the old file once it has moved on', () => {
            logger = new SqliteLogger();
            const close = vi.spyOn(DatabaseSync.prototype, 'close');
            logger.info('before midnight');
            expect(close).not.toHaveBeenCalled();

            vi.setSystemTime(new Date(`${DAY_TWO}T00:00:00Z`));
            logger.info('after midnight');

            expect(close).toHaveBeenCalledOnce();
        });

        it('keeps writing to the old file if the new one cannot be opened, then tries again', () => {
            logger = new SqliteLogger();
            vi.setSystemTime(new Date(`${DAY_TWO}T00:00:00Z`));
            // a folder in its place stops the file from opening
            mkdirSync(fileOf(DAY_TWO));

            logger.info('while blocked');
            rmSync(fileOf(DAY_TWO), { recursive: true });
            logger.info('once unblocked');

            expect(readMessages(DAY_ONE)).toEqual(['while blocked']);
            expect(readMessages(DAY_TWO)).toEqual(['once unblocked']);
            expect(console.error).toHaveBeenCalledExactlyOnceWith(
                `Cannot rotate the log database, still writing to ${DAY_ONE}.db:`,
                expect.any(Error)
            );
        });

        it('closes a new file that opens but cannot be prepared', () => {
            logger = new SqliteLogger();
            const close = vi.spyOn(DatabaseSync.prototype, 'close');
            vi.spyOn(DatabaseSync.prototype, 'exec').mockImplementationOnce(() => {
                throw new Error('disk full');
            });
            vi.setSystemTime(new Date(`${DAY_TWO}T00:00:00Z`));

            logger.info('while the disk is full');

            expect(close).toHaveBeenCalledOnce();
            expect(readMessages(DAY_ONE)).toEqual(['while the disk is full']);
        });
    });

    it('reads back its own entries, from every day', () => {
        logger = new SqliteLogger();
        logger.info('before midnight');
        vi.setSystemTime(new Date(`${DAY_TWO}T00:00:00Z`));
        logger.info('after midnight');

        const { entries } = logger.read({ limit: 5 });

        expect(entries.map(({ message }) => message)).toEqual(['after midnight', 'before midnight']);
        expect(logger.readEntry(entries[1].position)).toEqual(entries[1]);
    });
});
