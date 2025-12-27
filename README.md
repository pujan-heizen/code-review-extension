# AI Code Review

AI-powered code review for uncommitted Git changes with support for multiple AI providers (Anthropic Claude, OpenAI GPT, Google Gemini).

## Features

- **Sidebar Interface**: Clean, integrated sidebar for configuration and reviews
- **Multiple AI Providers**: Support for Anthropic, OpenAI, and Google Gemini
- **Secure API Key Storage**: API keys are stored securely in your OS keychain
- **Model Selection**: Fetch and select from available models for your provider
- **Structured Feedback**: Get quality scores, critical issues, and improvement suggestions
- **Theme Support**: Results display matches your VS Code theme

## Installation

### From VS Code Marketplace

1. Open VS Code
2. Go to Extensions (Ctrl+Shift+X / Cmd+Shift+X)
3. Search for "AI Code Review"
4. Click Install

### From VSIX

1. Download the `.vsix` file from releases
2. Open VS Code
3. Go to Extensions → ⋯ → Install from VSIX
4. Select the downloaded file

### Build from Source

```bash
git clone https://github.com/pujan-modha/code-review
cd code-review
npm install
npm run compile
```

## Quick Start

1. **Open the Sidebar**: Click the AI Code Review icon in the Activity Bar (left side)
2. **Select Provider**: Choose Anthropic, OpenAI, or Google from the dropdown
3. **Enter API Key**: Paste your API key and click Save
4. **Run Review**: Click "Run Code Review" to analyze uncommitted changes

## Setup

### Get Your API Key

#### Anthropic (Claude)
1. Go to [console.anthropic.com](https://console.anthropic.com)
2. Sign up or log in
3. Navigate to API Keys
4. Create a new API key

#### OpenAI (GPT)
1. Go to [platform.openai.com](https://platform.openai.com)
2. Sign up or log in
3. Navigate to API Keys
4. Create a new secret key

#### Google (Gemini)
1. Go to [aistudio.google.com](https://aistudio.google.com)
2. Sign up or log in
3. Get your API key

### Provider Default Models

| Provider | Default Model |
|----------|---------------|
| Anthropic | `claude-sonnet-4-20250514` |
| OpenAI | `gpt-4o-mini` |
| Google | `gemini-2.0-flash` |

## Usage

### Using the Sidebar (Recommended)

1. Click the AI Code Review icon in the Activity Bar
2. Configure your provider and API key in the sidebar
3. Click "Run Code Review" button
4. View results directly in the sidebar

### Using Commands

You can also use the Command Palette (Ctrl+Shift+P / Cmd+Shift+P):

| Command | Description |
|---------|-------------|
| `AI Code Review: Review Uncommitted Changes` | Run a code review |
| `AI Code Review: Set API Key` | Set or update your API key |
| `AI Code Review: Clear API Key` | Remove stored API key |
| `AI Code Review: Set Provider` | Change AI provider |
| `AI Code Review: Set Model` | Select a model |
| `AI Code Review: Refresh` | Refresh the sidebar |

## Configuration

Settings can be configured via VS Code Settings (Ctrl+, / Cmd+,):

| Setting | Description | Default |
|---------|-------------|---------|
| `aiCodeReview.provider` | AI provider | `anthropic` |
| `aiCodeReview.model` | Model name | `claude-sonnet-4-20250514` |
| `aiCodeReview.customEndpoint` | Custom API endpoint | (empty) |
| `aiCodeReview.maxTokens` | Max response tokens | `4096` |
| `aiCodeReview.temperature` | Creativity (0-2) | `0.3` |

### Example Settings

```json
{
  "aiCodeReview.provider": "anthropic",
  "aiCodeReview.model": "claude-sonnet-4-20250514",
  "aiCodeReview.maxTokens": 8192,
  "aiCodeReview.temperature": 0.2
}
```

## Review Output

The AI provides a comprehensive code review including:

### Summary
Brief overview of changes and overall assessment

### Files Changed
List of modified files with descriptions

### Critical Issues
Detailed breakdown of any issues found:
- File location and line numbers
- Severity level (Critical/High/Medium)
- Description and impact
- Suggested fixes with code examples

### Code Quality Scores
Four categories scored 0-10:
- **Maintainability**: Code readability and organization
- **Best Practices**: Security, performance, type safety
- **Code Structure**: File organization and imports
- **Logic Building**: Algorithm efficiency and correctness

### Overall Grade
Final A-F grade with commit recommendation

## Privacy & Security

- API keys are stored in your OS keychain (macOS Keychain, Windows Credential Manager, Linux Secret Service)
- Keys are **never** stored in settings.json or any plain text files
- Code diffs are sent directly to your chosen AI provider
- No data is stored or logged by this extension
- Your code is processed according to each AI provider's privacy policy

## Troubleshooting

### "No Git repository found"
- Ensure you have a folder open that contains a `.git` directory
- Check that Git is installed and accessible

### "No uncommitted changes found"
- Make sure you have modified files that aren't committed
- Run `git status` to verify

### "Invalid API key"
- Enter a new API key in the sidebar
- Verify your API key on the provider's dashboard
- Ensure correct provider is selected

### "Network error"
- Check your internet connection
- Verify the AI provider's API is accessible

### "Rate limit exceeded"
- Wait a few minutes and try again
- Check your usage limits on the provider's dashboard

## Output Channel

View detailed logs in the Output panel:
1. Open Output panel (View → Output)
2. Select "AI Code Review" from the dropdown

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

MIT License - see [LICENSE](LICENSE) for details.

## Acknowledgments

- Built with the [VS Code Extension API](https://code.visualstudio.com/api)
- Markdown rendering by [marked](https://github.com/markedjs/marked)
