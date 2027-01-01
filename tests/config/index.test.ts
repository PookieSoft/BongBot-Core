import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest';

describe('config/index.js', () => {
    let originalEnv: NodeJS.ProcessEnv;

    beforeEach(() => {
        // Save original process.env
        originalEnv = process.env;
        // Clear module cache to ensure a fresh import of config/index.js for each test
        vi.resetModules();
        // Mock process.env for each test
        process.env = { ...originalEnv }; // Create a shallow copy
    });

    afterEach(() => {
        // Restore original process.env
        process.env = originalEnv;
        vi.resetModules();
    });

    test.each([
        ['the DISCORD_API_KEY', 'mock_discord_key', 'mock_discord_key'],
        ['null without a DISCORD_API_KEY', '', null],
    ])('should hold only the settings every bot needs, with %s', async (_value, key, apikey) => {
        process.env.DISCORD_API_KEY = key;

        const { default: config } = await import('../../src/config/index.js');

        expect(config).toEqual({ discord: { apikey }, media: { file_root: './src/' } });
    });

    test('should use ./dist/ as file_root in production (when JEST_WORKER_ID is undefined)', async () => {
        // Save the current JEST_WORKER_ID
        const savedJestWorkerId = process.env.JEST_WORKER_ID;

        // Temporarily delete JEST_WORKER_ID to simulate production
        delete process.env.JEST_WORKER_ID;

        // Clear module cache to force re-import
        vi.resetModules();

        const { default: config } = await import('../../src/config/index.js');

        expect(config.media.file_root).toBe('./dist/');

        // Restore JEST_WORKER_ID
        if (savedJestWorkerId !== undefined) {
            process.env.JEST_WORKER_ID = savedJestWorkerId;
        }
    });
});

describe('validateRequiredConfig', () => {
    let originalEnv: NodeJS.ProcessEnv;

    beforeEach(() => {
        originalEnv = process.env;
        process.env = { ...originalEnv };
        vi.resetModules();
    });

    afterEach(() => {
        process.env = originalEnv;
        vi.resetModules();
    });

    test('should throw error when DISCORD_API_KEY is missing', async () => {
        delete process.env.DISCORD_API_KEY;

        const { validateRequiredConfig } = await import('../../src/config/index.js');

        expect(() => validateRequiredConfig()).toThrow('DISCORD_API_KEY is required');
    });

    test.each(['OPENAI', 'GOOGLEAI'])('should leave %s settings to the package that uses them', async (provider) => {
        process.env.DISCORD_API_KEY = 'test_key';
        process.env[`${provider}_ACTIVE`] = 'true';
        delete process.env[`${provider}_API_KEY`];

        const { validateRequiredConfig } = await import('../../src/config/index.js');

        expect(() => validateRequiredConfig()).not.toThrow();
    });

    test('getFilePath should return path joined with file_root', async () => {
        const { getFilePath } = await import('../../src/config/index.js');

        const result = getFilePath('images/logo.png');
        // In test environment JEST_WORKER_ID is set so file_root is './src/'
        expect(result).toBe('./src//images/logo.png');
    });
});
