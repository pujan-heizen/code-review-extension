import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

export interface ReviewPrompt {
    id: string;
    name: string;
    content: string;
    isBuiltIn: boolean;
}

/**
 * Manages review prompts including built-in and user-created prompts.
 */
export class PromptManager {
    private static readonly PROMPTS_KEY = 'aiCodeReview.userPrompts';
    private static readonly ACTIVE_PROMPT_KEY = 'aiCodeReview.activePromptId';
    
    private context: vscode.ExtensionContext;
    private builtInPrompt: ReviewPrompt;

    constructor(context: vscode.ExtensionContext) {
        this.context = context;
        this.builtInPrompt = this.loadBuiltInPrompt();
    }

    /**
     * Loads the built-in review prompt from file.
     */
    private loadBuiltInPrompt(): ReviewPrompt {
        const extensionPath = this.context.extensionPath;
        let content = 'You are a code review assistant. Review the following code changes.';
        
        // Try prompts folder at root first (bundled)
        const rootPromptPath = path.join(extensionPath, 'prompts', 'review-prompt.md');
        if (fs.existsSync(rootPromptPath)) {
            content = fs.readFileSync(rootPromptPath, 'utf-8');
        } else {
            // Try src folder (development)
            const srcPromptPath = path.join(extensionPath, 'src', 'prompts', 'review-prompt.md');
            if (fs.existsSync(srcPromptPath)) {
                content = fs.readFileSync(srcPromptPath, 'utf-8');
            }
        }

        return {
            id: 'builtin-default',
            name: 'Default Review Prompt',
            content,
            isBuiltIn: true
        };
    }

    /**
     * Gets all available prompts (built-in + user-created).
     */
    getAllPrompts(): ReviewPrompt[] {
        const userPrompts = this.getUserPrompts();
        return [this.builtInPrompt, ...userPrompts];
    }

    /**
     * Gets user-created prompts from storage.
     */
    getUserPrompts(): ReviewPrompt[] {
        return this.context.globalState.get<ReviewPrompt[]>(PromptManager.PROMPTS_KEY, []);
    }

    /**
     * Gets the currently active prompt.
     */
    getActivePrompt(): ReviewPrompt {
        const activeId = this.context.globalState.get<string>(PromptManager.ACTIVE_PROMPT_KEY, 'builtin-default');
        const allPrompts = this.getAllPrompts();
        return allPrompts.find(p => p.id === activeId) || this.builtInPrompt;
    }

    /**
     * Gets the active prompt ID.
     */
    getActivePromptId(): string {
        return this.context.globalState.get<string>(PromptManager.ACTIVE_PROMPT_KEY, 'builtin-default');
    }

    /**
     * Sets the active prompt by ID.
     */
    async setActivePrompt(promptId: string): Promise<void> {
        const allPrompts = this.getAllPrompts();
        const exists = allPrompts.some(p => p.id === promptId);
        if (exists) {
            await this.context.globalState.update(PromptManager.ACTIVE_PROMPT_KEY, promptId);
        }
    }

    /**
     * Creates a new user prompt.
     */
    async createPrompt(name: string, content: string): Promise<ReviewPrompt> {
        const id = `user-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        const newPrompt: ReviewPrompt = {
            id,
            name,
            content,
            isBuiltIn: false
        };

        const userPrompts = this.getUserPrompts();
        userPrompts.push(newPrompt);
        await this.context.globalState.update(PromptManager.PROMPTS_KEY, userPrompts);

        return newPrompt;
    }

    /**
     * Updates an existing user prompt.
     */
    async updatePrompt(id: string, name: string, content: string): Promise<boolean> {
        const userPrompts = this.getUserPrompts();
        const index = userPrompts.findIndex(p => p.id === id);
        
        if (index === -1) {
            return false;
        }

        userPrompts[index] = {
            ...userPrompts[index],
            name,
            content
        };

        await this.context.globalState.update(PromptManager.PROMPTS_KEY, userPrompts);
        return true;
    }

    /**
     * Deletes a user prompt.
     */
    async deletePrompt(id: string): Promise<boolean> {
        const userPrompts = this.getUserPrompts();
        const filtered = userPrompts.filter(p => p.id !== id);
        
        if (filtered.length === userPrompts.length) {
            return false;
        }

        await this.context.globalState.update(PromptManager.PROMPTS_KEY, filtered);

        // If the deleted prompt was active, reset to built-in
        const activeId = this.getActivePromptId();
        if (activeId === id) {
            await this.setActivePrompt('builtin-default');
        }

        return true;
    }

    /**
     * Gets a prompt by ID.
     */
    getPromptById(id: string): ReviewPrompt | undefined {
        return this.getAllPrompts().find(p => p.id === id);
    }

    /**
     * Duplicates a prompt (useful for creating variations).
     */
    async duplicatePrompt(id: string): Promise<ReviewPrompt | undefined> {
        const source = this.getPromptById(id);
        if (!source) {
            return undefined;
        }

        return this.createPrompt(`${source.name} (Copy)`, source.content);
    }
}
