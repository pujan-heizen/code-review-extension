import * as vscode from 'vscode';
import { marked } from 'marked';

/**
 * Manages the webview panel for displaying code review results.
 */
export class WebviewManager {
    private panel: vscode.WebviewPanel | undefined;
    private readonly extensionUri: vscode.Uri;

    constructor(extensionUri: vscode.Uri) {
        this.extensionUri = extensionUri;
    }

    /**
     * Shows the review results in a webview panel.
     * Reuses existing panel if available.
     */
    async showReview(content: string): Promise<void> {
        // Convert markdown to HTML
        const htmlContent = await marked(content);

        if (this.panel) {
            // Reuse existing panel
            this.panel.reveal(vscode.ViewColumn.Beside);
            this.panel.webview.html = this.getWebviewContent(htmlContent);
        } else {
            // Create new panel
            this.panel = vscode.window.createWebviewPanel(
                'aiCodeReview',
                'AI Code Review',
                vscode.ViewColumn.Beside,
                {
                    enableScripts: true,
                    retainContextWhenHidden: true,
                    localResourceRoots: [this.extensionUri]
                }
            );

            this.panel.webview.html = this.getWebviewContent(htmlContent);

            // Handle panel disposal
            this.panel.onDidDispose(() => {
                this.panel = undefined;
            });
        }
    }

    /**
     * Shows an error message in the webview panel.
     */
    async showError(errorMessage: string): Promise<void> {
        const content = `
## ❌ Error

${errorMessage}

---

### Troubleshooting

1. **Check your API key**: Make sure you've set a valid API key using "AI Code Review: Set API Key"
2. **Check your internet connection**: Ensure you can reach the AI provider's API
3. **Check your model setting**: Verify the model name is correct for your provider
4. **Try again**: Sometimes API services experience temporary issues

If the problem persists, please check the extension's output channel for more details.
`;
        await this.showReview(content);
    }

    /**
     * Generates the full HTML content for the webview.
     */
    private getWebviewContent(htmlContent: string): string {
        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'none';">
    <title>AI Code Review</title>
    <style>
        :root {
            --container-padding: 20px;
            --border-radius: 6px;
        }

        body {
            font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif);
            font-size: var(--vscode-font-size, 14px);
            color: var(--vscode-foreground);
            background-color: var(--vscode-editor-background);
            padding: var(--container-padding);
            line-height: 1.6;
            max-width: 900px;
            margin: 0 auto;
        }

        h1, h2, h3, h4, h5, h6 {
            color: var(--vscode-foreground);
            margin-top: 1.5em;
            margin-bottom: 0.5em;
            font-weight: 600;
        }

        h1 { font-size: 1.8em; border-bottom: 2px solid var(--vscode-textSeparator-foreground); padding-bottom: 0.3em; }
        h2 { font-size: 1.5em; border-bottom: 1px solid var(--vscode-textSeparator-foreground); padding-bottom: 0.3em; }
        h3 { font-size: 1.25em; }
        h4 { font-size: 1.1em; }

        p {
            margin: 0.8em 0;
        }

        a {
            color: var(--vscode-textLink-foreground);
            text-decoration: none;
        }

        a:hover {
            text-decoration: underline;
        }

        code {
            font-family: var(--vscode-editor-font-family, 'Consolas', 'Monaco', 'Courier New', monospace);
            font-size: 0.9em;
            background-color: var(--vscode-textCodeBlock-background);
            padding: 0.2em 0.4em;
            border-radius: 3px;
        }

        pre {
            background-color: var(--vscode-textCodeBlock-background);
            padding: 16px;
            border-radius: var(--border-radius);
            overflow-x: auto;
            margin: 1em 0;
            border: 1px solid var(--vscode-widget-border);
        }

        pre code {
            background-color: transparent;
            padding: 0;
            font-size: 0.85em;
            line-height: 1.5;
        }

        blockquote {
            border-left: 4px solid var(--vscode-textBlockQuote-border);
            margin: 1em 0;
            padding: 0.5em 1em;
            background-color: var(--vscode-textBlockQuote-background);
            border-radius: 0 var(--border-radius) var(--border-radius) 0;
        }

        ul, ol {
            margin: 0.8em 0;
            padding-left: 2em;
        }

        li {
            margin: 0.4em 0;
        }

        table {
            border-collapse: collapse;
            width: 100%;
            margin: 1em 0;
        }

        th, td {
            border: 1px solid var(--vscode-widget-border);
            padding: 10px 14px;
            text-align: left;
        }

        th {
            background-color: var(--vscode-editor-selectionBackground);
            font-weight: 600;
        }

        tr:nth-child(even) {
            background-color: var(--vscode-list-hoverBackground);
        }

        hr {
            border: none;
            border-top: 1px solid var(--vscode-textSeparator-foreground);
            margin: 2em 0;
        }

        /* Score colors */
        .score-excellent { color: #22c55e; }
        .score-good { color: #84cc16; }
        .score-fair { color: #eab308; }
        .score-poor { color: #f97316; }
        .score-critical { color: #ef4444; }

        /* Emoji styling */
        .emoji {
            font-size: 1.1em;
            margin-right: 0.3em;
        }

        /* Severity badges */
        .severity-critical {
            background-color: #dc2626;
            color: white;
            padding: 2px 8px;
            border-radius: 4px;
            font-size: 0.8em;
            font-weight: 600;
        }

        .severity-high {
            background-color: #ea580c;
            color: white;
            padding: 2px 8px;
            border-radius: 4px;
            font-size: 0.8em;
            font-weight: 600;
        }

        .severity-medium {
            background-color: #ca8a04;
            color: white;
            padding: 2px 8px;
            border-radius: 4px;
            font-size: 0.8em;
            font-weight: 600;
        }

        /* Summary box */
        .summary-box {
            background-color: var(--vscode-editor-selectionBackground);
            border: 1px solid var(--vscode-widget-border);
            border-radius: var(--border-radius);
            padding: 16px;
            margin: 1em 0;
        }

        /* Grade display */
        .grade {
            font-size: 2em;
            font-weight: bold;
            display: inline-block;
            padding: 8px 16px;
            border-radius: var(--border-radius);
            margin: 0.5em 0;
        }

        .grade-a { background-color: #22c55e; color: white; }
        .grade-b { background-color: #84cc16; color: white; }
        .grade-c { background-color: #eab308; color: black; }
        .grade-d { background-color: #f97316; color: white; }
        .grade-f { background-color: #ef4444; color: white; }

        /* Loading state */
        .loading {
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 40px;
            color: var(--vscode-descriptionForeground);
        }

        .loading::before {
            content: '';
            width: 20px;
            height: 20px;
            border: 2px solid var(--vscode-progressBar-background);
            border-top-color: transparent;
            border-radius: 50%;
            animation: spin 1s linear infinite;
            margin-right: 10px;
        }

        @keyframes spin {
            to { transform: rotate(360deg); }
        }

        /* Scrollbar styling */
        ::-webkit-scrollbar {
            width: 10px;
            height: 10px;
        }

        ::-webkit-scrollbar-track {
            background: var(--vscode-scrollbarSlider-background);
        }

        ::-webkit-scrollbar-thumb {
            background: var(--vscode-scrollbarSlider-hoverBackground);
            border-radius: 5px;
        }

        ::-webkit-scrollbar-thumb:hover {
            background: var(--vscode-scrollbarSlider-activeBackground);
        }
    </style>
</head>
<body>
    ${htmlContent}
</body>
</html>`;
    }

    /**
     * Disposes of the webview panel.
     */
    dispose(): void {
        if (this.panel) {
            this.panel.dispose();
            this.panel = undefined;
        }
    }
}
