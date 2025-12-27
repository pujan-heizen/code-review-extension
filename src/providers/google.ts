import { AIProvider, ProviderConfig, ReviewResult } from './base';

/**
 * Google Gemini API provider.
 * Uses the generateContent API endpoint.
 */
export class GoogleProvider extends AIProvider {
    private readonly defaultEndpoint = 'https://generativelanguage.googleapis.com/v1beta/models';

    constructor(config: ProviderConfig) {
        super(config);
    }

    get name(): string {
        return 'Google Gemini';
    }

    async review(diff: string, systemPrompt: string): Promise<ReviewResult> {
        if (!this.config.apiKey) {
            return {
                success: false,
                error: 'Google API key is not set. Please use "AI Code Review: Set API Key" command.'
            };
        }

        const model = this.config.model || 'gemini-pro';
        const baseEndpoint = this.config.customEndpoint || this.defaultEndpoint;
        const endpoint = `${baseEndpoint}/${model}:generateContent?key=${this.config.apiKey}`;

        try {
            const response = await this.makeRequest(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    contents: [
                        {
                            parts: [
                                {
                                    text: `${systemPrompt}\n\nPlease review the following uncommitted code changes:\n\n${diff}`
                                }
                            ]
                        }
                    ],
                    generationConfig: {
                        temperature: this.config.temperature,
                        maxOutputTokens: this.config.maxTokens,
                        topP: 0.95,
                        topK: 40
                    },
                    safetySettings: [
                        {
                            category: 'HARM_CATEGORY_HARASSMENT',
                            threshold: 'BLOCK_NONE'
                        },
                        {
                            category: 'HARM_CATEGORY_HATE_SPEECH',
                            threshold: 'BLOCK_NONE'
                        },
                        {
                            category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
                            threshold: 'BLOCK_NONE'
                        },
                        {
                            category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
                            threshold: 'BLOCK_NONE'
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
                candidates?: Array<{
                    content?: {
                        parts?: Array<{ text?: string }>;
                    };
                }>;
                promptFeedback?: {
                    blockReason?: string;
                };
            };
            
            if (data.candidates && data.candidates[0] && data.candidates[0].content) {
                const content = data.candidates[0].content;
                if (content.parts && content.parts[0] && content.parts[0].text) {
                    return {
                        success: true,
                        content: content.parts[0].text
                    };
                }
            }

            // Check for blocked content
            if (data.promptFeedback && data.promptFeedback.blockReason) {
                return {
                    success: false,
                    error: `Content blocked by Google: ${data.promptFeedback.blockReason}`
                };
            }

            return {
                success: false,
                error: 'Unexpected response format from Google Gemini API.'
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
            case 400:
                const error400 = errorData as { error?: { message?: string } };
                return error400?.error?.message || 'Invalid request to Google Gemini API.';
            case 401:
            case 403:
                return 'Invalid Google API key. Please check your API key and try again.';
            case 404:
                return `Model not found. Please check if the model "${this.config.model}" is available.`;
            case 429:
                return 'Rate limit exceeded. Please wait a moment and try again.';
            case 500:
            case 502:
            case 503:
                return 'Google Gemini API is temporarily unavailable. Please try again later.';
            default:
                const error = errorData as { error?: { message?: string } };
                const message = error?.error?.message;
                return message || `Google Gemini API error (${status}). Please try again.`;
        }
    }

    private handleNetworkError(error: unknown): string {
        if (error instanceof TypeError && error.message.includes('fetch')) {
            return 'Network error. Please check your internet connection.';
        }
        if (error instanceof Error) {
            return `Request failed: ${error.message}`;
        }
        return 'An unexpected error occurred while contacting Google Gemini API.';
    }
}
