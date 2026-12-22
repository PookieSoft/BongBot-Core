import { Logger } from '../helpers/interfaces.js';
import ConsoleLogger from '../loggers/console_logger.js';
import FileLogger from '../loggers/file_logger.js';
import { SqliteLogger } from '../loggers/sqlite_logger.js';

/**
 * Central logging surface used by BongBot and its dependents.
 *
 * Access a logger via `LOGGER.default` (which picks the right underlying
 * implementation based on env), or call the legacy `LOGGER.log(...)` shim
 * while migrating older code.
 *
 * @example
 * ```ts
 * import { LOGGER } from 'bongbot-core';
 * LOGGER.default.info('hello world');
 * ```
 */

export default {
    /**
     * The active `Logger` implementation, resolved via the `DEFAULT_LOGGER`
     * env var against the registry in {@link LoggerService}. Built-in keys:
     * - `default` — {@link SqliteLogger}, used on both Node and Bun.
     * - `file` — {@link FileLogger}, useful for local dev.
     *
     * If the logger cannot start, usually because there is no `logs` directory,
     * this warns once and returns a {@link ConsoleLogger}.
     */
    get default(): Logger {
        return LoggerService.getInstance().getLogger(process.env.DEFAULT_LOGGER || 'default');
    },
    /**
     * Legacy log shim — prefer `LOGGER.default.info/debug/error` in new code.
     *
     * Routes the supplied value to the active logger:
     * - `Error` instances are logged via `logger.error`
     * - strings are logged at debug level as-is
     * - everything else is `JSON.stringify`ed and logged at debug level
     *
     * Never rejects, so it is safe to call without awaiting it. If logging
     * fails, the failure and the value go to the console.
     *
     * @param error Any value to log.
     */
    async log(error: any) {
        try {
            const logger = this.default;
            if (error instanceof Error) {
                logger.error(error);
                return;
            }
            logger.debug(typeof error === 'string' ? error : JSON.stringify(error));
        } catch (failure) {
            console.error('Failed to log:', failure, error);
        }
    },
    /**
     * Registers a custom logger implementation under `name`, making it
     * selectable via the `DEFAULT_LOGGER` env var or a future `register` call.
     * Registering under an existing key replaces that entry.
     *
     * @example
     * ```ts
     * import { LOGGER } from 'bongbot-core';
     * LOGGER.register('my-logger', MyLogger);
     * process.env.DEFAULT_LOGGER = 'my-logger';
     * LOGGER.default.info('using custom logger');
     * ```
     *
     * @param name    The key used to select this logger.
     * @param LoggerClass  A zero-argument constructor that produces a {@link Logger}.
     */
    register(name: string, LoggerClass: new () => Logger) {
        LoggerService.getInstance().register(name, LoggerClass);
    },
    /**
     * Closes every cached logger connection. Call this during graceful
     * shutdown or between test cases to release SQLite handles and file
     * descriptors.
     */
    closeAll() {
        LoggerService.getInstance().closeAll();
    },
};

class LoggerService {
    private static instance: LoggerService;
    private connections: Map<string, Logger> = new Map();

    private loggerMapping: { [key: string]: new () => Logger } = {};

    private constructor() {
        this.register('default', SqliteLogger);
        this.register('file', FileLogger);
    }

    static getInstance(): LoggerService {
        if (!LoggerService.instance) {
            LoggerService.instance = new LoggerService();
        }
        return LoggerService.instance;
    }

    getLogger(name: string): Logger {
        let targetName = name;
        if (!this.loggerMapping[targetName]) {
            console.warn(`Logger "${targetName}" is not found, switching to "default".`);
            targetName = 'default';
        }
        if (!this.connections.has(targetName)) {
            this.connections.set(targetName, this.createLogger(targetName));
        }

        return this.connections.get(targetName)!;
    }

    private createLogger(name: string): Logger {
        try {
            return new this.loggerMapping[name]();
        } catch (error) {
            console.warn(
                `Logger "${name}" could not start (${(error as Error).message}), logging to the console instead.`
            );
            return new ConsoleLogger();
        }
    }

    register(name: string, LoggerClass: new () => Logger): void {
        this.loggerMapping[name] = LoggerClass;
    }

    closeAll(): void {
        for (const logger of this.connections.values()) {
            logger.close?.();
        }
        this.connections.clear();
    }
}
