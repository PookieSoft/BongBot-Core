import path from 'path';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Mock, MockInstance } from 'vitest';

let sourceMapSupportLoaded = false;
vi.doMock('source-map-support/register.js', () => {
    sourceMapSupportLoaded = true;
    return {};
});

const MOCK_CURRENT_DATE_ISO = '2024-01-15';

const mockRun = vi.fn();
const mockPrepare = vi.fn(() => ({ run: mockRun }));
const mockExec = vi.fn();
const mockClose = vi.fn();
const MockDatabaseSync: Mock = vi.fn(function () {
    return { prepare: mockPrepare, exec: mockExec, close: mockClose };
});

vi.doMock('node:sqlite', () => ({
    DatabaseSync: MockDatabaseSync,
}));

vi.doMock('../../src/helpers/utilities.js', () => ({
    default: {
        getCurrentDateISO: vi.fn(() => MOCK_CURRENT_DATE_ISO),
        formatLocalDateTime: vi.fn(),
    },
}));

vi.doMock('fs/promises', () => ({
    default: { access: vi.fn(), writeFile: vi.fn(), appendFile: vi.fn() },
    access: vi.fn(),
    writeFile: vi.fn(),
    appendFile: vi.fn(),
}));

describe('SqliteLogger database', () => {
    let SqliteLogger: typeof import('../../src/loggers/sqlite_logger.js').SqliteLogger;
    let consoleLogSpy: MockInstance<typeof console.log>;

    beforeEach(async () => {
        vi.clearAllMocks();
        consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

        vi.resetModules();
        const module = await import('../../src/loggers/sqlite_logger.js');
        SqliteLogger = module.SqliteLogger;
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('constructor', () => {
        it('should open a node:sqlite database at a path named after the current date', () => {
            new SqliteLogger();
            expect(MockDatabaseSync).toHaveBeenCalledWith(
                path.join(process.cwd(), 'logs', `${MOCK_CURRENT_DATE_ISO}.db`),
                { timeout: 5000 }
            );
        });

        it('should create the logs table and prepare the insert statement', () => {
            new SqliteLogger();
            expect(mockExec).toHaveBeenCalledWith(expect.stringContaining('CREATE TABLE IF NOT EXISTS logs'));
            expect(mockPrepare).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO logs'));
        });

        it('should log the initialization message to console', () => {
            new SqliteLogger();
            expect(consoleLogSpy).toHaveBeenCalledWith(
                'Initializing SqliteLogger with DB path:',
                expect.stringContaining(`${MOCK_CURRENT_DATE_ISO}.db`)
            );
        });
    });

    describe('logging', () => {
        it('should write log entries through the node:sqlite statement', () => {
            const logger = new SqliteLogger();
            vi.spyOn(console, 'info').mockImplementation(() => {});
            logger.info('hello');
            expect(mockRun).toHaveBeenCalledWith('hello', null, 'INFO', process.env.SESSION_ID, null);
        });

        it('should close the node:sqlite database', () => {
            const logger = new SqliteLogger();
            logger.close();
            expect(mockClose).toHaveBeenCalled();
        });
    });

    describe('module imports', () => {
        it('should not load source-map-support', () => {
            expect(sourceMapSupportLoaded).toBe(false);
        });
    });
});
