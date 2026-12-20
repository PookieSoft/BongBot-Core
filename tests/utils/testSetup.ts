/**
 * @fileoverview MSW server setup utilities to eliminate duplication
 */
import { server } from '../mocks/server.js';
import { vi } from 'vitest';

/**
 * Standard MSW setup for tests that use HTTP mocking
 * Should be called in describe block of tests that need MSW
 */

/**
 * Standard mock cleanup for tests
 * Includes console mock cleanup and vi mock restoration
 */
const setupMockCleanup = () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });
};

/**
 * Combined setup for tests that need both MSW and mock cleanup
 */
const setupStandardTestEnvironment = () => {
    setupMockCleanup();
};

export { setupStandardTestEnvironment, setupMockCleanup, server };
