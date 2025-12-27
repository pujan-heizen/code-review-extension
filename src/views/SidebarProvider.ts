import * as vscode from 'vscode';
import { ApiKeyManager } from '../apiKeyManager';
import { GitManager } from '../gitManager';
import { PromptManager, ReviewPrompt } from '../promptManager';
import { ReviewPanel } from './ReviewPanel';
import { 
    AIProvider, 
    AnthropicProvider, 
    OpenAIProvider, 
    GoogleProvider,
    ProviderConfig 
} from '../providers';

type Provider = 'anthropic' | 'openai' | 'google';

const DEFAULT_MODELS: Record<Provider, string> = {
    anthropic: 'claude-sonnet-4-20250514',
    openai: 'gpt-4o-mini',
    google: 'gemini-2.0-flash'
};

const PROVIDER_INFO: Record<Provider, { name: string; placeholder: string }> = {
    anthropic: { name: 'Anthropic', placeholder: 'sk-ant-...' },
    openai: { name: 'OpenAI', placeholder: 'sk-...' },
    google: { name: 'Google', placeholder: 'AIza...' }
};

interface WebviewMessage {
    type: string;
    provider?: Provider;
    model?: string;
    apiKey?: string;
    promptId?: string;
    promptName?: string;
    promptContent?: string;
}

/**
 * Sidebar panel provider for AI Code Review.
 * Provides a unified interface for configuration and code review.
 */
export class SidebarProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'aiCodeReview.sidebar';

    private _view?: vscode.WebviewView;
    private _extensionUri: vscode.Uri;
    private _apiKeyManager: ApiKeyManager;
    private _gitManager: GitManager;
    private _outputChannel: vscode.OutputChannel;
    private _promptManager: PromptManager;
    private _isReviewing: boolean = false;

    constructor(
        extensionUri: vscode.Uri,
        apiKeyManager: ApiKeyManager,
        gitManager: GitManager,
        outputChannel: vscode.OutputChannel,
        promptManager: PromptManager
    ) {
        this._extensionUri = extensionUri;
        this._apiKeyManager = apiKeyManager;
        this._gitManager = gitManager;
        this._outputChannel = outputChannel;
        this._promptManager = promptManager;
    }

    public resolveWebviewView(
        webviewView: vscode.WebviewView,
        _context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken
    ): void {
        this._view = webviewView;

        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [this._extensionUri]
        };

        webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

        // Handle messages from webview
        webviewView.webview.onDidReceiveMessage(async (message: WebviewMessage) => {
            switch (message.type) {
                case 'getConfig':
                    await this._sendConfig();
                    break;
                case 'setProvider':
                    if (message.provider) {
                        await this._setProvider(message.provider);
                    }
                    break;
                case 'setModel':
                    if (message.model) {
                        await this._setModel(message.model);
                    }
                    break;
                case 'setApiKey':
                    if (message.provider && message.apiKey) {
                        await this._setApiKey(message.provider, message.apiKey);
                    }
                    break;
                case 'runReview':
                    await this._runReview();
                    break;
                case 'fetchModels':
                    await this._fetchAndSendModels();
                    break;
                case 'getPrompts':
                    await this._sendPrompts();
                    break;
                case 'setActivePrompt':
                    if (message.promptId) {
                        await this._setActivePrompt(message.promptId);
                    }
                    break;
                case 'createPrompt':
                    if (message.promptName && message.promptContent) {
                        await this._createPrompt(message.promptName, message.promptContent);
                    }
                    break;
                case 'updatePrompt':
                    if (message.promptId && message.promptName && message.promptContent) {
                        await this._updatePrompt(message.promptId, message.promptName, message.promptContent);
                    }
                    break;
                case 'deletePrompt':
                    if (message.promptId) {
                        await this._deletePrompt(message.promptId);
                    }
                    break;
                case 'duplicatePrompt':
                    if (message.promptId) {
                        await this._duplicatePrompt(message.promptId);
                    }
                    break;
            }
        });

        // Send initial config
        this._sendConfig();
        this._sendPrompts();
    }

    /**
     * Sends current configuration to webview.
     */
    private async _sendConfig(): Promise<void> {
        if (!this._view) return;

        const config = vscode.workspace.getConfiguration('aiCodeReview');
        const provider = config.get<Provider>('provider', 'anthropic');
        const model = config.get<string>('model', DEFAULT_MODELS[provider]);
        const hasApiKey = await this._apiKeyManager.hasApiKey();
        const hasChanges = this._gitManager.hasUncommittedChanges();
        const activePromptId = this._promptManager.getActivePromptId();

        this._view.webview.postMessage({
            type: 'config',
            provider,
            model,
            hasApiKey,
            hasChanges,
            isReviewing: this._isReviewing,
            providerInfo: PROVIDER_INFO,
            activePromptId
        });
    }

    /**
     * Sends prompts list to webview.
     */
    private async _sendPrompts(): Promise<void> {
        if (!this._view) return;

        const prompts = this._promptManager.getAllPrompts();
        const activePromptId = this._promptManager.getActivePromptId();

        this._view.webview.postMessage({
            type: 'prompts',
            prompts,
            activePromptId
        });
    }

    /**
     * Sets the AI provider.
     */
    private async _setProvider(provider: Provider): Promise<void> {
        const config = vscode.workspace.getConfiguration('aiCodeReview');
        await config.update('provider', provider, vscode.ConfigurationTarget.Global);
        
        // Update model to default for new provider
        const defaultModel = DEFAULT_MODELS[provider];
        await config.update('model', defaultModel, vscode.ConfigurationTarget.Global);
        
        this._log(`Provider changed to ${provider}, model set to ${defaultModel}`);
        await this._sendConfig();
    }

    /**
     * Sets the model.
     */
    private async _setModel(model: string): Promise<void> {
        const config = vscode.workspace.getConfiguration('aiCodeReview');
        await config.update('model', model, vscode.ConfigurationTarget.Global);
        this._log(`Model changed to ${model}`);
        await this._sendConfig();
    }

    /**
     * Sets the API key for a provider.
     */
    private async _setApiKey(provider: Provider, apiKey: string): Promise<void> {
        try {
            const success = await this._apiKeyManager.saveApiKeyForProvider(provider, apiKey);
            if (success) {
                this._log(`API key saved for ${provider}`);
                await this._sendConfig();
                
                this._view?.webview.postMessage({
                    type: 'apiKeySaved',
                    success: true
                });
            } else {
                throw new Error('Failed to save');
            }
        } catch (error) {
            this._log(`Failed to save API key: ${error}`);
            this._view?.webview.postMessage({
                type: 'apiKeySaved',
                success: false,
                error: 'Failed to save API key'
            });
        }
    }

    /**
     * Fetches available models for current provider.
     */
    private async _fetchAndSendModels(): Promise<void> {
        if (!this._view) return;

        const config = vscode.workspace.getConfiguration('aiCodeReview');
        const provider = config.get<Provider>('provider', 'anthropic');
        const apiKey = await this._apiKeyManager.getApiKey();

        if (!apiKey) {
            this._view.webview.postMessage({
                type: 'models',
                models: [],
                error: 'API key required to fetch models'
            });
            return;
        }

        try {
            let models: Array<{ id: string; name: string }> = [];
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 15000);

            switch (provider) {
                case 'openai': {
                    const response = await fetch('https://api.openai.com/v1/models', {
                        headers: { 'Authorization': `Bearer ${apiKey}` },
                        signal: controller.signal
                    });
                    clearTimeout(timeout);
                    if (response.ok) {
                        const data = await response.json() as { data: Array<{ id: string; created: number }> };
                        models = data.data
                            .filter(m => m.id.startsWith('gpt-') && !m.id.includes('instruct'))
                            .sort((a, b) => b.created - a.created)
                            .map(m => ({ id: m.id, name: m.id }));
                    }
                    break;
                }
                case 'anthropic': {
                    const response = await fetch('https://api.anthropic.com/v1/models', {
                        headers: {
                            'x-api-key': apiKey,
                            'anthropic-version': '2023-06-01'
                        },
                        signal: controller.signal
                    });
                    clearTimeout(timeout);
                    if (response.ok) {
                        const data = await response.json() as { data: Array<{ id: string; display_name: string }> };
                        models = (data.data || []).map(m => ({ 
                            id: m.id, 
                            name: m.display_name || m.id 
                        }));
                    }
                    break;
                }
                case 'google': {
                    const response = await fetch(
                        `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
                        { signal: controller.signal }
                    );
                    clearTimeout(timeout);
                    if (response.ok) {
                        const data = await response.json() as { 
                            models: Array<{ name: string; displayName: string; supportedGenerationMethods: string[] }> 
                        };
                        models = (data.models || [])
                            .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
                            .map(m => ({ 
                                id: m.name.replace('models/', ''), 
                                name: m.displayName 
                            }));
                    }
                    break;
                }
            }

            this._view.webview.postMessage({
                type: 'models',
                models
            });
        } catch (error) {
            this._log(`Failed to fetch models: ${error}`);
            this._view.webview.postMessage({
                type: 'models',
                models: [],
                error: 'Failed to fetch models'
            });
        }
    }

    /**
     * Runs the code review.
     */
    private async _runReview(): Promise<void> {
        if (!this._view || this._isReviewing) return;

        this._isReviewing = true;
        await this._sendConfig();

        try {
            // Check for API key
            const apiKey = await this._apiKeyManager.getApiKey();
            if (!apiKey) {
                this._showError('API key not set. Please enter your API key above.');
                return;
            }

            // Check for git
            if (!this._gitManager.isGitAvailable()) {
                this._showError('Git is not available. Please ensure Git is installed.');
                return;
            }

            if (!this._gitManager.hasRepository()) {
                this._showError('No Git repository found in the current workspace.');
                return;
            }

            // Get diff
            this._showProgress('Getting uncommitted changes...');
            const diffResult = await this._gitManager.getUncommittedChanges();

            if (!diffResult.diff || diffResult.diff.trim().length === 0) {
                this._showInfo('No uncommitted changes found. Your working tree is clean.');
                return;
            }

            // Warn about large diffs
            if (diffResult.totalLines > 10000) {
                this._log(`Large diff detected: ${diffResult.totalLines} lines`);
            }

            // Build context
            let contextInfo = '';
            if (diffResult.stagedChanges.length > 0) {
                contextInfo += 'Staged files:\n' + diffResult.stagedChanges.map(f => `- ${f}`).join('\n') + '\n\n';
            }
            if (diffResult.unstagedChanges.length > 0) {
                contextInfo += 'Unstaged files:\n' + diffResult.unstagedChanges.map(f => `- ${f}`).join('\n') + '\n\n';
            }

            // Get provider config
            const config = vscode.workspace.getConfiguration('aiCodeReview');
            const provider = config.get<Provider>('provider', 'anthropic');
            const providerConfig: ProviderConfig = {
                apiKey,
                model: config.get<string>('model', DEFAULT_MODELS[provider]),
                maxTokens: config.get<number>('maxTokens', 4096),
                temperature: config.get<number>('temperature', 0.3),
                customEndpoint: config.get<string>('customEndpoint', '')
            };

            // Create provider
            let aiProvider: AIProvider;
            switch (provider) {
                case 'openai':
                    aiProvider = new OpenAIProvider(providerConfig);
                    break;
                case 'google':
                    aiProvider = new GoogleProvider(providerConfig);
                    break;
                default:
                    aiProvider = new AnthropicProvider(providerConfig);
            }

            // Run review
            this._showProgress(`Reviewing with ${PROVIDER_INFO[provider].name}...`);
            const fullDiff = contextInfo + diffResult.diff;
            const activePrompt = this._promptManager.getActivePrompt();
            const result = await aiProvider.review(fullDiff, activePrompt.content);

            if (result.success && result.content) {
                // Open review in a new tab
                ReviewPanel.createOrShow(this._extensionUri, result.content);
                this._showInfo(`Review completed! Results opened in a new tab.`);
            } else {
                ReviewPanel.showError(this._extensionUri, result.error || 'Unknown error occurred during review.');
                this._showError(result.error || 'Unknown error occurred during review.');
            }
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : 'An unexpected error occurred';
            this._log(`Review failed: ${errorMessage}`);
            this._showError(errorMessage);
        } finally {
            this._isReviewing = false;
            await this._sendConfig();
        }
    }

    /**
     * Shows progress message in webview.
     */
    private _showProgress(message: string): void {
        this._view?.webview.postMessage({
            type: 'progress',
            message
        });
    }

    /**
     * Shows an error message in webview.
     */
    private _showError(message: string): void {
        this._view?.webview.postMessage({
            type: 'error',
            message
        });
    }

    /**
     * Shows an info message in webview.
     */
    private _showInfo(message: string): void {
        this._view?.webview.postMessage({
            type: 'info',
            message
        });
    }

    /**
     * Sets the active prompt.
     */
    private async _setActivePrompt(promptId: string): Promise<void> {
        await this._promptManager.setActivePrompt(promptId);
        this._log(`Active prompt set to: ${promptId}`);
        await this._sendPrompts();
        await this._sendConfig();
    }

    /**
     * Creates a new prompt.
     */
    private async _createPrompt(name: string, content: string): Promise<void> {
        try {
            const prompt = await this._promptManager.createPrompt(name, content);
            this._log(`Created new prompt: ${prompt.name}`);
            await this._sendPrompts();
            this._view?.webview.postMessage({
                type: 'promptCreated',
                success: true,
                prompt
            });
        } catch (error) {
            this._log(`Failed to create prompt: ${error}`);
            this._view?.webview.postMessage({
                type: 'promptCreated',
                success: false,
                error: 'Failed to create prompt'
            });
        }
    }

    /**
     * Updates an existing prompt.
     */
    private async _updatePrompt(id: string, name: string, content: string): Promise<void> {
        try {
            const success = await this._promptManager.updatePrompt(id, name, content);
            if (success) {
                this._log(`Updated prompt: ${name}`);
                await this._sendPrompts();
            }
            this._view?.webview.postMessage({
                type: 'promptUpdated',
                success
            });
        } catch (error) {
            this._log(`Failed to update prompt: ${error}`);
            this._view?.webview.postMessage({
                type: 'promptUpdated',
                success: false,
                error: 'Failed to update prompt'
            });
        }
    }

    /**
     * Deletes a prompt.
     */
    private async _deletePrompt(id: string): Promise<void> {
        try {
            const success = await this._promptManager.deletePrompt(id);
            if (success) {
                this._log(`Deleted prompt: ${id}`);
                await this._sendPrompts();
            }
            this._view?.webview.postMessage({
                type: 'promptDeleted',
                success
            });
        } catch (error) {
            this._log(`Failed to delete prompt: ${error}`);
            this._view?.webview.postMessage({
                type: 'promptDeleted',
                success: false,
                error: 'Failed to delete prompt'
            });
        }
    }

    /**
     * Duplicates a prompt.
     */
    private async _duplicatePrompt(id: string): Promise<void> {
        try {
            const prompt = await this._promptManager.duplicatePrompt(id);
            if (prompt) {
                this._log(`Duplicated prompt: ${prompt.name}`);
                await this._sendPrompts();
            }
            this._view?.webview.postMessage({
                type: 'promptDuplicated',
                success: !!prompt,
                prompt
            });
        } catch (error) {
            this._log(`Failed to duplicate prompt: ${error}`);
            this._view?.webview.postMessage({
                type: 'promptDuplicated',
                success: false,
                error: 'Failed to duplicate prompt'
            });
        }
    }

    /**
     * Logs a message to the output channel.
     */
    private _log(message: string): void {
        const timestamp = new Date().toISOString();
        this._outputChannel.appendLine(`[${timestamp}] ${message}`);
    }

    /**
     * Refreshes the sidebar content.
     */
    public refresh(): void {
        this._sendConfig();
        this._sendPrompts();
    }

    /**
     * Gets the HTML content for the webview.
     */
    private _getHtmlForWebview(_webview: vscode.Webview): string {
        const nonce = this._getNonce();

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
    <title>AI Code Review</title>
    <style>
        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        body {
            font-family: var(--vscode-font-family);
            font-size: var(--vscode-font-size);
            color: var(--vscode-foreground);
            background-color: var(--vscode-sideBar-background);
            padding: 12px;
            line-height: 1.5;
        }

        .section {
            margin-bottom: 16px;
        }

        .section-header {
            font-size: 11px;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: var(--vscode-foreground);
            opacity: 0.7;
            margin-bottom: 8px;
        }

        .form-group {
            margin-bottom: 12px;
        }

        label {
            display: block;
            font-size: 12px;
            margin-bottom: 4px;
            color: var(--vscode-foreground);
        }

        select, input[type="text"], input[type="password"] {
            width: 100%;
            padding: 6px 8px;
            font-size: 13px;
            font-family: var(--vscode-font-family);
            color: var(--vscode-input-foreground);
            background-color: var(--vscode-input-background);
            border: 1px solid var(--vscode-input-border, transparent);
            border-radius: 2px;
            outline: none;
        }

        select:focus, input:focus {
            border-color: var(--vscode-focusBorder);
        }

        .api-key-group {
            display: flex;
            gap: 4px;
        }

        .api-key-group input {
            flex: 1;
        }

        .btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 6px 12px;
            font-size: 13px;
            font-family: var(--vscode-font-family);
            cursor: pointer;
            border: none;
            border-radius: 2px;
            transition: opacity 0.15s;
        }

        .btn:hover {
            opacity: 0.9;
        }

        .btn:disabled {
            opacity: 0.5;
            cursor: not-allowed;
        }

        .btn-primary {
            width: 100%;
            color: var(--vscode-button-foreground);
            background-color: var(--vscode-button-background);
        }

        .btn-primary:hover:not(:disabled) {
            background-color: var(--vscode-button-hoverBackground);
        }

        .btn-secondary {
            color: var(--vscode-button-secondaryForeground);
            background-color: var(--vscode-button-secondaryBackground);
        }

        .btn-secondary:hover:not(:disabled) {
            background-color: var(--vscode-button-secondaryHoverBackground);
        }

        .btn-icon {
            padding: 6px 8px;
            background: transparent;
            color: var(--vscode-foreground);
            border: 1px solid var(--vscode-input-border, var(--vscode-foreground));
            opacity: 0.7;
        }

        .btn-icon:hover:not(:disabled) {
            opacity: 1;
            background-color: var(--vscode-list-hoverBackground);
        }

        .divider {
            height: 1px;
            background-color: var(--vscode-widget-border);
            margin: 16px 0;
        }

        .status {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 8px;
            border-radius: 4px;
            font-size: 12px;
            margin-bottom: 12px;
        }

        .status-ready {
            background-color: var(--vscode-inputValidation-infoBackground, rgba(0, 122, 204, 0.1));
            border: 1px solid var(--vscode-inputValidation-infoBorder, rgba(0, 122, 204, 0.3));
        }

        .status-warning {
            background-color: var(--vscode-inputValidation-warningBackground, rgba(206, 145, 0, 0.1));
            border: 1px solid var(--vscode-inputValidation-warningBorder, rgba(206, 145, 0, 0.3));
        }

        .status-error {
            background-color: var(--vscode-inputValidation-errorBackground, rgba(244, 67, 54, 0.1));
            border: 1px solid var(--vscode-inputValidation-errorBorder, rgba(244, 67, 54, 0.3));
        }

        .result-container {
            margin-top: 12px;
        }

        .result-content {
            background-color: var(--vscode-editor-background);
            border: 1px solid var(--vscode-widget-border);
            border-radius: 4px;
            padding: 12px;
            max-height: calc(100vh - 350px);
            overflow-y: auto;
        }

        .result-content h1, .result-content h2, .result-content h3, 
        .result-content h4, .result-content h5, .result-content h6 {
            color: var(--vscode-foreground);
            margin-top: 16px;
            margin-bottom: 8px;
            font-weight: 600;
        }

        .result-content h1 { font-size: 1.4em; border-bottom: 1px solid var(--vscode-widget-border); padding-bottom: 6px; }
        .result-content h2 { font-size: 1.2em; border-bottom: 1px solid var(--vscode-widget-border); padding-bottom: 4px; }
        .result-content h3 { font-size: 1.1em; }
        .result-content h4 { font-size: 1em; }

        .result-content p {
            margin: 8px 0;
        }

        .result-content ul, .result-content ol {
            margin: 8px 0;
            padding-left: 20px;
        }

        .result-content li {
            margin: 4px 0;
        }

        .result-content code {
            font-family: var(--vscode-editor-font-family);
            font-size: 0.9em;
            background-color: var(--vscode-textCodeBlock-background);
            padding: 2px 4px;
            border-radius: 2px;
        }

        .result-content pre {
            background-color: var(--vscode-textCodeBlock-background);
            padding: 12px;
            border-radius: 4px;
            overflow-x: auto;
            margin: 8px 0;
        }

        .result-content pre code {
            padding: 0;
            background: transparent;
        }

        .result-content blockquote {
            border-left: 3px solid var(--vscode-textBlockQuote-border);
            padding-left: 12px;
            margin: 8px 0;
            color: var(--vscode-descriptionForeground);
        }

        .result-content table {
            border-collapse: collapse;
            width: 100%;
            margin: 8px 0;
        }

        .result-content th, .result-content td {
            border: 1px solid var(--vscode-widget-border);
            padding: 6px 10px;
            text-align: left;
        }

        .result-content th {
            background-color: var(--vscode-editor-selectionBackground);
            font-weight: 600;
        }

        .result-content hr {
            border: none;
            border-top: 1px solid var(--vscode-widget-border);
            margin: 16px 0;
        }

        .loading {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            padding: 24px;
            color: var(--vscode-descriptionForeground);
        }

        .spinner {
            width: 16px;
            height: 16px;
            border: 2px solid var(--vscode-progressBar-background);
            border-top-color: transparent;
            border-radius: 50%;
            animation: spin 0.8s linear infinite;
        }

        @keyframes spin {
            to { transform: rotate(360deg); }
        }

        .hidden {
            display: none !important;
        }

        .model-row {
            display: flex;
            gap: 4px;
        }

        .model-row select {
            flex: 1;
        }

        .message {
            padding: 12px;
            border-radius: 4px;
            margin-bottom: 12px;
            font-size: 13px;
        }

        .message-info {
            background-color: var(--vscode-inputValidation-infoBackground, rgba(0, 122, 204, 0.1));
            border: 1px solid var(--vscode-inputValidation-infoBorder, rgba(0, 122, 204, 0.3));
        }

        .message-error {
            background-color: var(--vscode-inputValidation-errorBackground, rgba(244, 67, 54, 0.1));
            border: 1px solid var(--vscode-inputValidation-errorBorder, rgba(244, 67, 54, 0.3));
        }

        .scroll-top {
            position: sticky;
            bottom: 0;
            padding: 8px;
            text-align: center;
            background: linear-gradient(transparent, var(--vscode-sideBar-background));
        }

        .scroll-top button {
            font-size: 11px;
            padding: 4px 8px;
        }

        ::-webkit-scrollbar {
            width: 8px;
        }

        ::-webkit-scrollbar-track {
            background: transparent;
        }

        ::-webkit-scrollbar-thumb {
            background: var(--vscode-scrollbarSlider-background);
            border-radius: 4px;
        }

        ::-webkit-scrollbar-thumb:hover {
            background: var(--vscode-scrollbarSlider-hoverBackground);
        }

        /* Modal styles */
        .modal {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background-color: rgba(0, 0, 0, 0.5);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 1000;
            padding: 12px;
        }

        .modal-content {
            background-color: var(--vscode-editor-background);
            border: 1px solid var(--vscode-widget-border);
            border-radius: 6px;
            padding: 16px;
            width: 100%;
            max-height: calc(100vh - 24px);
            overflow-y: auto;
        }

        .modal-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 12px;
            font-weight: 600;
        }

        .modal-close {
            border: none !important;
            font-size: 16px;
        }

        .modal-actions {
            display: flex;
            gap: 8px;
            margin-top: 12px;
            justify-content: flex-end;
        }

        .modal-actions .btn-secondary:first-child {
            margin-right: auto;
        }

        textarea {
            width: 100%;
            padding: 8px;
            font-size: 12px;
            font-family: var(--vscode-editor-font-family, monospace);
            color: var(--vscode-input-foreground);
            background-color: var(--vscode-input-background);
            border: 1px solid var(--vscode-input-border, transparent);
            border-radius: 2px;
            outline: none;
            resize: vertical;
            min-height: 200px;
        }

        textarea:focus {
            border-color: var(--vscode-focusBorder);
        }

        .prompt-builtin {
            color: var(--vscode-descriptionForeground);
            font-style: italic;
        }
    </style>
</head>
<body>
    <div class="section">
        <div class="section-header">Configuration</div>
        
        <div class="form-group">
            <label for="provider">Provider</label>
            <select id="provider">
                <option value="anthropic">Anthropic (Claude)</option>
                <option value="openai">OpenAI (GPT)</option>
                <option value="google">Google (Gemini)</option>
            </select>
        </div>

        <div class="form-group">
            <label for="model">Model</label>
            <div class="model-row">
                <select id="model">
                    <option value="">Loading...</option>
                </select>
                <button class="btn btn-icon" id="refreshModels" title="Refresh models">↻</button>
            </div>
        </div>

        <div class="form-group">
            <label for="apiKey">API Key</label>
            <div class="api-key-group">
                <input type="password" id="apiKey" placeholder="Enter API key...">
                <button class="btn btn-icon" id="toggleApiKey" title="Toggle visibility">👁</button>
                <button class="btn btn-secondary" id="saveApiKey">Save</button>
            </div>
        </div>
    </div>

    <div class="divider"></div>

    <div class="section">
        <div class="section-header">Review Prompt</div>
        
        <div class="form-group">
            <label for="promptSelect">Active Prompt</label>
            <div class="model-row">
                <select id="promptSelect">
                    <option value="">Loading...</option>
                </select>
                <button class="btn btn-icon" id="editPrompt" title="Edit prompt">✎</button>
                <button class="btn btn-icon" id="addPrompt" title="Add new prompt">+</button>
            </div>
        </div>
    </div>

    <div class="divider"></div>

    <div class="section">
        <div id="statusContainer"></div>
        
        <button class="btn btn-primary" id="runReview">
            Run Code Review
        </button>
    </div>

    <div class="divider"></div>

    <div class="section" id="statusSection">
        <div class="section-header">Status</div>
        <div id="resultArea">
            <div class="message message-info">
                Click "Run Code Review" to analyze your uncommitted changes. Results will open in a new tab.
            </div>
        </div>
    </div>

    <!-- Prompt Editor Modal -->
    <div id="promptModal" class="modal hidden">
        <div class="modal-content">
            <div class="modal-header">
                <span id="modalTitle">Edit Prompt</span>
                <button class="btn btn-icon modal-close" id="closeModal">✕</button>
            </div>
            <div class="form-group">
                <label for="promptName">Prompt Name</label>
                <input type="text" id="promptName" placeholder="My Custom Prompt">
            </div>
            <div class="form-group">
                <label for="promptContent">Prompt Content</label>
                <textarea id="promptContent" rows="12" placeholder="Enter your review prompt..."></textarea>
            </div>
            <div class="modal-actions">
                <button class="btn btn-secondary" id="deletePromptBtn">Delete</button>
                <button class="btn btn-secondary" id="duplicatePromptBtn">Duplicate</button>
                <button class="btn btn-primary" id="savePromptBtn">Save</button>
            </div>
        </div>
    </div>

    <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        
        // Elements
        const providerSelect = document.getElementById('provider');
        const modelSelect = document.getElementById('model');
        const apiKeyInput = document.getElementById('apiKey');
        const toggleApiKeyBtn = document.getElementById('toggleApiKey');
        const saveApiKeyBtn = document.getElementById('saveApiKey');
        const refreshModelsBtn = document.getElementById('refreshModels');
        const runReviewBtn = document.getElementById('runReview');
        const statusContainer = document.getElementById('statusContainer');
        const resultArea = document.getElementById('resultArea');
        
        // Prompt elements
        const promptSelect = document.getElementById('promptSelect');
        const editPromptBtn = document.getElementById('editPrompt');
        const addPromptBtn = document.getElementById('addPrompt');
        const promptModal = document.getElementById('promptModal');
        const closeModalBtn = document.getElementById('closeModal');
        const promptNameInput = document.getElementById('promptName');
        const promptContentInput = document.getElementById('promptContent');
        const savePromptBtn = document.getElementById('savePromptBtn');
        const deletePromptBtn = document.getElementById('deletePromptBtn');
        const duplicatePromptBtn = document.getElementById('duplicatePromptBtn');
        const modalTitle = document.getElementById('modalTitle');
        
        let currentConfig = {};
        let currentPrompts = [];
        let editingPromptId = null;
        let isPasswordVisible = false;

        // Initialize
        vscode.postMessage({ type: 'getConfig' });
        vscode.postMessage({ type: 'getPrompts' });

        // Event listeners
        providerSelect.addEventListener('change', () => {
            vscode.postMessage({ 
                type: 'setProvider', 
                provider: providerSelect.value 
            });
        });

        modelSelect.addEventListener('change', () => {
            if (modelSelect.value) {
                vscode.postMessage({ 
                    type: 'setModel', 
                    model: modelSelect.value 
                });
            }
        });

        toggleApiKeyBtn.addEventListener('click', () => {
            isPasswordVisible = !isPasswordVisible;
            apiKeyInput.type = isPasswordVisible ? 'text' : 'password';
            toggleApiKeyBtn.textContent = isPasswordVisible ? '🙈' : '👁';
        });

        saveApiKeyBtn.addEventListener('click', () => {
            const apiKey = apiKeyInput.value.trim();
            if (apiKey) {
                vscode.postMessage({ 
                    type: 'setApiKey', 
                    provider: providerSelect.value,
                    apiKey 
                });
            }
        });

        refreshModelsBtn.addEventListener('click', () => {
            modelSelect.innerHTML = '<option value="">Loading...</option>';
            vscode.postMessage({ type: 'fetchModels' });
        });

        runReviewBtn.addEventListener('click', () => {
            vscode.postMessage({ type: 'runReview' });
        });

        // Prompt event listeners
        promptSelect.addEventListener('change', () => {
            if (promptSelect.value) {
                vscode.postMessage({ 
                    type: 'setActivePrompt', 
                    promptId: promptSelect.value 
                });
            }
        });

        editPromptBtn.addEventListener('click', () => {
            const selectedPrompt = currentPrompts.find(p => p.id === promptSelect.value);
            if (selectedPrompt) {
                openPromptEditor(selectedPrompt);
            }
        });

        addPromptBtn.addEventListener('click', () => {
            openPromptEditor(null);
        });

        closeModalBtn.addEventListener('click', closeModal);

        savePromptBtn.addEventListener('click', () => {
            const name = promptNameInput.value.trim();
            const content = promptContentInput.value.trim();
            
            if (!name || !content) {
                return;
            }

            if (editingPromptId) {
                vscode.postMessage({
                    type: 'updatePrompt',
                    promptId: editingPromptId,
                    promptName: name,
                    promptContent: content
                });
            } else {
                vscode.postMessage({
                    type: 'createPrompt',
                    promptName: name,
                    promptContent: content
                });
            }
            closeModal();
        });

        deletePromptBtn.addEventListener('click', () => {
            if (editingPromptId) {
                vscode.postMessage({
                    type: 'deletePrompt',
                    promptId: editingPromptId
                });
                closeModal();
            }
        });

        duplicatePromptBtn.addEventListener('click', () => {
            const selectedId = editingPromptId || promptSelect.value;
            if (selectedId) {
                vscode.postMessage({
                    type: 'duplicatePrompt',
                    promptId: selectedId
                });
                closeModal();
            }
        });

        function openPromptEditor(prompt) {
            if (prompt) {
                editingPromptId = prompt.id;
                modalTitle.textContent = prompt.isBuiltIn ? 'View Prompt (Read Only)' : 'Edit Prompt';
                promptNameInput.value = prompt.name;
                promptContentInput.value = prompt.content;
                promptNameInput.disabled = prompt.isBuiltIn;
                promptContentInput.disabled = prompt.isBuiltIn;
                savePromptBtn.classList.toggle('hidden', prompt.isBuiltIn);
                deletePromptBtn.classList.toggle('hidden', prompt.isBuiltIn);
                duplicatePromptBtn.classList.remove('hidden');
            } else {
                editingPromptId = null;
                modalTitle.textContent = 'New Prompt';
                promptNameInput.value = '';
                promptContentInput.value = '';
                promptNameInput.disabled = false;
                promptContentInput.disabled = false;
                savePromptBtn.classList.remove('hidden');
                deletePromptBtn.classList.add('hidden');
                duplicatePromptBtn.classList.add('hidden');
            }
            promptModal.classList.remove('hidden');
        }

        function closeModal() {
            promptModal.classList.add('hidden');
            editingPromptId = null;
        }

        // Handle messages from extension
        window.addEventListener('message', event => {
            const message = event.data;
            
            switch (message.type) {
                case 'config':
                    handleConfig(message);
                    break;
                case 'models':
                    handleModels(message);
                    break;
                case 'prompts':
                    handlePrompts(message);
                    break;
                case 'apiKeySaved':
                    handleApiKeySaved(message);
                    break;
                case 'progress':
                    handleProgress(message);
                    break;
                case 'error':
                    handleError(message);
                    break;
                case 'info':
                    handleInfo(message);
                    break;
                case 'promptCreated':
                case 'promptUpdated':
                case 'promptDeleted':
                case 'promptDuplicated':
                    vscode.postMessage({ type: 'getPrompts' });
                    break;
            }
        });

        function handleConfig(config) {
            currentConfig = config;
            providerSelect.value = config.provider;
            
            // Update model options
            const defaultModels = {
                anthropic: 'claude-sonnet-4-20250514',
                openai: 'gpt-4o-mini',
                google: 'gemini-2.0-flash'
            };
            
            modelSelect.innerHTML = \`<option value="\${config.model}">\${config.model}</option>\`;
            
            // Update API key placeholder
            const placeholders = {
                anthropic: 'sk-ant-...',
                openai: 'sk-...',
                google: 'AIza...'
            };
            apiKeyInput.placeholder = placeholders[config.provider] || 'Enter API key...';
            apiKeyInput.value = '';
            
            // Update status
            updateStatus(config);
            
            // Update run button
            runReviewBtn.disabled = config.isReviewing;
            runReviewBtn.textContent = config.isReviewing ? 'Reviewing...' : 'Run Code Review';

            // Auto fetch models if we have an API key
            if (config.hasApiKey) {
                vscode.postMessage({ type: 'fetchModels' });
            }
        }

        function handleModels(data) {
            if (data.error) {
                modelSelect.innerHTML = \`<option value="\${currentConfig.model}">\${currentConfig.model}</option>\`;
                return;
            }
            
            if (data.models && data.models.length > 0) {
                modelSelect.innerHTML = data.models.map(m => 
                    \`<option value="\${m.id}" \${m.id === currentConfig.model ? 'selected' : ''}>\${m.name}</option>\`
                ).join('');
            } else {
                modelSelect.innerHTML = \`<option value="\${currentConfig.model}">\${currentConfig.model}</option>\`;
            }
        }

        function handlePrompts(data) {
            currentPrompts = data.prompts || [];
            const activeId = data.activePromptId;
            
            if (currentPrompts.length > 0) {
                promptSelect.innerHTML = currentPrompts.map(p => 
                    \`<option value="\${p.id}" \${p.id === activeId ? 'selected' : ''}>\${p.name}\${p.isBuiltIn ? ' (Built-in)' : ''}</option>\`
                ).join('');
            } else {
                promptSelect.innerHTML = '<option value="">No prompts available</option>';
            }
        }

        function handleApiKeySaved(data) {
            if (data.success) {
                apiKeyInput.value = '';
                vscode.postMessage({ type: 'getConfig' });
            }
        }

        function updateStatus(config) {
            let statusHtml = '';
            
            if (!config.hasApiKey) {
                statusHtml = \`
                    <div class="status status-warning">
                        <span>API key not set for \${config.provider}</span>
                    </div>
                \`;
            } else if (!config.hasChanges) {
                statusHtml = \`
                    <div class="status status-ready">
                        <span>No uncommitted changes</span>
                    </div>
                \`;
            } else {
                statusHtml = \`
                    <div class="status status-ready">
                        <span>Ready to review</span>
                    </div>
                \`;
            }
            
            statusContainer.innerHTML = statusHtml;
        }

        function handleProgress(data) {
            resultArea.innerHTML = \`
                <div class="loading">
                    <div class="spinner"></div>
                    <span>\${data.message}</span>
                </div>
            \`;
        }

        function handleError(data) {
            resultArea.innerHTML = \`
                <div class="message message-error">
                    \${data.message}
                </div>
            \`;
        }

        function handleInfo(data) {
            resultArea.innerHTML = \`
                <div class="message message-info">
                    \${data.message}
                </div>
            \`;
        }
    </script>
</body>
</html>`;
    }

    /**
     * Generates a nonce for script security.
     */
    private _getNonce(): string {
        let text = '';
        const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        for (let i = 0; i < 32; i++) {
            text += possible.charAt(Math.floor(Math.random() * possible.length));
        }
        return text;
    }
}
