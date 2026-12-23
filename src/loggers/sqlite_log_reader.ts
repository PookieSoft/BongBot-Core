import { readdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SQLITE_BUSY_TIMEOUT_MS } from '../helpers/open_sqlite_database.js';
import type { LogEntry, LogLevel, LogPage, LogPosition, LogQuery } from './types.js';

const LOG_FILE_NAME = /^\d{4}-\d{2}-\d{2}\.db$/;

const COLUMNS = 'id, timestamp, level, message, stack, session_id, correlation_id';
const SELECT_ENTRY_SQL = `SELECT ${COLUMNS} FROM logs WHERE id = ?`;
const SELECT_OLDER_SQL = `
    SELECT ${COLUMNS} FROM logs
    WHERE id < ? AND level = coalesce(?, level)
    ORDER BY id DESC LIMIT ?
`;
const SELECT_NEWER_SQL = `
    SELECT ${COLUMNS} FROM logs
    WHERE id > ? AND level = coalesce(?, level)
    ORDER BY id LIMIT ?
`;

/**
 * Reads back what `SqliteLogger` wrote, across its daily files. Files are opened read-only and closed
 * after each read. A file that cannot be read is skipped with a warning.
 */
export class SqliteLogReader {
    constructor(private readonly folder: string) {}

    read({ limit, level, from, direction = 'older' }: LogQuery): LogPage {
        const isOlder = direction === 'older';
        const found = isOlder ? this.findOlder(limit, level, from) : this.findNewer(limit, level, from);
        const entries = isOlder ? found : found.reverse();
        return {
            entries,
            hasOlder: entries.length > 0 && this.findOlder(1, level, entries.at(-1)!.position).length > 0,
            hasNewer: entries.length > 0 && this.findNewer(1, level, entries[0].position).length > 0,
        };
    }

    readEntry({ date, id }: LogPosition): LogEntry | undefined {
        if (!this.listDates().includes(date)) return undefined;
        return this.select(date, SELECT_ENTRY_SQL, id)[0];
    }

    /** newest first */
    private findOlder(limit: number, level?: LogLevel, from?: LogPosition): LogEntry[] {
        const dates = this.listDates()
            .filter((date) => !from || date <= from.date)
            .reverse();
        return this.collect(dates, limit, (date, remaining) => {
            const before = date === from?.date ? from.id : Number.MAX_SAFE_INTEGER;
            return this.select(date, SELECT_OLDER_SQL, before, level ?? null, remaining);
        });
    }

    /** oldest first */
    private findNewer(limit: number, level?: LogLevel, from?: LogPosition): LogEntry[] {
        const dates = this.listDates().filter((date) => !from || date >= from.date);
        return this.collect(dates, limit, (date, remaining) => {
            const after = date === from?.date ? from.id : 0;
            return this.select(date, SELECT_NEWER_SQL, after, level ?? null, remaining);
        });
    }

    private collect(dates: string[], limit: number, selectFrom: (date: string, remaining: number) => LogEntry[]) {
        const entries: LogEntry[] = [];
        for (const date of dates) {
            if (entries.length === limit) break;
            entries.push(...selectFrom(date, limit - entries.length));
        }
        return entries;
    }

    /** oldest first */
    private listDates(): string[] {
        try {
            return readdirSync(this.folder)
                .filter((name) => LOG_FILE_NAME.test(name))
                .map((name) => name.slice(0, -'.db'.length))
                .sort();
        } catch {
            return [];
        }
    }

    private select(date: string, sql: string, ...params: (string | number | null)[]): LogEntry[] {
        let database: DatabaseSync | undefined;
        try {
            database = new DatabaseSync(path.join(this.folder, `${date}.db`), {
                readOnly: true,
                timeout: SQLITE_BUSY_TIMEOUT_MS,
            });
            const rows = database.prepare(sql).all(...params) as unknown as LogRow[];
            return rows.map((row) => toEntry(date, row));
        } catch (error) {
            console.warn(`Cannot read the log file ${date}.db:`, error);
            return [];
        } finally {
            database?.close();
        }
    }
}

function toEntry(date: string, row: LogRow): LogEntry {
    return {
        position: { date, id: row.id },
        // SQLite saves UTC as "YYYY-MM-DD HH:MM:SS"
        timestamp: new Date(`${row.timestamp.replace(' ', 'T')}Z`),
        level: row.level,
        message: row.message,
        stack: row.stack,
        sessionId: row.session_id,
        correlationId: row.correlation_id,
    };
}

interface LogRow {
    id: number;
    timestamp: string;
    level: string;
    message: string;
    stack: string | null;
    session_id: string;
    correlation_id: string | null;
}
