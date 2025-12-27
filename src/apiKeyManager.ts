import * as vscode from 'vscode';

const API_KEY_PREFIX = 'aiCodeReview.apiKey.';

type Provider = 'anthropic' | 'openai' | 'google';

const PROVIDER_NAMES: Record<Provider, string> = {
    anthropic: 'Anthropic',
    openai: 'OpenAI',
    google: 'Google'
};

const PROVIDER_PLACEHOLDERS: Record<Provider, string> = {
    anthropic: 'sk-ant-...',
    openai: 'sk-...',
    google: 'AIza...'
};

/**
 * Manages secure storage of API keys using VS Code's SecretStorage API.
 * Keys are stored in the OS keychain, never in plain text files.
 * Each provider has its own separate API key.
 */
export class ApiKeyManager {
    private secrets: vscode.SecretStorage;

    constructor(context: vscode.ExtensionContext) {
        this.secrets = context.secrets;
    }

    /**
     * Gets the secret key for a specific provider.
     */
    private getSecretKey(provider: Provider): string {
        return `${API_KEY_PREFIX}${provider}`;
    }

    /**
     * Gets the current provider from settings.
     */
    private getCurrentProvider(): Provider {
        return vscode.workspace.getConfiguration('aiCodeReview').get<Provider>('provider', 'anthropic');
    }

    /**
     * Prompts the user to select a provider and enter an API key.
     */
    async setApiKey(): Promise<boolean> {
        // Let user choose which provider to set API key for
        const providerChoice = await vscode.window.showQuickPick(
            [
                { label: 'Anthropic', description: 'Claude models', value: 'anthropic' as Provider },
                { label: 'OpenAI', description: 'GPT models', value: 'openai' as Provider },
                { label: 'Google', description: 'Gemini models', value: 'google' as Provider }
            ],
            {
                placeHolder: 'Select the AI provider to set API key for',
                ignoreFocusOut: true
            }
        );

        if (!providerChoice) {
            return false;
        }

        const provider = providerChoice.value;
        const providerName = PROVIDER_NAMES[provider];
        const placeholder = PROVIDER_PLACEHOLDERS[provider];

        const apiKey = await vscode.window.showInputBox({
            prompt: `Enter your ${providerName} API key`,
            placeHolder: placeholder,
            password: true, // Mask the input
            ignoreFocusOut: true,
            validateInput: (value) => {
                if (!value || value.trim().length === 0) {
                    return 'API key cannot be empty';
                }
                return null;
            }
        });

        if (apiKey) {
            try {
                await this.secrets.store(this.getSecretKey(provider), apiKey.trim());
                vscode.window.showInformationMessage(`API key for ${providerName} has been saved securely.`);
                return true;
            } catch (error) {
                vscode.window.showErrorMessage('Failed to store API key securely.');
                return false;
            }
        }
        return false;
    }

    /**
     * Saves an API key for a specific provider (used by sidebar).
     */
    async saveApiKeyForProvider(provider: Provider, apiKey: string): Promise<boolean> {
        try {
            await this.secrets.store(this.getSecretKey(provider), apiKey.trim());
            return true;
        } catch (error) {
            console.error(`Failed to save API key for ${provider}:`, error);
            return false;
        }
    }

    /**
     * Retrieves the stored API key for the current provider.
     */
    async getApiKey(): Promise<string | undefined> {
        const provider = this.getCurrentProvider();
        return this.getApiKeyForProvider(provider);
    }

    /**
     * Retrieves the stored API key for a specific provider.
     */
    async getApiKeyForProvider(provider: Provider): Promise<string | undefined> {
        try {
            return await this.secrets.get(this.getSecretKey(provider));
        } catch (error) {
            console.error(`Failed to retrieve API key for ${provider}:`, error);
            return undefined;
        }
    }

    /**
     * Checks if an API key is stored for the current provider.
     */
    async hasApiKey(): Promise<boolean> {
        const key = await this.getApiKey();
        return key !== undefined && key.length > 0;
    }

    /**
     * Clears the stored API key for a selected provider.
     */
    async clearApiKey(): Promise<void> {
        // Let user choose which provider's API key to clear
        const providerChoice = await vscode.window.showQuickPick(
            [
                { label: 'Anthropic', value: 'anthropic' as Provider },
                { label: 'OpenAI', value: 'openai' as Provider },
                { label: 'Google', value: 'google' as Provider },
                { label: 'All Providers', value: 'all' as const }
            ],
            {
                placeHolder: 'Select the provider to clear API key for',
                ignoreFocusOut: true
            }
        );

        if (!providerChoice) {
            return;
        }

        try {
            if (providerChoice.value === 'all') {
                await this.secrets.delete(this.getSecretKey('anthropic'));
                await this.secrets.delete(this.getSecretKey('openai'));
                await this.secrets.delete(this.getSecretKey('google'));
                vscode.window.showInformationMessage('All API keys have been removed.');
            } else {
                await this.secrets.delete(this.getSecretKey(providerChoice.value));
                vscode.window.showInformationMessage(`API key for ${PROVIDER_NAMES[providerChoice.value]} has been removed.`);
            }
        } catch (error) {
            vscode.window.showErrorMessage('Failed to clear API key.');
        }
    }
}
