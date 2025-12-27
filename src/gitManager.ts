import * as vscode from 'vscode';

// Git extension API types
interface GitExtension {
    readonly enabled: boolean;
    readonly onDidChangeEnablement: vscode.Event<boolean>;
    getAPI(version: number): GitAPI;
}

interface GitAPI {
    readonly repositories: Repository[];
    readonly onDidOpenRepository: vscode.Event<Repository>;
    readonly onDidCloseRepository: vscode.Event<Repository>;
}

interface Repository {
    readonly rootUri: vscode.Uri;
    readonly state: RepositoryState;
    diff(cached?: boolean): Promise<string>;
}

interface RepositoryState {
    readonly HEAD: Branch | undefined;
    readonly workingTreeChanges: Change[];
    readonly indexChanges: Change[];
    readonly mergeChanges: Change[];
}

interface Branch {
    readonly name: string | undefined;
    readonly commit: string | undefined;
}

interface Change {
    readonly uri: vscode.Uri;
    readonly originalUri: vscode.Uri;
    readonly renameUri: vscode.Uri | undefined;
    readonly status: Status;
}

enum Status {
    INDEX_MODIFIED,
    INDEX_ADDED,
    INDEX_DELETED,
    INDEX_RENAMED,
    INDEX_COPIED,
    MODIFIED,
    DELETED,
    UNTRACKED,
    IGNORED,
    INTENT_TO_ADD,
    ADDED_BY_US,
    ADDED_BY_THEM,
    DELETED_BY_US,
    DELETED_BY_THEM,
    BOTH_ADDED,
    BOTH_DELETED,
    BOTH_MODIFIED,
}

export interface GitDiffResult {
    diff: string;
    stagedChanges: string[];
    unstagedChanges: string[];
    totalLines: number;
}

/**
 * Manages Git operations using VS Code's built-in Git extension API.
 */
export class GitManager {
    private gitExtension: GitExtension | undefined;

    constructor() {
        this.initializeGitExtension();
    }

    private initializeGitExtension(): void {
        const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
        if (extension) {
            this.gitExtension = extension.isActive ? extension.exports : undefined;
            if (!extension.isActive) {
                extension.activate().then(exports => {
                    this.gitExtension = exports;
                });
            }
        }
    }

    /**
     * Gets the Git API instance.
     */
    private getGitAPI(): GitAPI | undefined {
        if (!this.gitExtension) {
            this.initializeGitExtension();
        }
        return this.gitExtension?.getAPI(1);
    }

    /**
     * Gets the first repository in the workspace.
     */
    private getRepository(): Repository | undefined {
        const api = this.getGitAPI();
        if (!api || api.repositories.length === 0) {
            return undefined;
        }
        return api.repositories[0];
    }

    /**
     * Checks if Git extension is available.
     */
    isGitAvailable(): boolean {
        return this.getGitAPI() !== undefined;
    }

    /**
     * Checks if there's a Git repository in the workspace.
     */
    hasRepository(): boolean {
        return this.getRepository() !== undefined;
    }

    /**
     * Gets both staged and unstaged diffs from the repository.
     */
    async getUncommittedChanges(): Promise<GitDiffResult> {
        const repo = this.getRepository();
        
        if (!repo) {
            throw new Error('No Git repository found in workspace. Please open a folder with a Git repository.');
        }

        try {
            // Get staged (cached) diff
            const stagedDiff = await repo.diff(true);
            
            // Get unstaged diff
            const unstagedDiff = await repo.diff(false);
            
            // Get list of changed files
            const state = repo.state;
            const stagedChanges = state.indexChanges.map(change => this.formatChange(change));
            const unstagedChanges = state.workingTreeChanges.map(change => this.formatChange(change));
            
            // Combine diffs
            let combinedDiff = '';
            
            if (stagedDiff) {
                combinedDiff += '=== STAGED CHANGES ===\n' + stagedDiff + '\n';
            }
            
            if (unstagedDiff) {
                combinedDiff += '=== UNSTAGED CHANGES ===\n' + unstagedDiff + '\n';
            }

            // Count total lines
            const totalLines = combinedDiff.split('\n').length;

            return {
                diff: combinedDiff,
                stagedChanges,
                unstagedChanges,
                totalLines
            };
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : 'Unknown error';
            throw new Error(`Failed to get Git diff: ${errorMessage}`);
        }
    }

    /**
     * Formats a change object into a readable string.
     */
    private formatChange(change: Change): string {
        const status = this.getStatusLabel(change.status);
        const path = vscode.workspace.asRelativePath(change.uri);
        return `${status}: ${path}`;
    }

    /**
     * Converts status enum to human-readable label.
     */
    private getStatusLabel(status: Status): string {
        const statusMap: Record<number, string> = {
            [Status.INDEX_MODIFIED]: 'Modified (staged)',
            [Status.INDEX_ADDED]: 'Added (staged)',
            [Status.INDEX_DELETED]: 'Deleted (staged)',
            [Status.INDEX_RENAMED]: 'Renamed (staged)',
            [Status.INDEX_COPIED]: 'Copied (staged)',
            [Status.MODIFIED]: 'Modified',
            [Status.DELETED]: 'Deleted',
            [Status.UNTRACKED]: 'Untracked',
            [Status.IGNORED]: 'Ignored',
            [Status.INTENT_TO_ADD]: 'Intent to Add',
            [Status.ADDED_BY_US]: 'Added by Us',
            [Status.ADDED_BY_THEM]: 'Added by Them',
            [Status.DELETED_BY_US]: 'Deleted by Us',
            [Status.DELETED_BY_THEM]: 'Deleted by Them',
            [Status.BOTH_ADDED]: 'Both Added',
            [Status.BOTH_DELETED]: 'Both Deleted',
            [Status.BOTH_MODIFIED]: 'Both Modified',
        };
        return statusMap[status] || 'Unknown';
    }

    /**
     * Checks if there are any uncommitted changes.
     */
    hasUncommittedChanges(): boolean {
        const repo = this.getRepository();
        if (!repo) {
            return false;
        }
        
        const state = repo.state;
        return (
            state.workingTreeChanges.length > 0 ||
            state.indexChanges.length > 0 ||
            state.mergeChanges.length > 0
        );
    }
}
