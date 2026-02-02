"""
Database connection and utility functions for Notifications Management
"""

from pymongo import MongoClient
from pymongo.errors import ConnectionFailure, ServerSelectionTimeoutError
from config import Config

class Database:
    """MongoDB database connection manager"""

    _instance = None
    _client = None
    _db = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super(Database, cls).__new__(cls)
        return cls._instance

    def __init__(self):
        """Initialize database connection"""
        if self._client is None:
            try:
                self._client = MongoClient(
                    Config.MONGODB_URI,
                    serverSelectionTimeoutMS=5000
                )
                # Test connection
                self._client.admin.command('ping')
                self._db = self._client[Config.MONGODB_DB_NAME]
                print(f"✓ Connected to MongoDB: {Config.MONGODB_DB_NAME}")
            except (ConnectionFailure, ServerSelectionTimeoutError) as e:
                print(f"✗ Failed to connect to MongoDB: {e}")
                self._client = None
                self._db = None

    @property
    def client(self):
        """Get MongoDB client"""
        return self._client

    @property
    def db(self):
        """Get database instance"""
        return self._db

    @property
    def events_collection(self):
        """Get events collection"""
        if self._db is not None:
            return self._db[Config.MONGODB_COLLECTION_NAME]
        return None


    def is_connected(self):
        """Check if database is connected"""
        return self._client is not None and self._db is not None

    def close(self):
        """Close database connection"""
        if self._client:
            self._client.close()
            self._client = None
            self._db = None
            print("✓ MongoDB connection closed")


# Global database instance
db = Database()


def get_all_events(skip=0, limit=0, search_query=None, source_system=None):
    """
    Get events from database with pagination and filtering

    Args:
        skip (int): Number of events to skip (for pagination)
        limit (int): Maximum number of events to return (0 = all)
        search_query (str): Search text for eventName, eventDesc, or srcSys
        source_system (str): Filter by source system

    Returns:
        list: List of event dictionaries
    """
    if db.is_connected():
        try:
            # Build query filter
            query_filter = {}

            # Add search filter
            if search_query:
                query_filter['$or'] = [
                    {'eventName': {'$regex': search_query, '$options': 'i'}},
                    {'eventDesc': {'$regex': search_query, '$options': 'i'}},
                    {'srcSys': {'$regex': search_query, '$options': 'i'}}
                ]

            # Add source system filter
            if source_system and source_system != 'all':
                query_filter['srcSys'] = source_system

            # Execute query with pagination
            cursor = db.events_collection.find(query_filter)

            if skip > 0:
                cursor = cursor.skip(skip)
            if limit > 0:
                cursor = cursor.limit(limit)

            events = list(cursor)

            # Convert MongoDB ObjectId to string if present
            for event in events:
                if '_id' in event:
                    event['_id'] = str(event['_id'])

            return events
        except Exception as e:
            print(f"Error fetching events from database: {e}")

    return []


def count_events(search_query=None, source_system=None):
    """
    Count total events matching the filter criteria

    Args:
        search_query (str): Search text for eventName, eventDesc, or srcSys
        source_system (str): Filter by source system

    Returns:
        int: Total count of matching events
    """
    if db.is_connected():
        try:
            # Build query filter
            query_filter = {}

            if search_query:
                query_filter['$or'] = [
                    {'eventName': {'$regex': search_query, '$options': 'i'}},
                    {'eventDesc': {'$regex': search_query, '$options': 'i'}},
                    {'srcSys': {'$regex': search_query, '$options': 'i'}}
                ]

            if source_system and source_system != 'all':
                query_filter['srcSys'] = source_system

            return db.events_collection.count_documents(query_filter)
        except Exception as e:
            print(f"Error counting events: {e}")

    return 0


def get_source_systems():
    """
    Get list of unique source systems

    Returns:
        list: List of unique source system names
    """
    if db.is_connected():
        try:
            return sorted(db.events_collection.distinct('srcSys'))
        except Exception as e:
            print(f"Error fetching source systems: {e}")

    return []


def get_event_by_id(event_id):
    """
    Get a single event by ID

    Args:
        event_id (str): Event ID

    Returns:
        dict: Event dictionary or None if not found
    """
    if db.is_connected():
        try:
            event = db.events_collection.find_one({'_id': event_id})
            if event:
                event['_id'] = str(event['_id'])
                return event
        except Exception as e:
            print(f"Error fetching event {event_id}: {e}")

    return None


def save_event(event_data):
    """
    Save a new event to the database.
    """
    if db.is_connected():
        try:
            # Ensure _id is unique
            if '_id' not in event_data:
                import uuid
                event_data['_id'] = str(uuid.uuid4())
            
            result = db.events_collection.insert_one(event_data)
            return str(result.inserted_id)
        except Exception as e:
            print(f"Error saving event: {e}")
            return None
    else:
        print("✗ Database not connected. Cannot save event.")
        return None

def get_handlers():
    """
    Dynamically discover available handlers and their methods from existing events
    """
    if not db.is_connected():
        return []

    try:
        events = list(db.events_collection.find({}, {'enrichCfg': 1}))
        handlers_map = {}

        for event in events:
            enrich_cfg = event.get('enrichCfg', {})
            # Scan COMMON and all channel-specific configurations
            for section in enrich_cfg.values():
                if not isinstance(section, dict): continue
                for key, value in section.items():
                    if isinstance(value, str) and value.startswith('@'):
                        # Format: @handlerId:methodName or @handlerId.methodName()
                        parts = value.replace('@', '').replace('()', '').replace('.', ':').split(':')
                        if len(parts) >= 2:
                            handler_id = parts[0]
                            method_name = parts[1]
                            
                            if handler_id not in handlers_map:
                                handlers_map[handler_id] = {
                                    "id": handler_id,
                                    "name": handler_id.replace('Handler', ' Handler').title(),
                                    "description": f"Dynamically discovered {handler_id}",
                                    "methods": {}
                                }
                            
                            if method_name not in handlers_map[handler_id]["methods"]:
                                handlers_map[handler_id]["methods"][method_name] = {
                                    "name": method_name,
                                    "returns": [key],
                                    "description": f"Provides {key}"
                                }
                            elif key not in handlers_map[handler_id]["methods"][method_name]["returns"]:
                                handlers_map[handler_id]["methods"][method_name]["returns"].append(key)

        # Convert nested methods dict to list for frontend compatibility
        final_handlers = []
        for h in handlers_map.values():
            h["methods"] = list(h["methods"].values())
            final_handlers.append(h)
            
        return final_handlers
    except Exception as e:
        print(f"Error dynamically fetching handlers: {e}")
        return []

def get_metadata(key):
    """
    Dynamically derive metadata (vendors, processors, defaults) from existing events
    """
    if not db.is_connected():
        return None

    try:
        if key == 'VENDOR_OPTIONS':
            events = list(db.events_collection.find({}, {'dispCfg': 1}))
            vendors = {}
            for event in events:
                disp_cfg = event.get('dispCfg', {})
                for channel, cfg in disp_cfg.items():
                    if channel not in vendors: vendors[channel] = set()
                    if isinstance(cfg, dict) and 'vendorType' in cfg:
                        vendors[channel].add(cfg['vendorType'])
            return {k: list(v) for k, v in vendors.items()}

        elif key == 'PROCESSORS':
            events = list(db.events_collection.find({}, {'dispCfg': 1}))
            processors = set()
            for event in events:
                disp_cfg = event.get('dispCfg', {})
                for cfg in disp_cfg.values():
                    if not isinstance(cfg, dict): continue
                    processors.update(cfg.get('preProcessors', []))
                    processors.update(cfg.get('postProcessors', []))
            return sorted(list(processors))

        elif key == 'SAMPLE_DATA_DEFAULTS':
            events = list(db.events_collection.find({}, {'sampleData': 1}))
            defaults = {}
            for event in events:
                sample = event.get('sampleData', {})
                if isinstance(sample, dict):
                    defaults.update(sample)
            return defaults

        elif key == 'API_SPEC_URLS':
            # Default fallback as these are typically not in events code
            return [
                {"name": "Internal API (Auto-detected)", "url": "/api/specs/sample.yaml", "type": "openapi"}
            ]

    except Exception as e:
        print(f"Error dynamically fetching metadata {key}: {e}")
    
    return None


# ===== Repository Analysis Functions =====

def get_repo_analysis_collection():
    """Get repository analyses collection"""
    if db.is_connected():
        return db.db[Config.MONGODB_REPO_COLLECTION_NAME]
    return None


def save_repo_analysis(analysis_data):
    """
    Save a repository analysis to the database.
    
    Args:
        analysis_data (dict): Analysis result data
        
    Returns:
        str: Analysis ID if successful, None otherwise
    """
    collection = get_repo_analysis_collection()
    if collection is not None:
        try:
            from datetime import datetime
            import uuid
            
            # Generate ID if not present
            if 'analysis_id' not in analysis_data:
                analysis_data['analysis_id'] = str(uuid.uuid4())[:12]
            
            # Add timestamps
            analysis_data['created_at'] = datetime.utcnow()
            analysis_data['_id'] = analysis_data['analysis_id']
            
            # Store the analysis
            collection.insert_one(analysis_data)
            
            return analysis_data['analysis_id']
        except Exception as e:
            print(f"Error saving repo analysis: {e}")
            return None
    else:
        print("✗ Database not connected. Cannot save analysis.")
        return None


def get_repo_analysis(analysis_id):
    """
    Get a repository analysis by ID.
    
    Args:
        analysis_id (str): Analysis ID
        
    Returns:
        dict: Analysis data or None if not found
    """
    collection = get_repo_analysis_collection()
    if collection is not None:
        try:
            analysis = collection.find_one({'_id': analysis_id})
            if analysis:
                # Convert datetime for JSON serialization
                if 'created_at' in analysis:
                    analysis['created_at'] = analysis['created_at'].isoformat()
                return analysis
        except Exception as e:
            print(f"Error fetching repo analysis {analysis_id}: {e}")
    return None


def get_recent_repo_analyses(limit=20):
    """
    Get recent repository analyses.
    
    Args:
        limit (int): Maximum number of analyses to return
        
    Returns:
        list: List of analysis summaries (without full details for performance)
    """
    collection = get_repo_analysis_collection()
    if collection is not None:
        try:
            # Only fetch summary fields for list view
            projection = {
                '_id': 1,
                'analysis_id': 1,
                'repo_url': 1,
                'branch': 1,
                'status': 1,
                'created_at': 1,
                'overview.project_name': 1,
                'overview.description': 1,
                'overview.primary_language': 1,
                'created_at': 1,
                'overview.project_name': 1,
                'overview.description': 1,
                'overview.primary_language': 1,
                'ai_report.code_quality_score': 1
            }
            
            cursor = collection.find({}, projection).sort('created_at', -1).limit(limit)
            analyses = []
            
            for doc in cursor:
                # Flatten some nested fields for easier display
                summary = {
                    'analysis_id': doc.get('analysis_id', doc.get('_id')),
                    'repo_url': doc.get('repo_url', ''),
                    'branch': doc.get('branch', 'master'),
                    'status': doc.get('status', 'unknown'),
                    'created_at': doc['created_at'].isoformat() if 'created_at' in doc else None,
                    'project_name': doc.get('overview', {}).get('project_name', 'Unknown'),
                    'description': doc.get('overview', {}).get('description', ''),
                    'primary_language': doc.get('overview', {}).get('primary_language', ''),
                    'code_quality_score': doc.get('ai_report', {}).get('code_quality_score', 'N/A')
                }
                analyses.append(summary)
            
            return analyses
        except Exception as e:
            print(f"Error fetching recent repo analyses: {e}")
    return []


def delete_repo_analysis(analysis_id):
    """
    Delete a repository analysis.
    
    Args:
        analysis_id (str): Analysis ID
        
    Returns:
        bool: True if deleted, False otherwise
    """
    collection = get_repo_analysis_collection()
    if collection is not None:
        try:
            result = collection.delete_one({'_id': analysis_id})
            return result.deleted_count > 0
        except Exception as e:
            print(f"Error deleting repo analysis {analysis_id}: {e}")
    return False


def get_repo_analysis_stats():
    """
    Get statistics about repository analyses.
    
    Returns:
        dict: Statistics including total count, languages breakdown, etc.
    """
    collection = get_repo_analysis_collection()
    if collection is not None:
        try:
            total = collection.count_documents({})
            
            # Get language distribution
            pipeline = [
                {'$match': {'overview.primary_language': {'$exists': True}}},
                {'$group': {'_id': '$overview.primary_language', 'count': {'$sum': 1}}},
                {'$sort': {'count': -1}},
                {'$limit': 10}
            ]
            languages = list(collection.aggregate(pipeline))
            
            return {
                'total_analyses': total,
                'languages': {item['_id']: item['count'] for item in languages if item['_id']}
            }
        except Exception as e:
            print(f"Error getting repo analysis stats: {e}")
    return {'total_analyses': 0, 'languages': {}}
