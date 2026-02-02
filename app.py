from flask import Flask, render_template, jsonify, request
from config import Config
from database import get_all_events, get_event_by_id, count_events, get_source_systems, save_event, get_handlers, get_metadata, db
import logging

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = Flask(__name__)
app.config.from_object(Config)

# Store for analysis results (in production, use database)
analysis_cache = {}

@app.route('/')
def index():
    """Render main application page"""
    return render_template('index.html')

@app.route('/api/events')
def get_events():
    """
    Get events with pagination and filtering
    Query params:
        - skip: Number of events to skip (default: 0)
        - limit: Maximum events to return (default: 10)
        - search: Search query string
        - source_system: Filter by source system
    """
    try:
        skip = int(request.args.get('skip', 0))
        limit = int(request.args.get('limit', 10))
        search_query = request.args.get('search', '').strip()
        source_system = request.args.get('source_system', 'all')

        # Validate parameters
        skip = max(0, skip)
        limit = max(1, min(100, limit))  # Max 100 events per request

        # Get events and total count
        events = get_all_events(
            skip=skip,
            limit=limit,
            search_query=search_query if search_query else None,
            source_system=source_system if source_system != 'all' else None
        )

        total = count_events(
            search_query=search_query if search_query else None,
            source_system=source_system if source_system != 'all' else None
        )

        return jsonify({
            'events': events,
            'total': total,
            'skip': skip,
            'limit': limit,
            'hasMore': (skip + len(events)) < total
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/events/<event_id>')
def get_event(event_id):
    """Get a specific event by ID"""
    event = get_event_by_id(event_id)
    if event:
        return jsonify(event)
    return jsonify({'error': 'Event not found'}), 404

@app.route('/api/source-systems')
def get_systems():
    """Get list of unique source systems"""
    try:
        systems = get_source_systems()
        return jsonify({'sourceSystems': systems})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/events/create', methods=['POST'])
def create_event():
    """Create a new event"""
    try:
        event_data = request.json
        if not event_data:
            return jsonify({'error': 'No data provided'}), 400
        
        # Basic validation
        if not event_data.get('eventName'):
            return jsonify({'error': 'Event Name is required'}), 400

        event_id = save_event(event_data)
        if event_id:
            return jsonify({'status': 'success', 'id': event_id}), 201
        return jsonify({'error': 'Failed to save event'}), 500
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/handlers')
def get_all_handlers():
    """Get list of available handlers and their metadata"""
    try:
        handlers = get_handlers()
        return jsonify({'handlers': handlers})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/metadata/<key>')
def get_global_metadata(key):
    """Get specific global metadata"""
    try:
        val = get_metadata(key)
        if val is not None:
            return jsonify({key: val})
        return jsonify({'error': f'Metadata {key} not found'}), 404
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/specs')
def get_specs():
    """Get list of configured API specs"""
    specs = get_metadata('API_SPEC_URLS')
    return jsonify({'specs': specs if specs else []})

@app.route('/api/specs/sample.yaml')
def serve_sample_spec():
    """Serve the sample API spec file"""
    import os
    file_path = os.path.join(app.root_path, 'data', 'sample_api_spec.yaml')
    from flask import send_file
    return send_file(file_path, mimetype='text/yaml')


# ===== Repository Analysis Endpoints =====

@app.route('/api/repo-analysis/analyze', methods=['POST'])
def analyze_repository():
    """
    Initiate repository analysis
    Request body:
        - repo_url: Git repository URL (required)
        - branch: Branch name (default: master)
    """
    try:
        data = request.json
        if not data:
            return jsonify({'error': 'No data provided'}), 400
        
        repo_url = data.get('repo_url', '').strip()
        branch = data.get('branch', 'master').strip()
        
        if not repo_url:
            return jsonify({'error': 'Repository URL is required'}), 400
        
        # Import analyzer and database functions
        from repository_analyzer import RepositoryAnalyzer
        from database import save_repo_analysis
        
        # Create analysis ID
        import hashlib
        import time
        analysis_id = hashlib.md5(f"{repo_url}:{branch}:{time.time()}".encode()).hexdigest()[:12]
        
        logger.info(f"📥 Received analysis request for {repo_url} (ID: {analysis_id})")
        
        # Start analysis (synchronous for now - consider background task in production)
        analyzer = RepositoryAnalyzer()
        result = analyzer.analyze_repository(repo_url, branch)
        result['analysis_id'] = analysis_id
        
        # Save to MongoDB for persistence
        saved_id = save_repo_analysis(result)
        if saved_id:
            logger.info(f"💾 Analysis {analysis_id} saved to MongoDB")
            result['saved'] = True
        else:
            logger.warning(f"⚠ Analysis {analysis_id} failed to save to MongoDB")
            result['saved'] = False
        
        # Also cache in memory for quick access
        analysis_cache[analysis_id] = result
        
        logger.info(f"✅ Analysis {analysis_id} completed successfully")
        return jsonify(result)
        
    except Exception as e:
        logger.error(f"❌ API Error in analyze_repository: {str(e)}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/repo-analysis/<analysis_id>')
def get_analysis_result(analysis_id):
    """Get analysis result by ID (from cache or database)"""
    # First check cache
    result = analysis_cache.get(analysis_id)
    if result:
        return jsonify(result)
    
    # Then check database
    from database import get_repo_analysis
    result = get_repo_analysis(analysis_id)
    if result:
        # Add back to cache for future requests
        analysis_cache[analysis_id] = result
        return jsonify(result)
    
    return jsonify({'error': 'Analysis not found'}), 404

@app.route('/api/repo-analysis/history')
def get_analysis_history():
    """Get list of recent repository analyses"""
    from database import get_recent_repo_analyses
    
    limit = request.args.get('limit', 20, type=int)
    analyses = get_recent_repo_analyses(limit=min(limit, 100))
    
    return jsonify({
        'analyses': analyses,
        'count': len(analyses)
    })

@app.route('/api/repo-analysis/stats')
def get_analysis_stats():
    """Get repository analysis statistics"""
    from database import get_repo_analysis_stats
    stats = get_repo_analysis_stats()
    return jsonify(stats)

@app.route('/api/repo-analysis/<analysis_id>', methods=['DELETE'])
def delete_analysis(analysis_id):
    """Delete a repository analysis"""
    from database import delete_repo_analysis
    
    # Remove from cache
    if analysis_id in analysis_cache:
        del analysis_cache[analysis_id]
    
    # Remove from database
    deleted = delete_repo_analysis(analysis_id)
    
    if deleted:
        return jsonify({'status': 'deleted', 'analysis_id': analysis_id})
    return jsonify({'error': 'Analysis not found'}), 404

@app.route('/api/repo-analysis/spec/<analysis_id>')
def get_analysis_spec(analysis_id):
    """Get OpenAPI spec from analysis result"""
    # Check cache first
    result = analysis_cache.get(analysis_id)
    
    # Then check database
    if not result:
        from database import get_repo_analysis
        result = get_repo_analysis(analysis_id)
    
    if not result:
        return jsonify({'error': 'Analysis not found'}), 404
    
    api_spec = result.get('api_spec', {})
    spec_content = api_spec.get('spec', '')
    
    if not spec_content:
        return jsonify({'error': 'No API specification available'}), 404
    
    from flask import Response
    return Response(spec_content, mimetype='text/yaml')


@app.route('/api/health')
def health():
    """Health check endpoint"""
    from repository_analyzer import PROMPTS
    loaded_prompts = [k for k, v in PROMPTS.items() if v]
    
    return jsonify({
        'status': 'healthy',
        'database': 'connected' if db.is_connected() else 'disconnected',
        'database_name': Config.MONGODB_DB_NAME if db.is_connected() else None,
        'ai_configured': bool(Config.OPENAI_API_KEY),
        'ai_model': Config.OPENAI_MODEL,
        'prompts_loaded': loaded_prompts,
        'missing_prompts': [k for k in PROMPTS.keys() if k not in loaded_prompts]
    })

if __name__ == '__main__':
    print("\n" + "="*60)
    print("Notification Management System - Flask Application")
    print("="*60)
    if db.is_connected():
        print(f"✓ MongoDB connected: {Config.MONGODB_DB_NAME}")
    else:
        print("✗ MongoDB not connected - database driven features will be disabled")
    if Config.OPENAI_API_KEY:
        print(f"✓ AI configured: {Config.OPENAI_MODEL}")
    else:
        print("✗ AI not configured - Repository Analysis will be disabled")
    print(f"✓ Starting Flask server on http://localhost:5000")
    print("="*60 + "\n")

    try:
        app.run(debug=Config.DEBUG, port=5000)
    finally:
        db.close()

