import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { ApiKeyManager } from './apiKeyManager';
import { GitManager } from './gitManager';
import { WebviewManager } from './webviewManager';
import { PromptManager } from './promptManager';
import { SidebarProvider } from './views/SidebarProvider';
import { 
    AIProvider, 
    AnthropicProvider, 
    OpenAIProvider, 
    GoogleProvider,
    ProviderConfig 
} from './providers';

let apiKeyManager: ApiKeyManager;
let gitManager: GitManager;
let webviewManager: WebviewManager;
let promptManager: PromptManager;
let sidebarProvider: SidebarProvider;
let outputChannel: vscode.OutputChannel;

/**
 * Default models for each provider.
 */
const DEFAULT_MODELS: Record<string, string> = {
    anthropic: 'claude-sonnet-4-20250514',
    openai: 'gpt-4o-mini',
    google: 'gemini-2.0-flash'
};

/**
 * Logs a message to the output channel.
 */
function log(message: string): void {
    const timestamp = new Date().toISOString();
    outputChannel.appendLine(`[${timestamp}] ${message}`);
}

/**
 * Reads the review prompt from the markdown file.
 */
function getReviewPrompt(extensionPath: string): string {
    // Try prompts folder at root first (bundled)
    const rootPromptPath = path.join(extensionPath, 'prompts', 'review-prompt.md');
    if (fs.existsSync(rootPromptPath)) {
        return fs.readFileSync(rootPromptPath, 'utf-8');
    }
    
    // Try src folder (development)
    const srcPromptPath = path.join(extensionPath, 'src', 'prompts', 'review-prompt.md');
    if (fs.existsSync(srcPromptPath)) {
        return fs.readFileSync(srcPromptPath, 'utf-8');
    }
    
    // Try out folder (production fallback)
    const outPromptPath = path.join(extensionPath, 'out', 'prompts', 'review-prompt.md');
    if (fs.existsSync(outPromptPath)) {
        return fs.readFileSync(outPromptPath, 'utf-8');
    }
    
    throw new Error('Review prompt file not found. Please ensure review-prompt.md exists.');
}

/**
 * Gets the configuration for the AI provider.
 */
function getProviderConfig(apiKey: string): ProviderConfig {
    const config = vscode.workspace.getConfiguration('aiCodeReview');
    const provider = config.get<string>('provider', 'anthropic');
    const defaultModel = DEFAULT_MODELS[provider] || 'claude-sonnet-4-20250514';
    
    return {
        apiKey,
        model: config.get<string>('model', defaultModel),
        maxTokens: config.get<number>('maxTokens', 4096),
        temperature: config.get<number>('temperature', 0.3),
        customEndpoint: config.get<string>('customEndpoint', '')
    };
}

/**
 * Creates the appropriate AI provider based on configuration.
 */
function createProvider(config: ProviderConfig): AIProvider {
    const providerType = vscode.workspace.getConfiguration('aiCodeReview').get<string>('provider', 'anthropic');
    
    switch (providerType) {
        case 'openai':
            return new OpenAIProvider(config);
        case 'google':
            return new GoogleProvider(config);
        case 'anthropic':
        default:
            return new AnthropicProvider(config);
    }
}

/**
 * Main command to review uncommitted changes.
 */
async function reviewUncommittedChanges(context: vscode.ExtensionContext): Promise<void> {
    const provider = vscode.workspace.getConfiguration('aiCodeReview').get<string>('provider', 'anthropic');
    const providerDisplayName = provider.charAt(0).toUpperCase() + provider.slice(1);
    
    // Check for API key
    const hasKey = await apiKeyManager.hasApiKey();
    if (!hasKey) {
        const setKey = await vscode.window.showWarningMessage(
            `No API key found for ${providerDisplayName}. Your current provider is set to "${provider}". Would you like to set an API key now?`,
            'Set API Key',
            'Change Provider',
            'Cancel'
        );
        
        if (setKey === 'Set API Key') {
            const success = await apiKeyManager.setApiKey();
            if (!success) {
                return;
            }
        } else if (setKey === 'Change Provider') {
            await vscode.commands.executeCommand('workbench.action.openSettings', 'aiCodeReview.provider');
            return;
        } else {
            return;
        }
    }

    // Get the API key
    const apiKey = await apiKeyManager.getApiKey();
    if (!apiKey) {
        vscode.window.showErrorMessage('Failed to retrieve API key.');
        return;
    }

    // Show progress while getting diff
    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: 'AI Code Review',
            cancellable: false
        },
        async (progress) => {
            try {
                // Step 1: Get uncommitted changes
                progress.report({ message: 'Getting uncommitted changes...' });

                if (!gitManager.isGitAvailable()) {
                    vscode.window.showErrorMessage('Git extension is not available. Please ensure Git is installed and the VS Code Git extension is enabled.');
                    return;
                }

                if (!gitManager.hasRepository()) {
                    vscode.window.showErrorMessage('No Git repository found in the current workspace.');
                    return;
                }

                const diffResult = await gitManager.getUncommittedChanges();

                if (!diffResult.diff || diffResult.diff.trim().length === 0) {
                    vscode.window.showInformationMessage('No uncommitted changes found. Your working tree is clean!');
                    return;
                }

                // Warn about large diffs
                if (diffResult.totalLines > 10000) {
                    vscode.window.showWarningMessage(`Large diff detected (${diffResult.totalLines} lines). The review may take longer than usual.`);
                }

                // Step 2: Send to AI for review
                progress.report({ message: `Reviewing code with ${provider}...` });

                const config = getProviderConfig(apiKey);
                const aiProvider = createProvider(config);
                
                // Get the active review prompt
                const activePrompt = promptManager.getActivePrompt();

                // Build context with changed files
                let contextInfo = '';
                if (diffResult.stagedChanges.length > 0) {
                    contextInfo += 'Staged files:\n' + diffResult.stagedChanges.map(f => `- ${f}`).join('\n') + '\n\n';
                }
                if (diffResult.unstagedChanges.length > 0) {
                    contextInfo += 'Unstaged files:\n' + diffResult.unstagedChanges.map(f => `- ${f}`).join('\n') + '\n\n';
                }

                const fullDiff = contextInfo + diffResult.diff;
                const result = await aiProvider.review(fullDiff, activePrompt.content);

                // Step 3: Display results
                if (result.success && result.content) {
                    await webviewManager.showReview(result.content);
                } else {
                    await webviewManager.showError(result.error || 'Unknown error occurred during review.');
                }

            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : 'An unexpected error occurred';
                vscode.window.showErrorMessage(`Code review failed: ${errorMessage}`);
                await webviewManager.showError(errorMessage);
            }
        }
    );
}

/**
 * Prompts user to select an AI provider.
 */
async function setProvider(): Promise<void> {
    const currentProvider = vscode.workspace.getConfiguration('aiCodeReview').get<string>('provider', 'anthropic');
    
    const providerChoice = await vscode.window.showQuickPick(
        [
            { 
                label: 'Anthropic', 
                description: 'Claude models (claude-sonnet-4-20250514, etc.)', 
                value: 'anthropic',
                defaultModel: 'claude-sonnet-4-20250514',
                picked: currentProvider === 'anthropic'
            },
            { 
                label: 'OpenAI', 
                description: 'GPT models (gpt-4o-mini, gpt-4o, etc.)', 
                value: 'openai',
                defaultModel: 'gpt-4o-mini',
                picked: currentProvider === 'openai'
            },
            { 
                label: 'Google', 
                description: 'Gemini models (gemini-pro, etc.)', 
                value: 'google',
                defaultModel: 'gemini-pro',
                picked: currentProvider === 'google'
            }
        ],
        {
            placeHolder: `Select AI provider (current: ${currentProvider})`,
            ignoreFocusOut: true
        }
    );

    if (providerChoice) {
        const config = vscode.workspace.getConfiguration('aiCodeReview');
        await config.update('provider', providerChoice.value, vscode.ConfigurationTarget.Global);
        await config.update('model', providerChoice.defaultModel, vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage(`AI provider set to ${providerChoice.label} with model ${providerChoice.defaultModel}.`);
    }
}

/**
 * Fetches available models from OpenAI API.
 */
async function fetchOpenAIModels(apiKey: string): Promise<Array<{ id: string; created: number }>> {
    try {
        const response = await fetch('https://api.openai.com/v1/models', {
            headers: {
                'Authorization': `Bearer ${apiKey}`
            }
        });
        
        if (!response.ok) {
            throw new Error(`Failed to fetch models: ${response.status}`);
        }
        
        const data = await response.json() as { data: Array<{ id: string; created: number }> };
        
        // Filter to only include chat/completion models (gpt-*)
        return data.data
            .filter(m => m.id.startsWith('gpt-') && !m.id.includes('instruct') && !m.id.includes('vision') && !m.id.includes('audio') && !m.id.includes('realtime') && !m.id.includes('tts') && !m.id.includes('transcribe') && !m.id.includes('search') && !m.id.includes('image'))
            .sort((a, b) => b.created - a.created);
    } catch (error) {
        console.error('Failed to fetch OpenAI models:', error);
        return [];
    }
}

/**
 * Fetches available models from Anthropic API.
 */
async function fetchAnthropicModels(apiKey: string): Promise<Array<{ id: string; display_name: string }>> {
    try {
        const response = await fetch('https://api.anthropic.com/v1/models', {
            headers: {
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01'
            }
        });
        
        if (!response.ok) {
            throw new Error(`Failed to fetch models: ${response.status}`);
        }
        
        const data = await response.json() as { data: Array<{ id: string; display_name: string }> };
        return data.data || [];
    } catch (error) {
        console.error('Failed to fetch Anthropic models:', error);
        return [];
    }
}

/**
 * Fetches available models from Google Gemini API.
 */
async function fetchGoogleModels(apiKey: string): Promise<Array<{ name: string; displayName: string }>> {
    try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
        
        if (!response.ok) {
            throw new Error(`Failed to fetch models: ${response.status}`);
        }
        
        const data = await response.json() as { models: Array<{ name: string; displayName: string; supportedGenerationMethods: string[] }> };
        
        // Filter to only include models that support generateContent
        return (data.models || [])
            .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
            .map(m => ({ name: m.name.replace('models/', ''), displayName: m.displayName }));
    } catch (error) {
        console.error('Failed to fetch Google models:', error);
        return [];
    }
}

/**
 * Prompts user to select a model from their provider.
 */
async function setModel(): Promise<void> {
    const config = vscode.workspace.getConfiguration('aiCodeReview');
    const provider = config.get<string>('provider', 'anthropic');
    const currentModel = config.get<string>('model', DEFAULT_MODELS[provider]);
    
    // Check for API key
    const hasKey = await apiKeyManager.hasApiKey();
    if (!hasKey) {
        const setKey = await vscode.window.showWarningMessage(
            `No API key found for ${provider}. You need an API key to fetch available models.`,
            'Set API Key',
            'Enter Model Manually'
        );
        
        if (setKey === 'Set API Key') {
            await apiKeyManager.setApiKey();
            return;
        } else if (setKey === 'Enter Model Manually') {
            await setModelManually();
            return;
        }
        return;
    }
    
    const apiKey = await apiKeyManager.getApiKey();
    if (!apiKey) {
        vscode.window.showErrorMessage('Failed to retrieve API key.');
        return;
    }
    
    // Fetch models with progress
    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `Fetching ${provider} models...`,
            cancellable: false
        },
        async () => {
            let modelItems: Array<{ label: string; description?: string; value: string; picked?: boolean }> = [];
            
            switch (provider) {
                case 'openai': {
                    const models = await fetchOpenAIModels(apiKey);
                    modelItems = models.map(m => ({
                        label: m.id,
                        description: `Created: ${new Date(m.created * 1000).toLocaleDateString()}`,
                        value: m.id,
                        picked: m.id === currentModel
                    }));
                    break;
                }
                case 'anthropic': {
                    const models = await fetchAnthropicModels(apiKey);
                    modelItems = models.map(m => ({
                        label: m.display_name || m.id,
                        description: m.id,
                        value: m.id,
                        picked: m.id === currentModel
                    }));
                    break;
                }
                case 'google': {
                    const models = await fetchGoogleModels(apiKey);
                    modelItems = models.map(m => ({
                        label: m.displayName,
                        description: m.name,
                        value: m.name,
                        picked: m.name === currentModel
                    }));
                    break;
                }
            }
            
            if (modelItems.length === 0) {
                // Fallback to manual entry if no models fetched
                const retry = await vscode.window.showWarningMessage(
                    `Could not fetch models from ${provider}. Would you like to enter a model name manually?`,
                    'Enter Manually',
                    'Cancel'
                );
                
                if (retry === 'Enter Manually') {
                    await setModelManually();
                }
                return;
            }
            
            // Add manual entry option
            modelItems.push({
                label: '$(edit) Enter model name manually...',
                description: '',
                value: '__manual__'
            });
            
            const modelChoice = await vscode.window.showQuickPick(modelItems, {
                placeHolder: `Select model (current: ${currentModel})`,
                ignoreFocusOut: true
            });
            
            if (modelChoice) {
                if (modelChoice.value === '__manual__') {
                    await setModelManually();
                } else {
                    await config.update('model', modelChoice.value, vscode.ConfigurationTarget.Global);
                    vscode.window.showInformationMessage(`Model set to ${modelChoice.value}.`);
                }
            }
        }
    );
}

/**
 * Prompts user to manually enter a model name.
 */
async function setModelManually(): Promise<void> {
    const config = vscode.workspace.getConfiguration('aiCodeReview');
    const provider = config.get<string>('provider', 'anthropic');
    const currentModel = config.get<string>('model', DEFAULT_MODELS[provider]);
    
    const modelName = await vscode.window.showInputBox({
        prompt: `Enter the model name for ${provider}`,
        value: currentModel,
        placeHolder: DEFAULT_MODELS[provider],
        ignoreFocusOut: true,
        validateInput: (value) => {
            if (!value || value.trim().length === 0) {
                return 'Model name cannot be empty';
            }
            return null;
        }
    });
    
    if (modelName) {
        await config.update('model', modelName.trim(), vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage(`Model set to ${modelName.trim()}.`);
    }
}

/**
 * Activates the extension.
 */
export function activate(context: vscode.ExtensionContext): void {
    // Create output channel for logging
    outputChannel = vscode.window.createOutputChannel('AI Code Review');
    context.subscriptions.push(outputChannel);
    
    log('AI Code Review extension is activating...');

    // Initialize managers
    apiKeyManager = new ApiKeyManager(context);
    gitManager = new GitManager();
    webviewManager = new WebviewManager(context.extensionUri);
    promptManager = new PromptManager(context);

    log('Managers initialized');

    // Register sidebar provider
    sidebarProvider = new SidebarProvider(
        context.extensionUri,
        apiKeyManager,
        gitManager,
        outputChannel,
        promptManager
    );

    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(
            SidebarProvider.viewType,
            sidebarProvider
        )
    );

    // Register commands
    const reviewCommand = vscode.commands.registerCommand(
        'aiCodeReview.reviewChanges',
        () => reviewUncommittedChanges(context)
    );

    const setApiKeyCommand = vscode.commands.registerCommand(
        'aiCodeReview.setApiKey',
        () => apiKeyManager.setApiKey()
    );

    const clearApiKeyCommand = vscode.commands.registerCommand(
        'aiCodeReview.clearApiKey',
        () => apiKeyManager.clearApiKey()
    );

    const setProviderCommand = vscode.commands.registerCommand(
        'aiCodeReview.setProvider',
        () => setProvider()
    );

    const setModelCommand = vscode.commands.registerCommand(
        'aiCodeReview.setModel',
        () => setModel()
    );

    const refreshCommand = vscode.commands.registerCommand(
        'aiCodeReview.refresh',
        () => {
            sidebarProvider.refresh();
            log('Sidebar refreshed');
        }
    );

    // Add to subscriptions
    context.subscriptions.push(reviewCommand);
    context.subscriptions.push(setApiKeyCommand);
    context.subscriptions.push(clearApiKeyCommand);
    context.subscriptions.push(setProviderCommand);
    context.subscriptions.push(setModelCommand);
    context.subscriptions.push(refreshCommand);

    log('AI Code Review extension activated successfully');
}

/**
 * Deactivates the extension.
 */
export function deactivate(): void {
    if (webviewManager) {
        webviewManager.dispose();
    }
}
