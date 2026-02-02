#!/bin/bash

# Notification Management System - Startup Script
# This script checks MongoDB status and starts the Flask application

set -e

echo "============================================================"
echo "Notification Management System - Startup Script"
echo "============================================================"
echo ""

# Activate virtual environment
if [ -d "venv" ]; then
    echo "✓ Activating virtual environment..."
    source venv/bin/activate
else
    echo "✗ Virtual environment not found!"
    echo "  Run: python -m venv venv && source venv/bin/activate && pip3 install -r requirements.txt"
    exit 1
fi

# Check if MongoDB is running
echo "Checking MongoDB status..."
if nc -z localhost 27017 2>/dev/null; then
    echo "✓ MongoDB is running on port 27017"


else
    echo "⚠ MongoDB is not running on port 27017"
    echo ""
    echo "The app will use sample data as fallback."
    echo ""
    echo "To use MongoDB:"
    echo "  macOS:  brew services start mongodb-community"
    echo "  Linux:  sudo systemctl start mongod"
    echo "  Docker: docker run -d -p 27017:27017 --name mongodb mongo:latest"
    echo ""
    read -p "Continue without MongoDB? (y/n) " -n 1 -r
    echo ""
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        exit 1
    fi
fi

# Start Flask application
echo ""
echo "Starting Flask application..."
echo "============================================================"
python app.py
