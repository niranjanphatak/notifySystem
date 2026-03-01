# Prompts Directory

This folder contains all AI prompts used for repository analysis. Each prompt is stored in a separate file for better organization and maintainability.

## Prompt Files

| File | Purpose |
|------|---------|
| `system_prompt.txt` | Default system prompt used for all AI calls |
| `overview.txt` | Generates comprehensive codebase overview including architecture, features, and modules |
| `api_analysis.txt` | Analyzes code for REST APIs and generates OpenAPI 3.0 specifications |
| `api_gen_system.txt` | System prompt specifically for API specification generation |
| `ai_report.txt` | Generates actionable insights, quality scores, and improvement recommendations |
| `api_flows.txt` | Generates Mermaid v10.9.5 sequence diagrams for API interaction flows |
| `flows_hint.txt` | Additional hints appended to the API flows prompt for better results |

## Usage

These prompts are loaded by `repository_analyzer.py` and use placeholder variables:
- `{file_tree}` - Directory structure of the repository
- `{code_samples}` - Extracted code from key files
- `{routes}` - Detected route definitions (API analysis only)

## Customization

You can modify these prompts to:
- Adjust the analysis focus
- Change output format
- Add domain-specific checks
- Include additional analysis stages
