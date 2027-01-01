/**
 * Central runtime configuration object for BongBot.
 *
 * Values are resolved from environment variables at module load time with safe
 * defaults where appropriate. Import as the default export to read any setting,
 * e.g. `import config from 'bongbot-core'`.
 *
 * @property discord.apikey              Discord bot token (from `DISCORD_API_KEY`).
 * @property media.file_root             Root directory for static media. Resolves to `./src/` under Jest and `./dist/` in production.
 */
const config = {
    discord: {
        apikey: process.env.DISCORD_API_KEY || null,
    },
    media: {
        file_root: process.env.JEST_WORKER_ID !== undefined ? './src/' : './dist/',
    },
};

/**
 * Validates that required environment variables are set.
 * Throws an error with helpful message if any required variables are missing.
 * Call this early in application startup to fail fast.
 *
 * @throws {Error} If any required environment variables are missing.
 */
export function validateRequiredConfig(): void {
    if (config.discord.apikey) return;
    throw new Error(
        'Missing required environment variables:\n  - DISCORD_API_KEY is required\n\n' +
            'Please set these in your .env file or environment.'
    );
}

export default config;

/**
 * Resolves a path relative to the configured media root (`config.media.file_root`).
 *
 * Use this when loading bundled assets (images, responses, etc.) so the same
 * code works both under Jest (reads from `./src/`) and in production builds
 * (reads from `./dist/`).
 *
 * @param resolved_path Path fragment relative to the media root. Leading slashes are not required.
 * @returns The fully-qualified path on disk.
 *
 * @example
 * ```ts
 * import { getFilePath } from 'bongbot-core';
 * const path = getFilePath('responses/greeting.gif');
 * ```
 */
export function getFilePath(resolved_path: string): string {
    return `${config.media.file_root}/${resolved_path}`;
}
