import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** `node:sqlite` does not wait by default, so a write would fail at once if another program held the lock. */
export const SQLITE_BUSY_TIMEOUT_MS = 5_000;

/**
 * Opens a SQLite database with the built-in `node:sqlite`, which Node 24+ and Bun 1.4+ provide.
 * Creates the file and its parent folders if they are missing. Tables are left to the caller.
 *
 * @throws {Error} Naming the path, with the original error as its `cause`.
 *
 * @example
 * ```ts
 * import { openSqliteDatabase } from '@pookiesoft/bongbot-core';
 * const database = openSqliteDatabase('./data/bot.db');
 * ```
 */
export function openSqliteDatabase(databasePath: string): SqliteDatabase {
    try {
        mkdirSync(path.dirname(databasePath), { recursive: true });
        return new DatabaseSync(databasePath, { timeout: SQLITE_BUSY_TIMEOUT_MS });
    } catch (error) {
        throw new Error(`Cannot open the database at "${databasePath}": ${(error as Error).message}`, { cause: error });
    }
}

export type SqliteValue = string | number | bigint | null | Uint8Array;

export interface SqliteStatement {
    run(...params: SqliteValue[]): unknown;
    get(...params: SqliteValue[]): unknown;
    all(...params: SqliteValue[]): unknown[];
}

export interface SqliteDatabase {
    exec(sql: string): void;
    prepare(sql: string): SqliteStatement;
    close(): void;
}
