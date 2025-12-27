import { AIProvider, ProviderConfig, ReviewResult } from './base';

/**
 * OpenAI API provider.
 * Uses the new Responses API.
 */
export class OpenAIProvider extends AIProvider {
    private readonly defaultEndpoint = 'https://api.openai.com/v1/responses';

    constructor(config: ProviderConfig) {
        super(config);
    }

    get name(): string {
        return 'OpenAI';
    }

    async review(diff: string, systemPrompt: string): Promise<ReviewResult> {
        if (!this.config.apiKey) {
            return {
                success: false,
                error: 'OpenAI API key is not set. Please use "AI Code Review: Set API Key" command.'
            };
        }

        const endpoint = this.config.customEndpoint || this.defaultEndpoint;

        try {
            const response = await this.makeRequest(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.config.apiKey}`
                },
                body: JSON.stringify({
                    model: this.config.model || 'gpt-4o-mini',
                    instructions: systemPrompt,
                    input: `Please review the following uncommitted code changes:\n\n${diff}`,
                    max_output_tokens: this.config.maxTokens,
                    // temperature: this.config.temperature,
                    store: false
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
                status?: string;
                output?: Array<{
                    type?: string;
                    content?: Array<{
                        type?: string;
                        text?: string;
                    }>;
                }>;
                error?: {
                    message?: string;
                };
            };

            // Check for failed status
            if (data.status === 'failed' && data.error) {
                return {
                    success: false,
                    error: data.error.message || 'OpenAI request failed'
                };
            }

            // Extract text from the response output
            if (data.output && data.output.length > 0) {
                for (const item of data.output) {
                    if (item.type === 'message' && item.content) {
                        for (const content of item.content) {
                            if (content.type === 'output_text' && content.text) {
                                return {
                                    success: true,
                                    content: content.text
                                };
                            }
                        }
                    }
                }
            }

            return {
                success: false,
                error: 'Unexpected response format from OpenAI API.'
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
                return 'Invalid OpenAI API key. Please check your API key and try again.';
            case 403:
                return 'Access forbidden. Your API key may not have the required permissions.';
            case 429:
                return 'Rate limit exceeded or quota exhausted. Please check your OpenAI usage limits.';
            case 500:
            case 502:
            case 503:
                return 'OpenAI API is temporarily unavailable. Please try again later.';
            default:
                const error = errorData as { error?: { message?: string } };
                const message = error?.error?.message;
                return message || `OpenAI API error (${status}). Please try again.`;
        }
    }

    private handleNetworkError(error: unknown): string {
        if (error instanceof TypeError && error.message.includes('fetch')) {
            return 'Network error. Please check your internet connection.';
        }
        if (error instanceof Error) {
            return `Request failed: ${error.message}`;
        }
        return 'An unexpected error occurred while contacting OpenAI API.';
    }
}
