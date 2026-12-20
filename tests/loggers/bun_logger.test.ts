import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { MockInstance } from 'vitest';

let sourceMapSupportLoaded = false;
vi.doMock('source-map-support/register.js', () => {
    sourceMapSupportLoaded = true;
    return {};
});

const mockCurrentDateISO = '2024-01-15';

vi.doMock('../../src/helpers/utilities.js', () => ({
    default: {
        getCurrentDateISO: vi.fn(() => mockCurrentDateISO),
        formatLocalDateTime: vi.fn(),
    },
}));

vi.doMock('fs/promises', () => ({
    default: { access: vi.fn(), writeFile: vi.fn(), appendFile: vi.fn() },
    access: vi.fn(),
    writeFile: vi.fn(),
    appendFile: vi.fn(),
}));

const mockBunRun = vi.fn();
const mockBunPrepare = vi.fn(() => ({ run: mockBunRun }));
const mockBunExec = vi.fn();
const mockBunClose = vi.fn();
const MockBunDatabase = vi.fn(() => ({
    prepare: mockBunPrepare,
    exec: mockBunExec,
    close: mockBunClose,
}));

vi.doMock('bun:sqlite', () => ({
    Database: MockBunDatabase,
}));

describe('BunLogger', () => {
    let BunLogger: typeof import('../../src/loggers/bun_logger.js').default;
    let consoleLogSpy: MockInstance<typeof console.log>;

    beforeEach(async () => {
        vi.clearAllMocks();

        mockBunRun.mockReset();
        mockBunPrepare.mockReset();
        mockBunExec.mockReset();
        mockBunClose.mockReset();
        MockBunDatabase.mockReset();

        mockBunPrepare.mockReturnValue({ run: mockBunRun });
        MockBunDatabase.mockImplementation(function () {
            return {
                prepare: mockBunPrepare,
                exec: mockBunExec,
                close: mockBunClose,
            };
        });

        consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

        vi.resetModules();
        const module = await import('../../src/loggers/bun_logger.js');
        BunLogger = module.default;
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('constructor', () => {
        it('should load bun:sqlite and create database with correct path', () => {
            new BunLogger();
            expect(MockBunDatabase).toHaveBeenCalledWith(expect.stringContaining(`${mockCurrentDateISO}.db`));
        });

        it('should initialize the database schema and prepared statement', () => {
            new BunLogger();
            expect(mockBunExec).toHaveBeenCalledWith(expect.stringContaining('CREATE TABLE IF NOT EXISTS logs'));
            expect(mockBunPrepare).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO logs'));
        });

        it('should log the initialization message to console', () => {
            new BunLogger();
            expect(consoleLogSpy).toHaveBeenCalledWith(
                'Initializing BunLogger with DB path:',
                expect.stringContaining(`${mockCurrentDateISO}.db`)
            );
        });
    });

    describe('module imports', () => {
        it('should not load source-map-support', () => {
            expect(sourceMapSupportLoaded).toBe(false);
        });
    });
});
