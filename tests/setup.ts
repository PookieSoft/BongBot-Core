import { server } from './mocks/server.js';
import { vi } from 'vitest';

vi.mock('fs', () => ({
    readFileSync: vi.fn(),
}));

beforeAll(() => server.listen({ onUnhandledFrame: 'bypass' }));
afterEach(() => server.resetHandlers());
afterAll(() => {
    server.close();
});
