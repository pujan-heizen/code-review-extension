import { AIProvider, ProviderConfig, ReviewResult } from './base';

/**
 * Anthropic Claude API provider.
 * Uses the Messages API for chat-based interactions.
 */
export class AnthropicProvider extends AIProvider {
    private readonly defaultEndpoint = 'https://api.anthropic.com/v1/messages';

    constructor(config: ProviderConfig) {
        super(config);
    }

    get name(): string {
        return 'Anthropic';
    }

    async review(diff: string, systemPrompt: string): Promise<ReviewResult> {
        if (!this.config.apiKey) {
            return {
                success: false,
                error: 'Anthropic API key is not set. Please use "AI Code Review: Set API Key" command.'
            };
        }

        const endpoint = this.config.customEndpoint || this.defaultEndpoint;

        try {
            const response = await this.makeRequest(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': this.config.apiKey,
                    'anthropic-version': '2023-06-01'
                },
                body: JSON.stringify({
                    model: this.config.model || 'claude-sonnet-4-20250514',
                    max_tokens: this.config.maxTokens,
                    temperature: this.config.temperature,
                    system: systemPrompt,
                    messages: [
                        {
                            role: 'user',
                            content: `Please review the following uncommitted code changes:\n\n${diff}`
                        }
                    ]
                })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({})) as Record<string, unknown>;
                const errorMessage = this.parseError(response.status, errorData);
                return {
                    success: false,
                    error: errorMessage
                };
            }

            const data = await response.json() as {
                content?: Array<{ text?: string }>;
            };
            
            if (data.content && data.content[0] && data.content[0].text) {
                return {
                    success: true,
                    content: data.content[0].text
                };
            }

            return {
                success: false,
                error: 'Unexpected response format from Anthropic API.'
            };
        } catch (error) {
            return {
                success: false,
                error: this.handleNetworkError(error)
            };
        }
    }

    private parseError(status: number, errorData: Record<string, unknown>): string {
        switch (status) {
            case 401:
                return 'Invalid Anthropic API key. Please check your API key and try again.';
            case 403:
                return 'Access forbidden. Your API key may not have the required permissions.';
            case 429:
                return 'Rate limit exceeded. Please wait a moment and try again.';
            case 500:
            case 502:
            case 503:
                return 'Anthropic API is temporarily unavailable. Please try again later.';
            default:
                const message = (errorData as { error?: { message?: string } })?.error?.message;
                return message || `Anthropic API error (${status}). Please try again.`;
        }
    }

    private handleNetworkError(error: unknown): string {
        if (error instanceof TypeError && error.message.includes('fetch')) {
            return 'Network error. Please check your internet connection.';
        }
        if (error instanceof Error) {
            return `Request failed: ${error.message}`;
        }
        return 'An unexpected error occurred while contacting Anthropic API.';
    }
}
