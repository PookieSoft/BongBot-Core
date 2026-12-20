import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Mock, MockInstance } from 'vitest';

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

describe('NodeLogger', () => {
    let NodeLogger: typeof import('../../src/loggers/node_logger.js').default;
    let mockDb: any;
    let mockRun: Mock;
    let mockPrepare: Mock;
    let consoleLogSpy: MockInstance<typeof console.log>;

    beforeEach(async () => {
        vi.clearAllMocks();

        // @ts-ignore
        mockRun = globalThis.__mockBetterSqliteRun;
        // @ts-ignore
        mockPrepare = globalThis.__mockBetterSqlitePrepare;
        // @ts-ignore
        mockDb = globalThis.__mockBetterSqliteDb;

        mockRun.mockReset();
        mockPrepare.mockReset();
        mockDb.exec.mockReset();
        mockDb.close.mockReset();
        mockPrepare.mockReturnValue({ run: mockRun });

        consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

        vi.resetModules();
        const module = await import('../../src/loggers/node_logger.js');
        NodeLogger = module.default;
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('constructor', () => {
        it('should open a database at a path named after the current date', () => {
            new NodeLogger();
            expect(mockDb.exec).toHaveBeenCalledWith(expect.stringContaining('CREATE TABLE IF NOT EXISTS logs'));
            expect(mockPrepare).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO logs'));
        });

        it('should log the initialization message to console', () => {
            new NodeLogger();
            expect(consoleLogSpy).toHaveBeenCalledWith(
                'Initializing NodeLogger with DB path:',
                expect.stringContaining(`${mockCurrentDateISO}.db`)
            );
        });
    });
});
