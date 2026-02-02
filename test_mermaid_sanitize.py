#!/usr/bin/env python3
"""Test Mermaid sanitization function - Improved Version"""

import re

def _sanitize_mermaid(mermaid_code: str) -> str:
    """
    Sanitize Mermaid diagram code to fix common syntax errors.
    Handles unquoted node labels containing special characters and 
    prevents double-sanitization of nested bracket shapes.
    """
    if not mermaid_code:
        return mermaid_code
    
    def needs_quoting(text: str) -> bool:
        """Check if text contains special characters requiring quotes"""
        if not text:
            return False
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
    
    placeholders = {}
    temp_code = mermaid_code
    
    # 1. Replace nodes with placeholders to avoid double-processing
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
        temp_code = re.sub(pattern_str, replace_node, temp_code)

    # 2. Also sanitize labels on arrows
    def replace_edge_label(match):
        ph_id = len(placeholders)
        ph = f"__EDGE_PH_{ph_id}__"
        edge_type = match.group(1)
        label = match.group(2)
        placeholders[ph] = f'{edge_type}|{sanitize_label(label)}|'
        return ph
    temp_code = re.sub(r'(-->|---|-.-|==>)\|(.+?)\|', replace_edge_label, temp_code)
    
    # 3. Restore placeholders
    final_code = temp_code
    for ph, content in placeholders.items():
        final_code = final_code.replace(ph, content)
        
    return final_code

# Test cases
test_cases = [
    ("A[User Service]", "A[User Service]", "Basic label with space"),
    ("A[User Service (API)]", 'A["User Service (API)"]', "Label with parentheses"),
    ("B[config.yaml]", 'B["config.yaml"]', "Label with dot"),
    ('C["Already Quoted"]', 'C["Already Quoted"]', "Already quoted"),
    ("D[File: app.js]", 'D["File: app.js"]', "Label with colon and dot"),
    ("E[(Database (Mongo))]", 'E[("Database (Mongo)")]', "Nested brackets (Database)"),
    ("F([Stadium Shape])", 'F(["Stadium Shape"])', "Stadium shape with spaces"),
    ("G -->|Label with (parens)| H", 'G -->|"Label with (parens)"| H', "Arrow label with parens"),
    ("I((Circle))", "I((Circle))", "Circle shape (no special chars in label)"),
]

print("Testing Improved Mermaid Sanitization:\n")
for original, expected, desc in test_cases:
    result = _sanitize_mermaid(original)
    status = "✓" if result == expected else "✗"
    print(f"{status} {desc}:")
    print(f"  Input:    {original}")
    if result != expected:
        print(f"  Expected: {expected}")
    print(f"  Got:      {result}")
    print()
