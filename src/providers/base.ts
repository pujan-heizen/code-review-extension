/**
 * Configuration options for AI providers.
 */
export interface ProviderConfig {
    apiKey: string;
    model: string;
    maxTokens: number;
    temperature: number;
    customEndpoint?: string;
}

/**
 * Result from an AI review request.
 */
export interface ReviewResult {
    success: boolean;
    content?: string;
    error?: string;
}

/**
 * Default timeout for API requests in milliseconds.
 */
const DEFAULT_TIMEOUT = 120000; // 2 minutes

/**
 * Abstract base class for AI providers.
 * All providers must implement the review method.
 */
export abstract class AIProvider {
    protected config: ProviderConfig;
    protected timeout: number;

    constructor(config: ProviderConfig, timeout: number = DEFAULT_TIMEOUT) {
        this.config = config;
        this.timeout = timeout;
    }

    /**
     * Sends the diff and prompt to the AI provider for review.
     * @param diff The git diff to review
     * @param systemPrompt The system prompt for the review
     * @returns ReviewResult with the AI's response or error
     */
    abstract review(diff: string, systemPrompt: string): Promise<ReviewResult>;

    /**
     * Returns the name of the provider.
     */
    abstract get name(): string;

    /**
     * Helper method to make HTTP requests with timeout support.
     * @param url The URL to request
     * @param options Fetch options
     * @param timeoutMs Optional custom timeout in milliseconds
     */
    protected async makeRequest(
        url: string,
        options: RequestInit,
        timeoutMs?: number
    ): Promise<Response> {
        const controller = new AbortController();
        const timeout = timeoutMs || this.timeout;
        
        const timeoutId = setTimeout(() => {
            controller.abort();
        }, timeout);

        try {
            const response = await fetch(url, {
                ...options,
                signal: controller.signal
            });
            return response;
        } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') {
                throw new Error(`Request timed out after ${timeout / 1000} seconds`);
            }
            throw error;
        } finally {
            clearTimeout(timeoutId);
        }
    }
}
