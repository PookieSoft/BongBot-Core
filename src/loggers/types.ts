export const LOG_LEVELS = ['ERROR', 'INFO', 'DEBUG'] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

/** Where an entry is stored: its file's date (YYYY-MM-DD) and its row ID in that file. */
export interface LogPosition {
    date: string;
    id: number;
}

export interface LogEntry {
    position: LogPosition;
    timestamp: Date;
    level: string;
    message: string;
    stack: string | null;
    sessionId: string;
    correlationId: string | null;
}

export interface LogQuery {
    /** The most entries to return. */
    limit: number;
    /** Only entries of this level. All levels by default. */
    level?: LogLevel;
    /** Start next to this entry, leaving it out. Starts at the newest entry by default. */
    from?: LogPosition;
    /** Which way to read from `from`. `'older'` by default. */
    direction?: 'older' | 'newer';
}

export interface LogPage {
    /** Newest first, whichever way they were read. */
    entries: LogEntry[];
    hasOlder: boolean;
    hasNewer: boolean;
}
