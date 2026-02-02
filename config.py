"""
Configuration file for Event Catalogue application
"""

import os
from dotenv import load_dotenv

# Load environment variables from .env file if it exists
load_dotenv()

class Config:
    """Application configuration"""

    # MongoDB Configuration
    MONGODB_URI = os.environ.get('MONGODB_URI')
    MONGODB_DB_NAME = os.environ.get('MONGODB_DB_NAME')
    MONGODB_COLLECTION_NAME = os.environ.get('MONGODB_COLLECTION_NAME')

    # Flask Configuration
    DEBUG = os.environ.get('DEBUG', 'False').lower() == 'true'

    # OpenAI Configuration (for Repository Analysis)
    OPENAI_BASE_URL = os.environ.get('OPENAI_BASE_URL')
    OPENAI_API_KEY = os.environ.get('OPENAI_API_KEY')
    OPENAI_MODEL = os.environ.get('OPENAI_MODEL')
    
    # Repository Analysis Collection
    MONGODB_REPO_COLLECTION_NAME = os.environ.get('MONGODB_REPO_COLLECTION_NAME', 'repo_analyses')
