# Notification Management System

A modern web application for managing and visualizing notification configurations with multi-channel support. Features MongoDB integration with automatic fallback to sample data.

## ✨ Features

- **Event Configuration Management**: View and manage 20+ pre-configured event templates
- **Multi-Channel Support**: EMAIL, SMS, PUSH, and IN-APP notifications
- **Beautiful Modal UI**: Modern, responsive interface with popup event details
- **MongoDB Integration**: Persistent storage with automatic fallback to sample data
- **Enrichment Handlers**: Configure data enrichment pipelines for each channel
- **Dispatcher Configuration**: Vendor-specific message dispatch with pre/post processors
- **Source System Filtering**: Filter events by source system (USER_SERVICE, ORDER_SERVICE, etc.)
- **Search Functionality**: Quick search across event names and descriptions
- **No Build Required**: Pure HTML, CSS, and JavaScript - just run and go!

## 📁 Project Structure

```
Event-Catalogue/
├── app.py                      # Flask application entry point
├── config.py                   # Configuration settings
├── database.py                 # MongoDB connection and utilities
├── repository_analyzer.py      # AI-powered repository analysis
├── start.sh                   # Startup script
├── requirements.txt            # Python dependencies
├── README.md                   # This file
├── .env                        # Environment configuration
├── data/
│   └── sample_api_spec.yaml    # Sample OpenAPI specification
├── prompts/
│   └── *.txt                   # AI prompts for analysis
├── static/
│   ├── css/
│   │   └── styles.css          # Application styles
│   └── js/
│       └── app.js              # Frontend JavaScript
├── templates/
│   └── index.html              # Main HTML template
└── venv/                       # Python virtual environment
```

## 🚀 Quick Start

### Prerequisites

1. **MongoDB** must be running with your event data
2. **Python 3.8+** installed

### Setup

```bash
# 1. Install and start MongoDB (choose one)
# macOS:
brew install mongodb-community && brew services start mongodb-community

# Docker:
docker run -d -p 27017:27017 --name mongodb mongo:latest

# 2. Configure environment
cp .env.example .env
# Edit .env with your MongoDB connection details

# 3. Install dependencies
pip install -r requirements.txt

# 4. Start application
python app.py
```

### Option 3: Use Startup Script

```bash
# Make executable and run
chmod +x start.sh
./start.sh
```

The startup script automatically:
- Checks MongoDB status
- Offers to initialize database if needed
- Starts the Flask application

## 📡 API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/` | GET | Main application page |
| `/api/events` | GET | Get all events (JSON) |
| `/api/events/<id>` | GET | Get specific event by ID |
| `/api/health` | GET | Health check and database status |

## 🎯 Features Walkthrough

### Navigation
- **Left Sidebar**: Navigate between sections (Events Configurations, API Documentation)
- **Collapsible Menu**: Expand/collapse navigation sections

### Notification Grid View
- **Search Bar**: Search events by name, description, or source system
- **Source System Filters**: Filter by source system (USER_SERVICE, ORDER_SERVICE, etc.)
- **Event Cards**: Click any card to view detailed information in modal popup
- **Channel Indicators**: See which channels are enabled (EMAIL, PUSH, SMS, IN_APP)
- **Status Badges**: Active/Inactive and Batch/Real-time indicators

### Event Details Modal
- **Popup Interface**: Clean modal popup with backdrop blur effect
- **Event Header**: Name, description, source system, status badges
- **Common Enrichment**: Handlers shared across all channels with @handler notation
- **Channel Configurations**:
  - Vendor/dispatcher information with emoji logos
  - Pre-processors pipeline (blue theme)
  - Post-processors pipeline (green theme)
  - Channel-specific enrichment handlers
  - Message templates with variable highlighting
- **Expandable Sections**: Collapsible sections for organized viewing

## 🎨 Design Highlights

### Soft UI Design System
- **Color Palette**: Purple gradient theme (#667eea to #764ba2)
- **Glassmorphism**: Translucent elements with backdrop blur
- **Soft Shadows**: Subtle shadow effects for depth
- **Smooth Animations**: All transitions are smooth and polished

### Channel Color Coding
- **EMAIL**: Green (#10b981)
- **PUSH**: Blue (#3b82f6)
- **SMS**: Orange (#f59e0b)
- **INAPP**: Purple (#8b5cf6)

### Priority System
- **High**: Red badges (#dc2626)
- **Medium**: Amber badges (#d97706)
- **Low**: Green badges (#16a34a)

## 📊 Sample Data

The application includes 20 pre-configured events across 8 source systems:

**User Service** (5 events):
- WELCOME, PASSWORD_RESET, ACCOUNT_VERIFICATION, ACCOUNT_DEACTIVATION, PRICE_DROP_ALERT

**Order Service** (7 events):
- PAYMENT_CONFIRMED, ORDER_SHIPPED, ORDER_DELIVERED, INVOICE_GENERATED, SHIPPING_DELAYED, REFUND_PROCESSED, PRODUCT_REVIEW_REQUEST

**Auth Service** (3 events):
- SECURITY_ALERT, TWO_FACTOR_AUTH, PROMOTIONAL_OFFER

**Other Services**:
- Subscription renewals, Cart abandonment, Appointment reminders, Feedback requests, Loyalty points

## 🔧 Configuration

### MongoDB Connection
Edit `.env` file:
```bash
MONGODB_URI=mongodb://localhost:27017/
MONGODB_DB_NAME=event_catalogue
MONGODB_COLLECTION_NAME=events
MONGODB_REPO_COLLECTION_NAME=repo_analyses
```

### Add Events to Database
Use MongoDB directly or your application's API:
```bash
# Using MongoDB shell
mongosh event_catalogue
db.events.insertOne({ eventName: "NEW_EVENT", ... })

# Or use the application's create event API
curl -X POST http://localhost:5000/api/events/create \
  -H "Content-Type: application/json" \
  -d '{"eventName": "NEW_EVENT", ...}'
```

### Modify Styles
Edit [static/css/styles.css](static/css/styles.css:1492-1578) - pure CSS, easy to customize

### Update UI
- HTML: [templates/index.html](templates/index.html)
- JavaScript: [static/js/app.js](static/js/app.js)

## 💻 Technology Stack

- **Backend**: Python 3.x + Flask 3.0.0
- **Database**: MongoDB 7.0+ (PyMongo 4.6.1)
- **Frontend**:
  - HTML5 (semantic markup)
  - CSS3 (pure vanilla CSS, no preprocessors)
  - JavaScript ES6+ (no frameworks, no jQuery)
- **Icons**: Heroicons SVG icons (embedded inline)
- **Design**: Soft UI Design System with modal popups

## 🌐 Browser Compatibility

Tested and working on:
- Chrome 90+
- Firefox 88+
- Safari 14+
- Edge 90+

**Total application code**: ~50 KB (excluding Python dependencies)

## 🔍 Why This Approach?

✅ **No Build Process**: No webpack, no babel, no compilation
✅ **Easy to Understand**: Pure HTML, CSS, JS - standard web technologies
✅ **Fast Development**: Edit and refresh - changes appear immediately
✅ **Lightweight**: Minimal dependencies (just Flask!)
✅ **Easy Deployment**: Copy files and run - that's it
✅ **Easy to Customize**: No framework-specific knowledge required
✅ **Production Ready**: Can easily scale with proper WSGI server

## 🚨 Troubleshooting

### Port 5000 already in use?
```bash
# Find and kill the process
lsof -ti:5000 | xargs kill -9

# Or run on a different port
# Edit app.py and change: app.run(debug=True, port=5001)
```

### Virtual environment issues?
```bash
# Remove and recreate
rm -rf venv
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

## 🚀 Production Deployment

### Current Setup (Development)
- Flask built-in development server
- Data stored in Python file (in-memory)
- Debug mode enabled

### For Production
1. Use a WSGI server (Gunicorn, uWSGI)
2. Connect to a real database (MongoDB, PostgreSQL)
3. Add authentication/authorization
4. Implement CRUD operations
5. Add proper logging
6. Enable HTTPS
7. Add environment-based configuration

## 📝 Licensing & Open Source

This project is built entirely using open-source components and standards. Below is a summary of the major libraries and their licenses:

| Component | Purpose | License | Cost |
| :--- | :--- | :--- | :--- |
| **Flask** | Web Server | BSD-3-Clause | $0 |
| **Stoplight Elements** | API Portal | Apache 2.0 | $0 |
| **PyMongo** | Database Connectivity | Apache 2.0 | $0 |
| **Inter Font** | Typography | SIL OFL | $0 |
| **Heroicons** | UI Icons | MIT | $0 |

All components are free for personal, educational, and commercial use.

---

**Built with ❤️ using Python Flask, HTML, CSS, and JavaScript**

No frameworks. No build tools. Just pure web development.
