import { vi } from 'vitest';
import { MessageFlags, Colors } from 'discord.js';

// Mock functions
const mockLog = vi.fn();
const mockSetTitle = vi.fn<any>().mockReturnThis();
const mockSetColor = vi.fn<any>().mockReturnThis();
const mockToJSON = vi.fn<any>();
const mockConstructEmbedWithRandomFile = vi.fn<(description: string) => Promise<any>>();

// Setup mockToJSON to return dynamic values
mockToJSON.mockImplementation(() => ({
    mockEmbed: true,
    title: mockSetTitle.mock.calls[0]?.[0] || '',
    color: mockSetColor.mock.calls[0]?.[0] || null,
}));

const mockEmbedBuilder = vi.fn().mockImplementation(() => ({
    setTitle: mockSetTitle,
    setColor: mockSetColor,
    toJSON: mockToJSON,
}));

// Mock logging before import
vi.doMock('../../src/services/logging_service.js', () => ({
    default: {
        log: mockLog,
    },
}));

// Mock embed_builder before import
vi.doMock('../../src/helpers/embed_builder.js', () => ({
    default: mockEmbedBuilder,
}));

// Setup constructEmbedWithRandomFile mock
mockConstructEmbedWithRandomFile.mockImplementation(async () => ({
    embeds: [
        {
            mockEmbed: true,
            title: mockSetTitle.mock.calls[0]?.[0] || '',
            color: mockSetColor.mock.calls[0]?.[0] || null,
        },
    ],
    files: [{ name: 'mockFile.png' }],
}));

// Reconfigure mockEmbedBuilder to return the mock with constructEmbedWithRandomFile
mockEmbedBuilder.mockImplementation(function () {
    return {
        constructEmbedWithRandomFile: mockConstructEmbedWithRandomFile,
    };
});

// Import after mocking
const errorBuilder = await import('../../src/helpers/error_builder.js');

describe('errorBuilder helper', () => {
    // Create a mock embed instance that will be returned
    const createMockEmbedInstance = () => ({
        setTitle: mockSetTitle,
        setColor: mockSetColor,
        toJSON: mockToJSON,
    });

    beforeEach(() => {
        vi.clearAllMocks();
        // Mock console.error to prevent actual logging during tests
        vi.spyOn(console, 'error').mockImplementation(() => {});

        // Reset mock implementations
        mockSetTitle.mockClear().mockReturnThis();
        mockSetColor.mockClear().mockReturnThis();
        mockToJSON.mockClear();

        // Reset constructEmbedWithRandomFile
        mockConstructEmbedWithRandomFile.mockClear().mockImplementation(async () => ({
            embeds: [createMockEmbedInstance()],
            files: [{ name: 'mockFile.png' }],
        }));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test('buildError should correctly build an error embed with command name', async () => {
        const mockInteraction = { commandName: 'testCommand' };
        const mockError = new Error('Test Error Message');

        const result = await errorBuilder.buildError(mockInteraction as any, mockError);

        expect(mockLog).toHaveBeenCalledWith(mockError);
        expect(mockEmbedBuilder).toHaveBeenCalledTimes(1);
        expect(result).toEqual({
            embeds: [
                {
                    mockEmbed: true,
                    title: 'There was an error while executing the "testCommand" command.',
                    color: Colors.Red,
                },
            ],
            files: [{ name: 'mockFile.png' }],
            flags: MessageFlags.Ephemeral,
            isError: true,
        });
    });

    test('buildError should correctly build an error embed for unknown command', async () => {
        const mockInteraction = { commandName: undefined };
        const mockError = new Error('Test Error Message');

        const result = await errorBuilder.buildError(mockInteraction as any, mockError);

        expect(mockLog).toHaveBeenCalledWith(mockError);
        expect(mockEmbedBuilder).toHaveBeenCalledTimes(1);
        expect(result).toEqual({
            embeds: [
                {
                    mockEmbed: true,
                    title: 'There was an error while executing the "unknown" command.',
                    color: Colors.Red,
                },
            ],
            files: [{ name: 'mockFile.png' }],
            flags: MessageFlags.Ephemeral,
            isError: true,
        });
    });

    test('buildUnknownError should correctly build an error embed with default message', async () => {
        const mockError = new Error('Unexpected Error');

        const result = await errorBuilder.buildUnknownError(mockError);

        expect(mockLog).toHaveBeenCalledWith(mockError);
        expect(mockEmbedBuilder).toHaveBeenCalledTimes(1);
        expect(result).toEqual({
            embeds: [
                {
                    mockEmbed: true,
                    title: "Leave me alone! I'm not talking to you! (there was an unexpected error)",
                    color: Colors.Red,
                },
            ],
            files: [{ name: 'mockFile.png' }],
            flags: MessageFlags.Ephemeral,
            isError: true,
        });
    });

    test('sends no files when there is no image', async () => {
        mockConstructEmbedWithRandomFile.mockResolvedValue({ embeds: [createMockEmbedInstance()], files: [] });

        const result = await errorBuilder.buildUnknownError(new Error('Unexpected Error'));

        expect(result.files).toEqual([]);
    });

    test.each([
        ['an empty message', new Error('')],
        ['a blank message', new Error(' \n')],
        ['no message', 'a thrown string'],
        ['nothing at all', undefined],
    ])('shows a stand-in for an error with %s', async (_label, error) => {
        await errorBuilder.buildUnknownError(error);

        expect(mockConstructEmbedWithRandomFile).toHaveBeenCalledWith('No details were given.');
    });

    test.each([
        ['shows a message of 4,096 characters in full', 'x'.repeat(4096), 'x'.repeat(4096)],
        ['shortens a longer message to 4,096 characters', 'x'.repeat(4097), `${'x'.repeat(4095)}…`],
        ['shows a message that is not text', 42, '42'],
    ])('%s', async (_label, message, shown) => {
        await errorBuilder.buildUnknownError({ message });

        expect(mockConstructEmbedWithRandomFile).toHaveBeenCalledWith(shown);
    });
});
