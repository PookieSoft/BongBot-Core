import path from 'path';
import fsp from 'fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { Logger } from '../helpers/interfaces.js';
import { SQLITE_BUSY_TIMEOUT_MS } from '../helpers/open_sqlite_database.js';
import type { SqliteDatabase, SqliteStatement } from '../helpers/open_sqlite_database.js';
import Utilities from '../helpers/utilities.js';
import { SqliteLogReader } from './sqlite_log_reader.js';
import type { LogEntry, LogPage, LogPosition, LogQuery } from './types.js';
import { ChatInputCommandInteraction } from 'discord.js';

const CREATE_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        correlation_id TEXT,
        session_id TEXT NOT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        message TEXT NOT NULL,
        stack TEXT,
        level TEXT NOT NULL
    )
`;

const INSERT_SQL = `
    INSERT INTO logs (message, stack, level, session_id, correlation_id)
    VALUES (?, ?, ?, ?, ?)
`;

/**
 * @class SqliteLogger
 * SQLite-backed logger using the built-in `node:sqlite` module, which Node 24+ and Bun 1.4+ provide.
 * Logs are stored in the 'logs' directory with a database file named after the current UTC date (YYYY-MM-DD.db).
 * The first write of a new day starts a new file, so each one holds a single day.
 * If database logging fails, it falls back to a legacy file-based logging mechanism.
 */
export class SqliteLogger implements Logger {
    private current: LogFile;

    /**
     * @param openDatabase Opens the database for a date (YYYY-MM-DD).
     * @param reader       Reads the same files back.
     */
    constructor(
        private readonly openDatabase: (date: string) => SqliteDatabase = openLogDatabase,
        private readonly reader = new SqliteLogReader(getLogsFolder())
    ) {
        this.current = this.openFile(Utilities.getCurrentDateISO());
    }

    info(message: string, stack?: string, interaction?: ChatInputCommandInteraction): void {
        this.log(message, stack, 'INFO', interaction?.id);
        console.info(`${Utilities.formatLocalDateTime()} | ${message}`);
    }

    debug(message: string, stack?: string, interaction?: ChatInputCommandInteraction): void {
        this.log(message, stack, 'DEBUG', interaction?.id);
        console.debug(`${Utilities.formatLocalDateTime()} | ${message}`);
    }

    error(error: Error, interaction?: ChatInputCommandInteraction): void {
        this.log(`${error.message || error}`, error.stack, 'ERROR', interaction?.id);
        console.error(`${Utilities.formatLocalDateTime()} | An Error Occurred - check logs for details.`);
    }

    read(query: LogQuery): LogPage {
        return this.reader.read(query);
    }

    readEntry(position: LogPosition): LogEntry | undefined {
        return this.reader.readEntry(position);
    }

    close(): void {
        this.current.database.close();
    }

    private log(message: string, stack: string | undefined, level: string, interaction_id?: string): void {
        this.rotate();
        try {
            this.current.insert.run(message, stack || null, level, process.env.SESSION_ID!, interaction_id || null);
        } catch (err) {
            console.error('Failed to log to DB:', err, 'falling back to legacy file logger');
            this.logLegacy(message, stack).catch((error) => {
                console.error('Failed to log to legacy file:', error);
            });
        }
    }

    /** Moves to a new file on the first write of each day (UTC). */
    private rotate(): void {
        const date = Utilities.getCurrentDateISO();
        const previous = this.current;
        if (date === previous.date) return;
        try {
            this.current = this.openFile(date);
            previous.database.close();
        } catch (error) {
            console.error(`Cannot rotate the log database, still writing to ${this.current.date}.db:`, error);
        }
    }

    private openFile(date: string): LogFile {
        const database = this.openDatabase(date);
        try {
            database.exec(CREATE_TABLE_SQL);
            return { date, database, insert: database.prepare(INSERT_SQL) };
        } catch (error) {
            database.close();
            throw error;
        }
    }

    private async logLegacy(message: string, stack: string | undefined): Promise<void> {
        const logFile = path.join(getLogsFolder(), `${Utilities.getCurrentDateISO()}.log`);
        if (
            !(await fsp
                .access(logFile)
                .then(() => true)
                .catch(() => false))
        ) {
            await fsp.writeFile(logFile, 'Logger Initialised\n\n');
        }
        fsp.appendFile(
            logFile,
            `${Utilities.formatLocalDateTime()} | ${message}\n${stack ? stack + '\n' : ''}\n`
        ).catch((err) => {
            console.error('Failed to append to log file:', err);
        });
    }
}

function getLogsFolder(): string {
    return path.join(process.cwd(), 'logs');
}

function openLogDatabase(date: string): SqliteDatabase {
    const dbPath = path.join(getLogsFolder(), `${date}.db`);
    console.log('Initializing SqliteLogger with DB path:', dbPath);
    return new DatabaseSync(dbPath, { timeout: SQLITE_BUSY_TIMEOUT_MS });
}

interface LogFile {
    date: string;
    database: SqliteDatabase;
    insert: SqliteStatement;
}
