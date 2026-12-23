import path from 'path';
import { tmpdir } from 'os';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openSqliteDatabase } from '../../src/helpers/open_sqlite_database.js';

vi.unmock('fs');

describe('openSqliteDatabase', () => {
    let folder: string;

    beforeEach(() => {
        folder = mkdtempSync(path.join(tmpdir(), 'core-open-'));
    });

    afterEach(() => rmSync(folder, { recursive: true, force: true }));

    it('creates the database and its missing parent folders', () => {
        const databasePath = path.join(folder, 'nested', 'data', 'bot.db');

        openSqliteDatabase(databasePath).close();

        expect(existsSync(databasePath)).toBe(true);
    });

    it('keeps the data when the database is reopened', () => {
        const databasePath = path.join(folder, 'bot.db');
        const first = openSqliteDatabase(databasePath);
        first.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)');
        const insert = first.prepare('INSERT INTO notes (body) VALUES (?)');
        insert.run('one');
        insert.run('two');
        first.close();

        const second = openSqliteDatabase(databasePath);
        const select = second.prepare('SELECT body FROM notes WHERE id >= ? ORDER BY id');

        expect(select.get(2)).toEqual({ body: 'two' });
        expect(select.all(1)).toEqual([{ body: 'one' }, { body: 'two' }]);
        second.close();
    });

    it('waits up to 5 seconds for a database that another program has locked', () => {
        const database = openSqliteDatabase(path.join(folder, 'bot.db'));

        expect(database.prepare('PRAGMA busy_timeout').get()).toEqual({ timeout: 5000 });
        database.close();
    });

    it('names the path and keeps the cause when the database cannot be opened', () => {
        const blocker = path.join(folder, 'not-a-folder');
        writeFileSync(blocker, '');
        const databasePath = path.join(blocker, 'bot.db');

        expect(() => openSqliteDatabase(databasePath)).toThrow(
            expect.objectContaining({
                message: expect.stringContaining(`Cannot open the database at "${databasePath}"`),
                cause: expect.any(Error),
            })
        );
    });
});
