# Prompts Directory

This folder contains all AI prompts used for repository analysis. Each prompt is stored in a separate file for better organization and maintainability.

## Prompt Files

| File | Purpose |
|------|---------|
| `overview.txt` | Generates comprehensive codebase overview including architecture, features, and modules |
| `api_analysis.txt` | Analyzes code for REST APIs and generates OpenAPI 3.0 specifications |
| `security_audit.txt` | Performs security vulnerability analysis and best practices assessment |
| `ai_report.txt` | Generates actionable insights, quality scores, and improvement recommendations |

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
