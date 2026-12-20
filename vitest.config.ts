import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        alias: {
            '@pookiesoft/bongbot-core/runtime-logger': fileURLToPath(
                new URL('./src/loggers/node_logger.ts', import.meta.url)
            ),
            'bun:sqlite': fileURLToPath(new URL('./tests/mocks/bun-sqlite.ts', import.meta.url)),
        },
    },
    test: {
        environment: 'node',
        globals: true,
        silent: true,
        passWithNoTests: true,
        setupFiles: ['./tests/setup.ts'],
        // src/config/index.ts picks `./src/` over `./dist/` as the media root when JEST_WORKER_ID is set.
        // Vitest does not set it, so set it here to keep this migration to test tooling only.
        env: { JEST_WORKER_ID: '1' },
        coverage: {
            provider: 'v8',
            include: ['src/**/*.ts'],
            reporter: ['text', 'text-summary', 'json', 'json-summary', 'lcov'],
            reportsDirectory: 'coverage',
        },
        reporters: ['default', 'junit', 'json'],
        outputFile: { junit: 'test-results/junit.xml', json: 'report.json' },
    },
});
