#!/bin/bash

# Notification Management System - Stop Script
# This script stops the Flask application

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}  Stopping Notification Management System Application ${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

# Find and kill processes running on port 5000
PIDS=$(lsof -ti:5000 2>/dev/null)

if [ -z "$PIDS" ]; then
    echo -e "${YELLOW}No application found running on port 5000${NC}"
    exit 0
fi

# Kill the processes
echo -e "${BLUE}Stopping Flask application...${NC}"
for PID in $PIDS; do
    echo -e "${YELLOW}Killing process: $PID${NC}"
    kill -9 $PID 2>/dev/null
done

# Wait a moment
sleep 1

# Verify that the processes are stopped
if lsof -Pi :5000 -sTCP:LISTEN -t >/dev/null 2>&1; then
    echo -e "${RED}✗ Failed to stop the application${NC}"
    exit 1
else
    echo -e "${GREEN}✓ Flask application stopped successfully!${NC}"
    echo ""
fi
