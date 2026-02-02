"""
Repository Analyzer Module
Provides AI-powered code analysis for Git repositories
"""

import os
import re
import json
import shutil
import tempfile
import subprocess
import logging
import time
from typing import Dict, List, Optional, Tuple
from pathlib import Path
import requests
from config import Config

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


def load_prompts() -> Dict[str, str]:
    """Load prompts from external files in the prompts directory"""
    prompts_dir = Path(__file__).parent / "prompts"
    prompts = {}
    
    prompt_files = {
        "overview": "overview.txt",
        "api_analysis": "api_analysis.txt",
        "ai_report": "ai_report.txt",
        "api_flows": "api_flows.txt",
        "system_prompt": "system_prompt.txt",
        "api_gen_system": "api_gen_system.txt",
        "flows_hint": "flows_hint.txt"
    }
    
    for key, filename in prompt_files.items():
        filepath = prompts_dir / filename
        try:
            if filepath.exists():
                prompts[key] = filepath.read_text(encoding='utf-8')
                logger.info(f"✓ Loaded prompt: {filename}")
            else:
                # Fallback to empty prompt if file doesn't exist
                prompts[key] = ""
                logger.warning(f"⚠ Prompt file not found: {filepath}")
        except Exception as e:
            prompts[key] = ""
            logger.error(f"✗ Error loading prompt {filename}: {e}")
    
    return prompts


# Load prompts from files
PROMPTS = load_prompts()


class RepositoryAnalyzer:
    """Handles Git repository cloning and AI-powered analysis"""
    
    def __init__(self):
        self.base_url = Config.OPENAI_BASE_URL
        self.api_key = Config.OPENAI_API_KEY
        self.model = Config.OPENAI_MODEL
        self.temp_dir = None
        # Ensure project-local temp directory exists
        self.clone_base_dir = Path(__file__).parent / "temp"
        self.clone_base_dir.mkdir(exist_ok=True)
        
    def _call_ai(self, prompt: str, system_prompt: Optional[str] = None) -> str:
        """Make API call to OpenAI-compatible endpoint"""
        if not self.api_key:
            raise ValueError("OPENAI_API_KEY not configured")
            
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json"
        }
        
        if system_prompt is None:
            system_prompt = PROMPTS.get("system_prompt", "You are a specialized code analysis AI.")
            
        payload = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": prompt}
            ],
            "temperature": 0.3,
            "max_tokens": 8000
        }
        
        try:
            logger.info(f"☎ Calling AI API ({self.model})...")
            # Ensure no double slashes in URL
            api_endpoint = f"{self.base_url.rstrip('/')}/chat/completions"
            response = requests.post(
                api_endpoint,
                headers=headers,
                json=payload,
                timeout=120
            )
            
            if response.status_code != 200:
                logger.error(f"❌ AI API returned error {response.status_code}: {response.text}")
                
            response.raise_for_status()
            data = response.json()
            logger.info("✓ AI response received")
            return data['choices'][0]['message']['content'].strip()
        except Exception as e:
            logger.error(f"❌ AI API call failed: {str(e)}")
            raise Exception(f"AI API call failed: {str(e)}")
    
    def _clone_repository(self, repo_url: str, branch: str = "master") -> str:
        """Clone a Git repository to a temporary directory"""
        self.temp_dir = tempfile.mkdtemp(prefix="repo_analysis_", dir=str(self.clone_base_dir))
        
        # Normalize URL (handle various formats)
        clean_url = self._normalize_url(repo_url)
        logger.info(f"🚀 Starting clone: {clean_url} (branch: {branch})")
        
        try:
            # Clone with depth 1 for faster cloning
            result = subprocess.run(
                ["git", "clone", "--depth", "1", "--branch", branch, clean_url, self.temp_dir],
                capture_output=True,
                text=True,
                timeout=120
            )
            
            if result.returncode != 0:
                logger.warning(f"⚠ Branch {branch} clone failed, trying default branch...")
                # Try without branch specification (use default)
                result = subprocess.run(
                    ["git", "clone", "--depth", "1", clean_url, self.temp_dir],
                    capture_output=True,
                    text=True,
                    timeout=120
                )
                
                if result.returncode != 0:
                    logger.error(f"✗ Git clone failed: {result.stderr}")
                    raise Exception(f"Git clone failed: {result.stderr}")
            
            logger.info("✓ Repository cloned successfully")
            return self.temp_dir
        except subprocess.TimeoutExpired:
            logger.error("✗ Repository clone timed out")
            raise Exception("Repository clone timed out")
        except Exception as e:
            logger.error(f"✗ Error during clone: {str(e)}")
            self.cleanup()
            raise e
    
    def _normalize_url(self, url: str) -> str:
        """Normalize Git repository URL"""
        url = url.strip()
        
        # Handle GitHub shortcuts
        if url.startswith("github.com/"):
            url = f"https://{url}"
        elif url.startswith("gitlab.com/"):
            url = f"https://{url}"
        elif url.startswith("bitbucket.org/"):
            url = f"https://{url}"
            
        # Ensure .git suffix for HTTPS URLs
        if url.startswith("https://") and not url.endswith(".git"):
            url = url + ".git"
            
        return url
    
    def _get_file_tree(self, repo_path: str, max_depth: int = 4) -> str:
        """Generate a file tree structure"""
        tree_lines = []
        repo_path = Path(repo_path)
        
        def walk_dir(path: Path, prefix: str = "", depth: int = 0):
            if depth > max_depth:
                return
                
            # Skip hidden directories and common non-essential dirs
            skip_dirs = {'.git', 'node_modules', 'venv', '__pycache__', '.venv', 
                        'dist', 'build', '.idea', '.vscode', 'vendor', 'target'}
            
            try:
                entries = sorted(path.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
            except PermissionError:
                return
                
            dirs = [e for e in entries if e.is_dir() and e.name not in skip_dirs and not e.name.startswith('.')]
            files = [e for e in entries if e.is_file() and not e.name.startswith('.')]
            
            for i, entry in enumerate(dirs[:20]):  # Limit directories
                connector = "├── " if i < len(dirs) - 1 or files else "└── "
                tree_lines.append(f"{prefix}{connector}{entry.name}/")
                extension = "│   " if i < len(dirs) - 1 or files else "    "
                walk_dir(entry, prefix + extension, depth + 1)
                
            for i, entry in enumerate(files[:30]):  # Limit files per directory
                connector = "└── " if i == len(files) - 1 else "├── "
                tree_lines.append(f"{prefix}{connector}{entry.name}")
        
        tree_lines.append(repo_path.name + "/")
        walk_dir(repo_path)
        
        return "\n".join(tree_lines[:200])  # Limit total lines
    
    def _get_code_samples(self, repo_path: str, max_files: int = 15, max_chars: int = 50000) -> str:
        """Extract code samples from key files"""
        repo_path = Path(repo_path)
        samples = []
        total_chars = 0
        
        # Priority file patterns
        priority_patterns = [
            '**/main.py', '**/app.py', '**/index.py', '**/server.py',
            '**/main.js', '**/index.js', '**/app.js', '**/server.js',
            '**/main.ts', '**/index.ts', '**/app.ts',
            '**/Main.java', '**/Application.java',
            '**/main.go', '**/Cargo.toml', '**/package.json',
            '**/routes*.py', '**/api*.py', '**/views*.py',
            '**/routes*.js', '**/api*.js', '**/controllers/*.js',
            '**/README.md', '**/setup.py', '**/requirements.txt',
            '**/openapi.yaml', '**/swagger.yaml', '**/openapi.json'
        ]
        
        # Extensions to include
        code_extensions = {'.py', '.js', '.ts', '.java', '.go', '.rs', '.rb', 
                         '.php', '.yaml', '.yml', '.json', '.md', '.toml'}
        
        found_files = set()
        
        # First, find priority files
        for pattern in priority_patterns:
            for file_path in repo_path.glob(pattern):
                if file_path.is_file() and len(found_files) < max_files:
                    found_files.add(file_path)
        
        # Then, find other important files
        for ext in code_extensions:
            if len(found_files) >= max_files:
                break
            for file_path in repo_path.rglob(f"*{ext}"):
                if file_path.is_file() and file_path not in found_files:
                    # Skip node_modules, venv, etc.
                    if any(skip in str(file_path) for skip in ['node_modules', 'venv', '.git', '__pycache__']):
                        continue
                    found_files.add(file_path)
                    if len(found_files) >= max_files:
                        break
        
        for file_path in found_files:
            if total_chars >= max_chars:
                break
                
            try:
                relative_path = file_path.relative_to(repo_path)
                content = file_path.read_text(encoding='utf-8', errors='ignore')[:5000]
                
                sample = f"\n### File: {relative_path}\n```\n{content}\n```\n"
                samples.append(sample)
                total_chars += len(sample)
            except Exception:
                continue
                
        return "\n".join(samples)
    
    def _find_api_spec(self, repo_path: str) -> Optional[Dict]:
        """Search for existing OpenAPI/Swagger or RAML specification files"""
        repo_path = Path(repo_path)
        patterns = [
            ('**/openapi.yaml', 'openapi'), ('**/openapi.yml', 'openapi'), ('**/openapi.json', 'openapi'),
            ('**/swagger.yaml', 'openapi'), ('**/swagger.yml', 'openapi'), ('**/swagger.json', 'openapi'),
            ('**/api-spec.yaml', 'openapi'), ('**/api-spec.yml', 'openapi'),
            ('**/docs/openapi*', 'openapi'), ('**/spec/openapi*', 'openapi'),
            ('**/*.raml', 'raml'), ('**/api.raml', 'raml'), ('**/main.raml', 'raml')
        ]
        
        for pattern, spec_type in patterns:
            for file_path in repo_path.glob(pattern):
                if file_path.is_file():
                    try:
                        return {
                            "content": file_path.read_text(encoding='utf-8'),
                            "type": spec_type,
                            "filename": file_path.name
                        }
                    except Exception:
                        continue
        return None
    
    def _find_route_definitions(self, repo_path: str) -> str:
        """Extract route definitions for API analysis"""
        repo_path = Path(repo_path)
        routes = []
        
        # Patterns that typically contain routes
        route_patterns = [
            '**/routes*.py', '**/views*.py', '**/api*.py', '**/urls.py',
            '**/routes*.js', '**/api*.js', '**/router*.js',
            '**/routes*.ts', '**/api*.ts', '**/router*.ts',
            '**/controller*.java', '**/Controller.java',
            '**/*Controller.go', '**/routes.go'
        ]
        
        for pattern in route_patterns:
            for file_path in repo_path.glob(pattern):
                if file_path.is_file():
                    try:
                        content = file_path.read_text(encoding='utf-8', errors='ignore')[:3000]
                        routes.append(f"### {file_path.name}:\n{content}")
                    except Exception:
                        continue
        
        return "\n".join(routes[:5])  # Limit to 5 files
    
    def analyze_repository(self, repo_url: str, branch: str = "master") -> Dict:
        """Main analysis entry point"""
        result = {
            "status": "processing",
            "repo_url": repo_url,
            "branch": branch,
            "overview": None,
            "api_spec": None,
            "ai_report": None,
            "api_flows": None,
            "errors": []
        }
        
        try:
            # Clone repository
            repo_path = self._clone_repository(repo_url, branch)
            
            # Get file tree and code samples
            logger.info("📂 Generating file structure and extracting code samples...")
            file_tree = self._get_file_tree(repo_path)
            code_samples = self._get_code_samples(repo_path)
            logger.info(f"✓ Extracted {len(code_samples)} bytes of code samples")
            
            # Stage 1: Overview Analysis
            try:
                logger.info("🧠 Stage 1/4: Analyzing project overview...")
                overview_prompt = PROMPTS["overview"].replace(
                    "{file_tree}", file_tree
                ).replace(
                    "{code_samples}", code_samples
                )
                overview_response = self._call_ai(overview_prompt)
                overview_response = self._extract_json(overview_response)
                result["overview"] = json.loads(overview_response)
                logger.info("✓ Stage 1 complete")
            except Exception as e:
                logger.error(f"✗ Overview analysis failed: {str(e)}")
                result["errors"].append(f"Overview analysis failed: {str(e)}")
            
            # Stage 2: API Documentation
            try:
                logger.info("🔌 Stage 2/4: Searching for API specifications...")
                api_info = self._find_api_spec(repo_path)
                
                if api_info:
                    logger.info(f"✓ Found existing {api_info['type'].upper()} spec: {api_info['filename']}")
                    result["api_spec"] = {
                        "source": "existing",
                        "type": api_info["type"],
                        "filename": api_info["filename"],
                        "spec": api_info["content"]
                    }
                else:
                    logger.info("ℹ No spec found. Attempting AI generation from code...")
                    routes = self._find_route_definitions(repo_path)
                    
                    api_gen_prompt = PROMPTS["api_analysis"].replace(
                        "{code_samples}", code_samples
                    ).replace(
                        "{routes}", routes
                    )
                    
                    generated_spec = self._call_ai(
                        api_gen_prompt, 
                        system_prompt=PROMPTS.get("api_gen_system", "You are an expert API developer.")
                    )
                    
                    # Clean up markdown if AI ignored instruction
                    generated_spec = self._clean_markdown(generated_spec)
                    
                    if "NO_APIS_FOUND" in generated_spec:
                        logger.info("ℹ AI found no REST endpoints to generate spec.")
                        result["api_spec"] = {
                            "source": "none",
                            "message": "No OpenAPI or RAML specifications found, and no identifiable REST endpoints detected for generation."
                        }
                    else:
                        logger.info("✨ AI successfully generated OpenAPI specification")
                        result["api_spec"] = {
                            "source": "generated",
                            "type": "openapi",
                            "filename": "generated-openapi.yaml",
                            "spec": generated_spec
                        }
                logger.info("✓ Stage 2 complete")
            except Exception as e:
                logger.error(f"✗ API spec logic failed: {str(e)}")
                result["errors"].append(f"API specification phase failed: {str(e)}")
            
            # Stage 3: AI Report
            try:
                logger.info("📊 Stage 3/4: Generating AI intelligence report...")
                report_prompt = PROMPTS["ai_report"].replace(
                    "{file_tree}", file_tree
                ).replace(
                    "{code_samples}", code_samples
                )
                report_response = self._call_ai(report_prompt)
                report_response = self._extract_json(report_response)
                result["ai_report"] = json.loads(report_response)
                logger.info("✓ Stage 3 complete")
            except Exception as e:
                logger.error(f"✗ AI report generation failed: {str(e)}")
                result["errors"].append(f"AI report generation failed: {str(e)}")
            
            # Stage 4: API Flows
            try:
                logger.info("🎬 Stage 4/4: Analyzing API flows and generating diagrams...")
                flows_prompt = PROMPTS["api_flows"].replace(
                    "{file_tree}", file_tree
                ).replace(
                    "{code_samples}", code_samples
                )
                # Appending a hint to ensure valid JSON and avoid truncation
                flows_prompt += f"\n{PROMPTS.get('flows_hint', '')}"
                flows_response = self._call_ai(flows_prompt)
                flows_response = self._extract_json(flows_response)
                result["api_flows"] = json.loads(flows_response)
                
                # Sanitize diagrams for each flow
                for i, flow in enumerate(result["api_flows"].get("flows", [])):
                    if "mermaid" in flow:
                        flow["mermaid"] = self._sanitize_mermaid(flow["mermaid"])
                
                logger.info(f"✓ Stage 4 complete ({len(result['api_flows'].get('flows', []))} flows found)")
            except Exception as e:
                logger.error(f"✗ API flows analysis failed: {str(e)}")
                # We don't want to fail the whole analysis if flows fail
                result["api_flows"] = {"flows": []}
            
            result["status"] = "completed"
            logger.info("✨ Repository analysis fully completed!")
            
        except Exception as e:
            logger.error(f"💥 Global analysis failure: {str(e)}")
            result["status"] = "failed"
            result["errors"].append(str(e))
        finally:
            self.cleanup()
            
        return result
    
    def _extract_json(self, text: str) -> str:
        """Extract and sanitize JSON from AI response with robust repair logic"""
        # 1. Basic markdown cleanup
        text = re.sub(r'^```(?:json)?\s*', '', text, flags=re.MULTILINE)
        text = re.sub(r'```\s*$', '', text, flags=re.MULTILINE)
        text = text.strip()
        
        # 2. Extract potential JSON object (look for the largest balanced { ... })
        start = text.find('{')
        end = text.rfind('}')
        if start == -1 or end == -1 or end < start:
            return text
            
        json_text = text[start:end+1]
        
        # 3. Handle unescaped newlines within strings
        # This is a common issue where AI returns: "key": "line1
        # line2"
        # We find content between " and " and replace real newlines with \n
        def escape_newlines(m):
            return m.group(0).replace('\n', '\\n').replace('\r', '\\r')
        
        # Match "content" while handling escaped quotes \"
        # Regex: " followed by (anything not " or \ OR any \.) repeated, followed by "
        json_text = re.sub(r'"[^"\\]*(?:\\.[^"\\]*)*"', escape_newlines, json_text)

        # 4. Basic cleanup for common AI JSON mistakes
        json_text = re.sub(r',\s*\}', '}', json_text)
        json_text = re.sub(r',\s*\]', ']', json_text)
        
        # 5. Robust Truncation Repair
        try:
            json.loads(json_text)
            return json_text
        except json.JSONDecodeError as e:
            logger.warning(f"⚠ JSON decode failed initially at {e.pos}: {e.msg}. Attempting repair...")
            
            # Try to close any open strings
            if json_text.count('"') % 2 != 0:
                json_text += '"'
            
            # Simple bracket balancing
            for _ in range(10):
                try:
                    json.loads(json_text)
                    logger.info("✓ JSON successfully repaired")
                    return json_text
                except:
                    open_braces = json_text.count('{')
                    close_braces = json_text.count('}')
                    open_brackets = json_text.count('[')
                    close_brackets = json_text.count(']')
                    
                    if open_brackets > close_brackets:
                        json_text += ']'
                    elif open_braces > close_braces:
                        json_text += '}'
                    else:
                        break
            logger.error(f"✗ JSON repair failed. Original error: {e}")
            return json_text
            
    def _clean_markdown(self, text: str) -> str:
        """Remove markdown code blocks and extra whitespace"""
        # Remove ```yaml ... ``` or ```json ... ``` or just ``` ... ```
        text = re.sub(r'^```(?:[a-zA-Z]+)?\s*', '', text, flags=re.MULTILINE)
        text = re.sub(r'```\s*$', '', text, flags=re.MULTILINE)
        return text.strip()
    
    def _sanitize_mermaid(self, diagram_code: str) -> str:
        """
        Sanitize diagram code to fix common syntax errors.
        """
        if not diagram_code:
            return diagram_code
        
        
        def needs_quoting(text: str) -> bool:
            """Check if text contains special characters requiring quotes"""
            if not text:
                return False
            # If already quoted, don't double quote
            if text.startswith('"') and text.endswith('"'):
                return False
            # Check for special chars or spaces
            special_chars = ['(', ')', '[', ']', '{', '}', ':', '/', '.', ',', '"', "'", ' ', '&', '#', ';', '$']
            return any(char in text for char in special_chars)
        
        def sanitize_label(label: str) -> str:
            """Ensure a label is properly quoted and escaped if needed"""
            if not label:
                return ""
            if needs_quoting(label):
                # Escape existing quotes
                escaped = label.replace('"', '\\"')
                return f'"{escaped}"'
            return label

        # Node patterns - mapped from shape to their bracket pairs
        # We match most complex/doubled brackets first to avoid partial matches
        shapes = [
            (r'(\w+)(\(\[)(.*?)(\]\))'),  # Stadium ([...])
            (r'(\w+)(\[\[)(.*?)(\]\])'),  # Subroutine [[...]]
            (r'(\w+)(\[\()(.*?)(\)\])'),  # Database [(...)]
            (r'(\w+)(\(\()(.*?)(\)\))'),  # Circle ((...))
            (r'(\w+)(\{\{)(.*?)(\}\})'),  # Hexagon {{...}}
            (r'(\w+)(\[/)(.*?)(\/\])'),   # Parallelogram [/.../]
            (r'(\w+)(\[\\)(.*?)(\\\])'),   # Parallelogram [\...\]
            (r'(\w+)(\{)(.*?)(\})'),      # Rhombus {...}
            (r'(\w+)(\[)(.*?)(\])'),      # Square [...]
            (r'(\w+)(\()(.*?)(\))'),      # Round (...)
            (r'(\w+)(>)(.*?)(\])'),       # Asymmetric >...]
        ]
        
        # Fix common AI syntax errors
        # 1. Add newlines before control flow keywords that are incorrectly concatenated
        control_keywords = ['else', 'end', 'alt', 'opt', 'loop', 'par', 'and', 'break']
        for keyword in control_keywords:
            # Fix cases like "...text)else" -> "...text)\nelse"
            diagram_code = re.sub(rf'(\S)({keyword}\b)', r'\1\n\2', diagram_code)
        
        # 2. Fix arrow syntax issues (missing spaces)
        diagram_code = re.sub(r'(\w)(->>|-->>|-x|--x|->|-->)(\w)', r'\1 \2 \3', diagram_code)
        
        placeholders = {}
        temp_code = diagram_code
        
        # 3. Replace nodes with placeholders to avoid double-processing
        for pattern_str in shapes:
            def replace_node(match):
                ph_id = len(placeholders)
                ph = f"__NODE_PH_{ph_id}__"
                node_id = match.group(1)
                open_b = match.group(2)
                content = match.group(3)
                close_b = match.group(4)
                placeholders[ph] = f'{node_id}{open_b}{sanitize_label(content)}{close_b}'
                return ph
            
            try:
                temp_code = re.sub(pattern_str, replace_node, temp_code)
            except Exception as e:
                logger.warning(f"⚠ Failed to sanitize Mermaid shape with pattern {pattern_str}: {e}")

        # 4. Also sanitize labels on arrows: A -->|Label| B
        def replace_edge_label(match):
            ph_id = len(placeholders)
            ph = f"__EDGE_PH_{ph_id}__"
            edge_type = match.group(1)
            label = match.group(2)
            placeholders[ph] = f'{edge_type}|{sanitize_label(label)}|'
            return ph
            
        temp_code = re.sub(r'(-->|---|-.-|==>)\|(.+?)\|', replace_edge_label, temp_code)
        
        # 5. Restore placeholders
        final_code = temp_code
        for ph, content in placeholders.items():
            final_code = final_code.replace(ph, content)
            
        return final_code
    
    
    
    
    
    def cleanup(self):
        """Clean up temporary directory"""
        if self.temp_dir and os.path.exists(self.temp_dir):
            try:
                shutil.rmtree(self.temp_dir)
            except Exception:
                pass
            self.temp_dir = None


# Singleton instance
analyzer = RepositoryAnalyzer()
