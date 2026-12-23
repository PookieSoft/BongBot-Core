import path from 'path';
import { tmpdir } from 'os';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { DatabaseSync } from 'node:sqlite';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteLogger } from '../../src/loggers/sqlite_logger.js';
import { SqliteLogReader } from '../../src/loggers/sqlite_log_reader.js';
import type { LogPage } from '../../src/loggers/types.js';

vi.unmock('fs');

describe('SqliteLogReader', () => {
    let folder: string;
    let reader: SqliteLogReader;

    beforeEach(() => {
        folder = mkdtempSync(path.join(tmpdir(), 'core-read-'));
        reader = new SqliteLogReader(folder);
        for (const method of ['info', 'debug', 'error', 'warn'] as const) vi.spyOn(console, method).mockReturnValue();
        vi.stubEnv('SESSION_ID', 'session-1');
        vi.useFakeTimers({ toFake: ['Date'] });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
        rmSync(folder, { recursive: true, force: true });
    });

    const fileOf = (date: string) => path.join(folder, `${date}.db`);

    /** writes with the real logger, so the two cannot disagree on the table */
    function write(date: string, ...entries: (string | Error)[]) {
        vi.setSystemTime(new Date(`${date}T12:00:00Z`));
        const logger = new SqliteLogger(() => new DatabaseSync(fileOf(date)));
        for (const entry of entries) {
            if (entry instanceof Error) logger.error(entry, { id: 'interaction-1' } as any);
            else logger.info(entry);
        }
        logger.close();
    }

    const messagesOf = ({ entries }: LogPage) => entries.map(({ message }) => message);

    describe('read', () => {
        it('returns the newest entries first', () => {
            write('2026-12-19', 'a', 'b', 'c');

            const page = reader.read({ limit: 2 });

            expect(messagesOf(page)).toEqual(['c', 'b']);
            expect(page).toMatchObject({ hasOlder: true, hasNewer: false });
        });

        it('continues into older files, passing over days with no entries', () => {
            write('2026-12-17', 'a', 'b');
            write('2026-12-18');
            write('2026-12-19', 'c');

            const page = reader.read({ limit: 10 });

            expect(messagesOf(page)).toEqual(['c', 'b', 'a']);
            expect(page).toMatchObject({ hasOlder: false, hasNewer: false });
        });

        it('returns the same pages going back to older entries and forward again', () => {
            write('2026-12-18', 'a', 'b', 'c');
            write('2026-12-19', 'd', 'e', 'f');

            const first = reader.read({ limit: 2 });
            const second = reader.read({ limit: 2, from: first.entries[1].position });
            const third = reader.read({ limit: 2, from: second.entries[1].position });
            const back = reader.read({ limit: 2, from: third.entries[0].position, direction: 'newer' });
            const start = reader.read({ limit: 2, from: back.entries[0].position, direction: 'newer' });

            expect([first, second, third].map(messagesOf)).toEqual([
                ['f', 'e'],
                ['d', 'c'],
                ['b', 'a'],
            ]);
            expect(second).toMatchObject({ hasOlder: true, hasNewer: true });
            expect(third).toMatchObject({ hasOlder: false, hasNewer: true });
            expect(back).toEqual(second);
            expect(start).toEqual(first);
        });

        it('does not shift the pages when new entries are written', () => {
            write('2026-12-19', 'a', 'b', 'c');
            const first = reader.read({ limit: 1 });
            write('2026-12-19', 'd');

            const second = reader.read({ limit: 1, from: first.entries[0].position });

            expect(messagesOf(first)).toEqual(['c']);
            expect(messagesOf(second)).toEqual(['b']);
        });

        it('returns only the chosen level, and counts only that level as older or newer', () => {
            write('2026-12-18', 'info 1', new Error('error 1'));
            write('2026-12-19', new Error('error 2'), 'info 2');

            const all = reader.read({ limit: 10, level: 'ERROR' });
            const newest = reader.read({ limit: 1, level: 'ERROR' });
            const oldest = reader.read({ limit: 1, level: 'ERROR', from: newest.entries[0].position });

            expect(messagesOf(all)).toEqual(['error 2', 'error 1']);
            expect(newest).toMatchObject({ hasOlder: true, hasNewer: false });
            expect(oldest).toMatchObject({ hasOlder: false, hasNewer: true });
        });

        it('returns everything saved with an entry', () => {
            write('2026-12-19', Object.assign(new Error('broken'), { stack: 'Error: broken\n    at bot.ts:1' }));
            const database = new DatabaseSync(fileOf('2026-12-19'));
            database.exec(`UPDATE logs SET timestamp = '2026-12-19 21:30:15'`);
            database.close();

            expect(reader.read({ limit: 1 }).entries).toEqual([
                {
                    position: { date: '2026-12-19', id: 1 },
                    timestamp: new Date('2026-12-19T21:30:15Z'),
                    level: 'ERROR',
                    message: 'broken',
                    stack: 'Error: broken\n    at bot.ts:1',
                    sessionId: 'session-1',
                    correlationId: 'interaction-1',
                },
            ]);
        });

        it('carries on past files that are deleted or cannot be read', () => {
            write('2026-12-17', 'a');
            writeFileSync(fileOf('2026-12-18'), 'not a database');
            write('2026-12-19', 'b', 'c');
            const { entries } = reader.read({ limit: 1 });
            rmSync(fileOf('2026-12-19'));

            const page = reader.read({ limit: 5, from: entries[0].position });

            expect(messagesOf(page)).toEqual(['a']);
            expect(console.warn).toHaveBeenCalledWith('Cannot read the log file 2026-12-18.db:', expect.any(Error));
        });

        it('ignores files that are not daily logs', () => {
            write('2026-12-19', 'a');
            writeFileSync(path.join(folder, '2026-12-19.log'), 'fallback');
            writeFileSync(path.join(folder, 'other.db'), 'other');

            expect(messagesOf(reader.read({ limit: 5 }))).toEqual(['a']);
            expect(console.warn).not.toHaveBeenCalled();
        });

        it('returns an empty page when there is no log folder', () => {
            const missing = new SqliteLogReader(path.join(folder, 'missing'));

            expect(missing.read({ limit: 5 })).toEqual({ entries: [], hasOlder: false, hasNewer: false });
        });
    });

    describe('readEntry', () => {
        it('returns the entry at a position', () => {
            write('2026-12-18', 'a', 'b');
            write('2026-12-19', 'c');

            expect(reader.readEntry({ date: '2026-12-18', id: 2 })).toMatchObject({ message: 'b' });
        });

        it.each([
            ['the row does not exist', { date: '2026-12-19', id: 9 }],
            ['the file does not exist', { date: '2026-12-01', id: 1 }],
            ['the date is a path', { date: '../2026-12-19', id: 1 }],
        ])('returns nothing if %s', (_reason, position) => {
            write('2026-12-19', 'a');

            expect(reader.readEntry(position)).toBeUndefined();
            expect(console.warn).not.toHaveBeenCalled();
        });
    });
});
