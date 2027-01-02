import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupStandardTestEnvironment, server } from '../utils/testSetup.js';
import type { ExtendedClient } from '../../src/extended_client.js';
import type { GithubInfo } from '../../src/helpers/interfaces.js';

// Setup MSW server and standard test cleanup
setupStandardTestEnvironment();

// Create mock EmbedBuilder class
class MockEmbed {
    data: {
        title: string | null;
        color: string | null;
        thumbnail: { url: string | null } | null;
        description: string | null;
        fields: Array<{ name: string; value: string; inline: boolean }>;
        footer: { text: string; iconURL?: string | undefined } | null;
        timestamp: string | null;
    };

    constructor() {
        this.data = {
            title: null,
            color: null,
            thumbnail: null,
            description: null,
            fields: [],
            footer: null,
            timestamp: null,
        };
    }

    setTitle(title: string) {
        this.data.title = title;
        return this;
    }

    setColor(color: string) {
        this.data.color = color;
        return this;
    }

    setThumbnail(url: string | null) {
        this.data.thumbnail = { url };
        return this;
    }

    setDescription(desc: string) {
        this.data.description = desc;
        return this;
    }

    addFields(...fields: Array<{ name: string; value: string; inline: boolean }>) {
        this.data.fields.push(...fields);
        return this;
    }

    setFooter(footer: { text: string; iconURL?: string | undefined }) {
        this.data.footer = footer;
        return this;
    }

    setTimestamp() {
        this.data.timestamp = new Date().toISOString();
        return this;
    }
}

const mockEmbedBuilder = vi.fn().mockImplementation(function () {
    return new MockEmbed();
});

// Mock discord.js EmbedBuilder and Colors
vi.doMock('discord.js', () => ({
    EmbedBuilder: mockEmbedBuilder,
    Colors: {
        Purple: '#800080',
    },
}));

// Import after mocks are set up
const infoCard = await import('../../src/helpers/info_card.js');

const mockDeploymentInfo: GithubInfo = {
    repoUrl: 'https://github.com/Mirasii/BongBot',
    owner: 'Mirasii',
    repo: 'BongBot',
    branchName: 'main',
    commitUrl: 'https://github.com/Mirasii/BongBot/commit/abc1234',
    shortHash: 'abc1234',
    commitMessage: 'Test commit',
    tag: 'v1.0.0',
};

const createMockBot = (overrides?: Partial<{ deploymentInfo: GithubInfo; user: any }>): ExtendedClient =>
    ({
        user: {
            displayAvatarURL: vi.fn(() => 'http://example.com/bot_avatar.jpg'),
        },
        deploymentInfo: mockDeploymentInfo,
        ...overrides,
    }) as unknown as ExtendedClient;

describe('infoCard helper', () => {
    beforeEach(() => {
        mockEmbedBuilder.mockClear();
        vi.clearAllMocks();
    });

    test('generateCard should return a well-formed info card on successful API calls', async () => {
        process.env.BRANCH = 'main';
        process.env.ENV = 'prod';

        const card = await infoCard.generateCard(createMockBot());

        expect(card).toBeDefined();
        expect(card.data.title).toBeDefined();
        expect(card.data.color).toBeDefined();
        expect(card.data.fields).toBeInstanceOf(Array);
    });

    test('generateCard should handle GitHub API failure gracefully', async () => {
        process.env.BRANCH = 'dev';
        process.env.ENV = 'dev';

        // Mock failed GitHub API responses for both releases and branches
        server.use(
            http.get('https://api.github.com/repos/Mirasii/BongBot/releases/latest', () => {
                return new HttpResponse(null, { status: 500 });
            }),
            http.get('https://api.github.com/repos/Mirasii/BongBot/branches/dev', () => {
                return new HttpResponse(null, { status: 500 });
            })
        );

        const failedInfo = await infoCard.getRepoInfoFromAPI('Mirasii', 'BongBot');
        const card = await infoCard.generateCard(createMockBot({ deploymentInfo: failedInfo }));

        expect(card).toBeDefined();
        expect(card.data.title).toBeDefined();
        expect(card.data.color).toBeDefined();
        // Should show fallback values when API fails
        expect(card.data.description).toContain('N/A');
        expect(card.data.description).toContain('Could not fetch from API.');
        expect(card.data.fields).toBeInstanceOf(Array);
    });

    test('generateCard should handle branches API failure specifically', async () => {
        process.env.BRANCH = 'main';
        process.env.ENV = 'dev';

        // Mock successful releases but failed branches
        server.use(
            http.get('https://api.github.com/repos/Mirasii/BongBot/branches/main', () => {
                return new HttpResponse(null, { status: 404 });
            })
        );

        const failedInfo = await infoCard.getRepoInfoFromAPI('Mirasii', 'BongBot');
        const card = await infoCard.generateCard(createMockBot({ deploymentInfo: failedInfo }));

        expect(card).toBeDefined();
        expect(card.data.description).toContain('N/A');
        expect(card.data.description).toContain('Could not fetch from API.');
    });

    describe('when systemd has replaced the slashes in the branch name', () => {
        const REPO_URL = 'https://api.github.com/repos/Mirasii/BongBot';

        beforeEach(() => vi.stubEnv('BRANCH', 'fix-info-card'));
        afterEach(() => vi.unstubAllEnvs());

        test('finds the branch that it stands for', async () => {
            const commit = { sha: 'def5678901', commit: { message: 'Fix the card' } };
            mockBranches(HttpResponse.json([{ name: 'main' }, { name: 'fix/info-card' }]));
            server.use(http.get(`${REPO_URL}/branches/fix/info-card`, () => HttpResponse.json({ commit })));

            expect(await infoCard.getRepoInfoFromAPI('Mirasii', 'BongBot')).toMatchObject({
                branchName: 'fix/info-card',
                shortHash: 'def5678',
                commitMessage: 'Fix the card',
            });
        });

        test.each([
            ['no branch matches', () => HttpResponse.json([{ name: 'main' }])],
            ['the branches cannot be listed', () => new HttpResponse(null, { status: 500 })],
        ])('shows N/A when %s', async (_description, respond) => {
            mockBranches(respond());
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            expect(await infoCard.getRepoInfoFromAPI('Mirasii', 'BongBot')).toMatchObject({ branchName: 'N/A' });
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('Branches fetch failed: Not Found'));
        });

        function mockBranches(list: Response) {
            server.use(
                http.get(`${REPO_URL}/branches/fix-info-card`, () => new HttpResponse(null, { status: 404 })),
                http.get(`${REPO_URL}/branches`, () => list)
            );
        }
    });

    test('generateCard should handle missing bot avatar gracefully', async () => {
        const card = await infoCard.generateCard(
            createMockBot({
                user: { displayAvatarURL: vi.fn(() => null) },
            })
        );
        expect(card).toBeDefined();
        expect(card.data.thumbnail).toEqual({ url: null });
    });

    test('generateCard should include all required fields', async () => {
        const card = await infoCard.generateCard(createMockBot());

        expect(card.data.fields).toBeDefined();
        const requiredFields = ['Repository', 'Last Started', 'Node.js', 'Library'];
        for (const fieldName of requiredFields) {
            expect(card.data.fields?.some((f: { name: string }) => f.name.includes(fieldName))).toBe(true);
        }
    });

    test('uses fallback value when no Branch env var provided', async () => {
        const originalBranch = process.env.BRANCH;
        delete process.env.BRANCH;
        process.env.ENV = 'dev';

        const info = await infoCard.getRepoInfoFromAPI('Mirasii', 'BongBot');
        const card = await infoCard.generateCard(createMockBot({ deploymentInfo: info }));

        expect(card).toBeDefined();
        expect(card.data.description).toContain('main'); // Should use fallback 'main'
        expect(card.data.description).toContain('abc'); // Should use our mock data
        if (originalBranch !== undefined) process.env.BRANCH = originalBranch;
    });
});
