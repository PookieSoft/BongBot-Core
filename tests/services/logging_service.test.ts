import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Logger } from '../../src/helpers/interfaces.js';

const mockRuntimeLoggerInstance: Logger = {
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
    close: vi.fn(),
};

const mockFileLoggerInstance: Logger = {
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
    close: vi.fn(),
};

const MockRuntimeLogger = vi.fn(function () {
    return mockRuntimeLoggerInstance;
});
const MockFileLogger = vi.fn(function () {
    return mockFileLoggerInstance;
});

// Mock the self-reference that logging_service.ts imports.
// vi.config.ts routes this to src/loggers/node_runtime_logger for tests
vi.doMock('@pookiesoft/bongbot-core/runtime-logger', () => ({
    default: MockRuntimeLogger,
}));

vi.doMock('../../src/loggers/file_logger.js', () => ({
    default: MockFileLogger,
}));

describe('LoggingService', () => {
    let LOGGER: typeof import('../../src/services/logging_service.js').default;
    let originalDefaultLogger: string | undefined;

    beforeEach(async () => {
        vi.clearAllMocks();
        originalDefaultLogger = process.env.DEFAULT_LOGGER;
        delete process.env.DEFAULT_LOGGER;

        vi.resetModules();

        const module = await import('../../src/services/logging_service.js');
        LOGGER = module.default;
    });

    afterEach(() => {
        if (originalDefaultLogger) {
            process.env.DEFAULT_LOGGER = originalDefaultLogger;
        } else {
            delete process.env.DEFAULT_LOGGER;
        }
        LOGGER.closeAll();
    });

    describe('default getter', () => {
        it('should return the default runtime logger when DEFAULT_LOGGER is not set', () => {
            const logger = LOGGER.default;
            expect(logger).toBe(mockRuntimeLoggerInstance);
        });

        it('should return the file logger when DEFAULT_LOGGER is set to "file"', async () => {
            process.env.DEFAULT_LOGGER = 'file';
            vi.resetModules();
            const module = await import('../../src/services/logging_service.js');
            const logger = module.default.default;
            expect(logger).toBe(mockFileLoggerInstance);
        });

        it('should return the default logger when DEFAULT_LOGGER is set to "default"', async () => {
            process.env.DEFAULT_LOGGER = 'default';
            vi.resetModules();
            const module = await import('../../src/services/logging_service.js');
            const logger = module.default.default;
            expect(logger).toBe(mockRuntimeLoggerInstance);
        });

        it('should fall back to the default logger and warn when DEFAULT_LOGGER is unknown', async () => {
            const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
            process.env.DEFAULT_LOGGER = 'bunn';
            vi.resetModules();
            const module = await import('../../src/services/logging_service.js');
            const logger = module.default.default;
            expect(logger).toBe(mockRuntimeLoggerInstance);
            expect(consoleWarnSpy).toHaveBeenCalledWith('Logger "bunn" is not found, switching to "default".');
            consoleWarnSpy.mockRestore();
        });

        it('should return the same logger instance on subsequent calls', () => {
            const logger1 = LOGGER.default;
            const logger2 = LOGGER.default;
            expect(logger1).toBe(logger2);
            expect(MockRuntimeLogger).toHaveBeenCalledTimes(1);
        });

        it('should warn when requesting node logger in simulated Bun runtime', async () => {
            const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
            // Set globalThis.Bun before resetting modules so the new module sees it
            (globalThis as any).Bun = {};
            process.env.DEFAULT_LOGGER = 'node';
            vi.resetModules();
            const module = await import('../../src/services/logging_service.js');
            // Register a 'node' logger
            const mockNodeLogger = vi.fn(function () {
                return mockFileLoggerInstance;
            });
            module.default.register('node', mockNodeLogger);
            // Request the Node logger in "Bun" runtime - should be incompatible
            const logger = module.default.default;
            // Verify the logger was not instantiated (fallback to default instead)
            expect(mockNodeLogger).not.toHaveBeenCalled();
            expect(consoleWarnSpy).toHaveBeenCalledWith(
                'Logger "node" is runtime incompatible, switching to "default".'
            );
            // Clean up
            delete (globalThis as any).Bun;
            consoleWarnSpy.mockRestore();
        });
    });

    describe('when a logger cannot start', () => {
        const failToStart = function () {
            throw new Error('unable to open database file');
        };

        beforeEach(() => {
            vi.spyOn(console, 'warn').mockReturnValue();
            vi.spyOn(console, 'error').mockReturnValue();
        });
        afterEach(() => vi.restoreAllMocks());

        it.each([
            ['default', MockRuntimeLogger],
            ['file', MockFileLogger],
        ])('should warn once and log to the console instead of the %s logger', (name, MockLogger) => {
            process.env.DEFAULT_LOGGER = name;
            MockLogger.mockImplementationOnce(failToStart);
            const error = new Error('something broke');

            LOGGER.default.error(error);
            LOGGER.default.error(error);

            expect(console.warn).toHaveBeenCalledExactlyOnceWith(
                `Logger "${name}" could not start (unable to open database file), logging to the console instead.`
            );
            expect(console.error).toHaveBeenCalledTimes(2);
            expect(console.error).toHaveBeenLastCalledWith(expect.any(String), error);
        });
    });

    describe('log method', () => {
        it('should call error method when passed an Error instance', async () => {
            const testError = new Error('Test error message');
            await LOGGER.log(testError);
            expect(mockRuntimeLoggerInstance.error).toHaveBeenCalledWith(testError);
        });

        it('should call debug method when passed a string', async () => {
            await LOGGER.log('Test debug message');
            expect(mockRuntimeLoggerInstance.debug).toHaveBeenCalledWith('Test debug message');
        });

        it('should stringify and call debug method when passed an object', async () => {
            const testObj = { key: 'value', num: 123 };
            await LOGGER.log(testObj);
            expect(mockRuntimeLoggerInstance.debug).toHaveBeenCalledWith(JSON.stringify(testObj));
        });

        it('should stringify and call debug method when passed an array', async () => {
            const testArray = [1, 2, 3];
            await LOGGER.log(testArray);
            expect(mockRuntimeLoggerInstance.debug).toHaveBeenCalledWith(JSON.stringify(testArray));
        });

        it('should stringify and call debug method when passed a number', async () => {
            await LOGGER.log(42);
            expect(mockRuntimeLoggerInstance.debug).toHaveBeenCalledWith('42');
        });
    });

    describe('when a logger fails to write', () => {
        it('should report the failure instead of rejecting, as callers do not await log', async () => {
            const consoleError = vi.spyOn(console, 'error').mockReturnValue();
            const failure = new Error('disk full');
            vi.mocked(mockRuntimeLoggerInstance.debug).mockImplementationOnce(() => {
                throw failure;
            });

            await expect(LOGGER.log('a message')).resolves.toBeUndefined();

            expect(consoleError).toHaveBeenCalledExactlyOnceWith('Failed to log:', failure, 'a message');
            consoleError.mockRestore();
        });
    });

    describe('LoggerService singleton', () => {
        it('should reuse existing file logger connection', async () => {
            process.env.DEFAULT_LOGGER = 'file';
            vi.resetModules();
            const module = await import('../../src/services/logging_service.js');
            const logger1 = module.default.default;
            const logger2 = module.default.default;
            expect(logger1).toBe(logger2);
        });

        it('should create separate instances for default and file loggers', async () => {
            vi.resetModules();
            const module = await import('../../src/services/logging_service.js');

            delete process.env.DEFAULT_LOGGER;
            const defaultLogger = module.default.default;

            process.env.DEFAULT_LOGGER = 'file';
            const fileLogger = module.default.default;

            expect(defaultLogger).not.toBe(fileLogger);
        });
    });

    describe('closeAll method', () => {
        it('should close all logger connections', async () => {
            vi.resetModules();
            const module = await import('../../src/services/logging_service.js');

            // Access both loggers to create connections
            delete process.env.DEFAULT_LOGGER;
            module.default.default;

            process.env.DEFAULT_LOGGER = 'file';
            module.default.default;

            // Close all connections
            module.default.closeAll();

            expect(mockRuntimeLoggerInstance.close).toHaveBeenCalled();
            expect(mockFileLoggerInstance.close).toHaveBeenCalled();
        });

        it('should handle loggers without close method', async () => {
            vi.resetModules();

            // Create a logger without a close method
            const loggerWithoutClose: Logger = {
                info: vi.fn(),
                debug: vi.fn(),
                error: vi.fn(),
            };
            MockRuntimeLogger.mockImplementationOnce(function () {
                return loggerWithoutClose;
            });

            const module = await import('../../src/services/logging_service.js');
            delete process.env.DEFAULT_LOGGER;
            module.default.default;

            // Should not throw when close is undefined
            expect(() => module.default.closeAll()).not.toThrow();
        });

        it('should clear connections after closeAll', async () => {
            vi.resetModules();
            const module = await import('../../src/services/logging_service.js');

            delete process.env.DEFAULT_LOGGER;
            module.default.default;
            module.default.closeAll();

            // Reset mock to track new instantiation
            MockRuntimeLogger.mockClear();

            // Getting logger again should create a new instance
            module.default.default;
            expect(MockRuntimeLogger).toHaveBeenCalledTimes(1);
        });
    });

    describe('register method', () => {
        it('should register a custom logger and make it accessible within the same module instance', async () => {
            vi.resetModules();
            const module = await import('../../src/services/logging_service.js');

            const customLoggerInstance: Logger = {
                info: vi.fn(),
                debug: vi.fn(),
                error: vi.fn(),
                close: vi.fn(),
            };
            const CustomLogger = vi.fn(function () {
                return customLoggerInstance;
            });

            module.default.register('custom', CustomLogger);
            process.env.DEFAULT_LOGGER = 'custom';

            // Don't reset modules - just access the logger from the same instance
            const logger = module.default.default;

            expect(logger).toBe(customLoggerInstance);
        });
    });
});
