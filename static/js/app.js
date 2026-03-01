// Global state
let allEvents = [];
let displayedEvents = [];
let selectedEvent = null;
let currentCategory = 'all';
let searchQuery = '';
let currentView = 'events-configurations';

// Pagination state
let currentSkip = 0;
let currentLimit = 10;
let totalEvents = 0;
let hasMoreEvents = true;
let isLoading = false;
let searchDebounceTimer = null;

// Global Metadata (Populated from DB)
let vendorOptions = {};
let processorsList = [];
let sampleDataDefaults = {};
let availableHandlers = [];
let varToHandlerMap = {};
let currentWizardStep = 1;
let selectedChannels = [];
let lastFocusedInput = null;

// Zoom & Pan State
let currentZoom = 1;
let isPanning = false;
let startX, startY, scrollLeft, scrollTop;



// --- Utility Functions ---
function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    let icon = '';
    if (type === 'success') icon = `<svg class="toast-icon text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"></path></svg>`;
    else if (type === 'error') icon = `<svg class="toast-icon text-rose-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 18L18 6M6 6l12 12"></path></svg>`;
    else icon = `<svg class="toast-icon text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>`;

    toast.innerHTML = `
        ${icon}
        <span class="toast-message">${message}</span>
    `;

    container.appendChild(toast);

    // Trigger animation
    setTimeout(() => toast.classList.add('show'), 10);

    // Remove after duration
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 500);
    }, 4000);
}

function escapeHTML(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, function (m) {
        return {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[m];
    });
}

/**
 * Client-side sanitization for Mermaid v10.9.5 diagram code.
 * Fixes common AI-generated syntax issues that cause "Syntax error in text".
 */
function sanitizeMermaidCode(code) {
    if (!code) return code;

    // 1. Strip markdown code fences
    code = code.replace(/^\s*```(?:mermaid)?\s*/gm, '');
    code = code.replace(/```\s*$/gm, '');
    code = code.trim();

    // 2. Decode HTML entities that may have leaked through
    const entityMap = {
        '&amp;': '&', '&lt;': '<', '&gt;': '>',
        '&quot;': '"', '&#39;': "'", '&#59;': ';', '&nbsp;': ' '
    };
    for (const [entity, char] of Object.entries(entityMap)) {
        code = code.split(entity).join(char);
    }

    // 3. Replace semicolons in message text (Mermaid treats ; as line break)
    const lines = code.split('\n');
    const sanitizedLines = lines.map(line => {
        // Only replace semicolons after the message colon (in arrow lines)
        const arrowMatch = line.match(/(.*(?:->>|-->>|-x|--x|->|-->)\s*[^:]+:\s*)(.*)/);
        if (arrowMatch) {
            return arrowMatch[1] + arrowMatch[2].replace(/;/g, ',');
        }
        return line;
    });
    code = sanitizedLines.join('\n');

    // 4. Fix missing spaces around arrows
    code = code.replace(/(\w)\s*(->>|-->>|-x|--x|->|-->)\s*(\w)/g, '$1 $2 $3');

    // 5. Remove completely empty lines (can cause parse issues in some contexts)
    const finalLines = code.split('\n').filter(l => l.trim().length > 0);

    // 6. Ensure starts with sequenceDiagram if it looks like a sequence diagram
    const firstLine = finalLines[0]?.trim() || '';
    if (firstLine !== 'sequenceDiagram' && !firstLine.startsWith('graph') && !firstLine.startsWith('flowchart') && !firstLine.startsWith('classDiagram')) {
        // Check if it has sequence diagram content
        if (code.includes('->>') || code.includes('participant') || code.includes('actor')) {
            if (!code.includes('sequenceDiagram')) {
                finalLines.unshift('sequenceDiagram');
            }
        }
    }

    // 7. Balance unclosed alt/opt/loop/par/rect blocks
    const blockOpeners = new Set(['alt', 'opt', 'loop', 'par', 'rect', 'critical']);
    let openBlocks = 0;
    for (const line of finalLines) {
        const keyword = line.trim().split(/\s/)[0];
        if (blockOpeners.has(keyword)) openBlocks++;
        if (keyword === 'end') openBlocks = Math.max(0, openBlocks - 1);
    }
    for (let i = 0; i < openBlocks; i++) {
        finalLines.push('    end');
    }

    return finalLines.join('\n');
}

// Initialize app
document.addEventListener('DOMContentLoaded', () => {
    // Initial Load
    loadMetadata().then(() => {
        loadSourceSystems();
        loadEvents();
        loadAvailableHandlers();
        loadRepoHistory();
    });

    // Navigation Setup
    setupNavigation();

    // Scroll Setup
    setTimeout(setupInfiniteScroll, 100);

    // Mermaid v10+ is initialized via ES module in index.html
    // Just verify it's available
    if (!window.mermaid) {
        console.warn('⚠️ Mermaid library not loaded. Diagrams will be disabled.');
    } else {
        console.log('✅ Mermaid v10+ loaded successfully');
    }

    // Global Autocomplete Closer
    document.addEventListener('click', (e) => {
        const box = document.getElementById('variable-autocomplete');
        if (box && !box.contains(e.target) && !e.target.classList.contains('form-input') && !e.target.classList.contains('template-textarea')) {
            box.style.display = 'none';
        }
    });
});

async function loadMetadata() {
    try {
        const [v, p, s] = await Promise.all([
            fetch('/api/metadata/VENDOR_OPTIONS').then(r => r.json()),
            fetch('/api/metadata/PROCESSORS').then(r => r.json()),
            fetch('/api/metadata/SAMPLE_DATA_DEFAULTS').then(r => r.json())
        ]);
        vendorOptions = v.VENDOR_OPTIONS || {};
        processorsList = p.PROCESSORS || [];
        sampleDataDefaults = s.SAMPLE_DATA_DEFAULTS || {};

        populateChannelSelectionGrid();
    } catch (e) {
        console.error('Failed to load metadata', e);
    }
}

function getChannelIcon(ch) {
    const icons = {
        'EMAIL': '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"></path></svg>',
        'PUSH': '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"></path></svg>',
        'SMS': '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"></path></svg>',
        'IN_APP': '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"></path></svg>'
    };
    return icons[ch] || '<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>';
}

function getChannelColor(ch) {
    const colors = {
        'EMAIL': 'bg-emerald-100 text-emerald-600',
        'PUSH': 'bg-violet-100 text-violet-600',
        'SMS': 'bg-sky-100 text-sky-600',
        'IN_APP': 'bg-rose-100 text-rose-600'
    };
    return colors[ch] || 'bg-slate-100 text-slate-600';
}

function populateChannelSelectionGrid() {
    const grid = document.getElementById('channel-selection-grid');
    if (!grid) return;

    grid.innerHTML = Object.keys(vendorOptions).map(ch => `
        <div class="channel-selector-card" data-channel="${ch}" onclick="toggleChannelChoice('${ch}')">
            <input type="checkbox" id="choice-${ch}" class="hidden">
            <div class="channel-choice-icon ${getChannelColor(ch)}">
                ${getChannelIcon(ch)}
            </div>
            <span class="font-bold text-slate-700">${ch.charAt(0) + ch.slice(1).toLowerCase().replace('_', ' ')}</span>
        </div>
    `).join('');
}

// --- Data Fetching ---

async function loadSourceSystems() {
    try {
        const response = await fetch('/api/source-systems');
        const data = await response.json();
        const systems = data.sourceSystems || [];
        updateCategoryButtons(systems);

        // Populate datalist for Step 1
        const datalist = document.getElementById('source-systems-list');
        if (datalist) {
            datalist.innerHTML = systems.map(s => `<option value="${s}">`).join('');
        }
    } catch (error) {
        console.error('Failed to load source systems:', error);
    }
}

async function loadEvents(reset = true) {
    if (isLoading) return;

    try {
        isLoading = true;

        if (reset) {
            currentSkip = 0;
            displayedEvents = [];
            const gridEl = document.getElementById('eventGrid');
            if (gridEl) gridEl.innerHTML = '';
        }

        const params = new URLSearchParams({
            skip: currentSkip,
            limit: currentLimit,
            source_system: currentCategory
        });

        if (searchQuery) params.append('search', searchQuery);

        const response = await fetch(`/api/events?${params}`);
        const data = await response.json();

        if (data.events) {
            displayedEvents = reset ? data.events : [...displayedEvents, ...data.events];
            totalEvents = data.total;
            hasMoreEvents = data.hasMore;
            currentSkip = reset ? data.limit : currentSkip + data.events.length;
            updateEventCount();
        }
        hideLoading();
    } catch (error) {
        console.error('Failed to load events:', error);
        hideLoading();
        renderEvents(true);
        return;
    } finally {
        isLoading = false;
        if (displayedEvents.length > 0) renderEvents();
    }
}

function hideLoading() {
    const loadingEl = document.getElementById('loading');
    if (loadingEl) loadingEl.style.display = 'none';
}

function loadMoreEvents() {
    if (!hasMoreEvents || isLoading) return;
    loadEvents(false);
}

function filterEvents() {
    const searchInput = document.getElementById('searchInput');
    searchQuery = searchInput ? searchInput.value.trim() : '';

    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
        loadEvents(true);
        handleInputTypeAhead(searchInput, 'search');
    }, 300);
}

function filterByCategory(category) {
    currentCategory = category;
    loadEvents(true);
}

// --- Navigation Logic ---

function setupNavigation() {
    // Left Nav Toggle
    window.toggleLeftNav = function () {
        document.getElementById('leftNav').classList.toggle('left-nav-collapsed');
    };

    // Menu Toggle
    window.toggleMenu = function (menuId) {
        // Simple toggle for subitems
        const subitems = document.getElementById(`subitems-${menuId}`);
        const chevron = document.getElementById(`chevron-${menuId}`);
        if (subitems) {
            subitems.classList.toggle('collapsed');
            if (subitems.classList.contains('collapsed')) {
                chevron.style.transform = 'rotate(-90deg)';
            } else {
                chevron.style.transform = 'rotate(0deg)';
            }
        }
    };

    // View Navigation
    window.navigate = function (viewId) {
        currentView = viewId;

        // Hide all views
        document.querySelectorAll('.view-container').forEach(el => el.classList.remove('view-active'));

        // Show selected view
        const targetView = document.getElementById(`view-${viewId}`);
        if (targetView) targetView.classList.add('view-active');

        // Update nav active states
        document.querySelectorAll('.nav-item').forEach(item => {
            const itemIcon = item.querySelector('.nav-item-icon');
            item.classList.remove('nav-item-active');
            if (itemIcon) itemIcon.classList.remove('nav-item-icon-active');
        });
        document.querySelectorAll('.nav-subitem').forEach(item => item.classList.remove('nav-subitem-active'));

        // Logic for specific views
        if (viewId === 'repo-analysis') {
            loadRepoHistory();
        }
    };
}

// --- UI Rendering (Event Grid) ---

function updateEventCount() {
    const countEl = document.getElementById('event-count');
    if (countEl) countEl.textContent = `${totalEvents} ${totalEvents === 1 ? 'notification' : 'notifications'}`;
}

function updateCategoryButtons(sourceSystems = []) {
    const categories = ['all', ...sourceSystems];
    const container = document.getElementById('categoryButtons');
    if (!container) return;

    container.innerHTML = categories.map(cat => `
        <button class="category-btn ${cat === currentCategory ? 'category-btn-active' : ''}"
                onclick="filterByCategory('${cat}')">
            ${cat === 'all' ? 'All' : cat.replace(/_/g, ' ')}
        </button>
    `).join('');
}

function renderEvents(isError = false) {
    const gridEl = document.getElementById('eventGrid');
    if (!gridEl) return;

    const noEventsEl = document.getElementById('noEvents');

    if (isError) {
        gridEl.style.display = 'none';
        noEventsEl.style.display = 'flex';
        noEventsEl.innerHTML = `
            <div class="text-center p-8">
                <svg class="w-16 h-16 text-rose-500 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <h3 class="text-lg font-bold text-slate-800">Connection Error</h3>
                <p class="text-slate-500 max-w-xs mx-auto mt-2">We couldn't reach the server. Please check your internet connection and try again.</p>
                <button onclick="loadEvents(true)" class="mt-6 px-6 py-2 bg-indigo-600 text-white rounded-lg font-bold shadow-lg shadow-indigo-100 transition-all hover:scale-105 transform">Retry Connection</button>
            </div>
        `;
        return;
    }

    if (displayedEvents.length === 0 && !isLoading) {
        gridEl.style.display = 'none';
        noEventsEl.style.display = 'flex';
        noEventsEl.innerHTML = `
            <div class="text-center">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-16 h-16 text-slate-300 mx-auto mb-4">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                </svg>
                <p class="text-slate-500">No notifications found</p>
            </div>
        `;
        return;
    }

    noEventsEl.style.display = 'none';
    gridEl.style.display = 'grid';
    gridEl.innerHTML = displayedEvents.map(event => createProfessionalCard(event)).join('');

    if (hasMoreEvents) {
        gridEl.innerHTML += `<div class="loading-more">Scroll for more</div>`;
    }
}

function createProfessionalCard(event) {
    const isSelected = selectedEvent && selectedEvent._id === event._id;
    const statusClass = event.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500';
    const statusText = event.isActive ? 'Active' : 'Inactive';
    const typeClass = event.isBatch ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-700';
    const typeText = event.isBatch ? 'Batch' : 'Real-time';

    return `
        <div class="group relative bg-white rounded-xl border border-slate-200 shadow-sm hover:shadow-md transition-all duration-200 hover:-translate-y-0.5 cursor-pointer flex flex-col h-full overflow-hidden ${isSelected ? 'ring-2 ring-indigo-500' : ''}"
             onclick='selectEventById("${event._id}")'>
             <div class="h-1.5 w-full bg-gradient-to-r from-indigo-500 to-purple-500"></div>
            <div class="p-5 flex flex-col flex-grow">
                <div class="flex justify-between items-start mb-3">
                    <div class="flex-1 min-w-0 pr-4">
                        <div class="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">${event.srcSys || 'Unknown System'}</div>
                        <h3 class="text-lg font-bold text-slate-900 truncate" title="${event.eventName}">${event.eventName}</h3>
                    </div>
                </div>
                <p class="text-sm text-slate-600 mb-6 line-clamp-2 min-h-[40px]">${event.eventDesc || 'No description available.'}</p>
                <div class="mt-auto flex items-center justify-between">
                     <div class="flex gap-2">
                        <span class="px-2 py-1 rounded-md text-xs font-medium ${statusClass}">${statusText}</span>
                        <span class="px-2 py-1 rounded-md text-xs font-medium ${typeClass}">${typeText}</span>
                     </div>
                     <div class="flex items-center gap-1">
                        ${getChannelIconsCompact(event.commsChl)}
                     </div>
                </div>
            </div>
        </div>
    `;
}

function getChannelIconsCompact(channels) {
    if (!channels || !Array.isArray(channels)) return '';
    const icons = {
        EMAIL: '<path d="M1.5 8.67v8.58a3 3 0 003 3h15a3 3 0 003-3V8.67l-8.928 5.493a3 3 0 01-3.144 0L1.5 8.67z"/><path d="M22.5 6.908V6.75a3 3 0 00-3-3h-15a3 3 0 00-3 3v.158l9.714 5.978a1.5 1.5 0 001.572 0L22.5 6.908z"/>',
        SMS: '<path d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 01.865-.501 48.172 48.172 0 003.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z"/>',
        PUSH: '<path d="M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3"/>',
        IN_APP: '<path d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"/>'
    };
    return channels.slice(0, 4).map(ch => `
        <div class="text-slate-400" title="${ch}"><svg class="w-4 h-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">${icons[ch] || icons.IN_APP}</svg></div>
    `).join('');
}


// --- Details Modal ---

function selectEventById(id) {
    const event = displayedEvents.find(e => e._id === id);
    if (event) selectEvent(event);
}

function selectEvent(event) {
    selectedEvent = event;
    renderEvents();
    renderEventDetailWithTabs(event);
    openModal();
}

function renderEventDetailWithTabs(event) {
    const modalContent = document.getElementById('modalContent');

    // Header
    const headerHtml = `
        <div class="mb-6">
             <div class="flex items-center gap-2 mb-2">
                 <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 border border-slate-200">${event.srcSys}</span>
                 <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${event.isActive ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-red-50 text-red-600'}">${event.isActive ? 'Active' : 'Inactive'}</span>
             </div>
             <h2 class="text-2xl font-bold text-slate-900">${event.eventName}</h2>
             <p class="text-slate-500 mt-1">${event.eventDesc}</p>
        </div>
    `;

    // Tabs
    const tabsHtml = `
        <div class="border-b border-slate-200 mb-6">
            <nav class="flex gap-6" aria-label="Tabs">
                <button onclick="switchTab('overview')" class="tab-btn tab-active" id="tab-btn-overview">Overview</button>
                <button onclick="switchTab('templates')" class="tab-btn" id="tab-btn-templates">Templates (Rendered)</button>
                <button onclick="switchTab('config')" class="tab-btn" id="tab-btn-config">Configuration</button>
                <button onclick="switchTab('json')" class="tab-btn" id="tab-btn-json">JSON Schema</button>
            </nav>
        </div>
    `;

    // Content
    const contentHtml = `
        <div id="tab-content-overview" class="tab-content block">${renderGenericOverview(event)}</div>
        <div id="tab-content-templates" class="tab-content hidden">${renderEventTemplates(event)}</div>
        <div id="tab-content-config" class="tab-content hidden">${renderTechnicalConfig(event)}</div>
        <div id="tab-content-json" class="tab-content hidden">
            <pre class="bg-slate-900 text-slate-50 p-4 rounded-lg overflow-auto text-xs font-mono max-h-[500px]">${JSON.stringify(event, null, 2)}</pre>
        </div>
    `;

    modalContent.innerHTML = headerHtml + tabsHtml + contentHtml;
}

function switchTab(tabName) {
    document.querySelectorAll('.tab-content').forEach(el => {
        el.classList.add('hidden');
        el.classList.remove('block');
    });
    document.getElementById(`tab-content-${tabName}`).classList.remove('hidden');
    document.getElementById(`tab-content-${tabName}`).classList.add('block');
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('tab-active'));
    document.getElementById(`tab-btn-${tabName}`).classList.add('tab-active');
}

// --- Tab Renderers ---

function renderGenericOverview(event) {
    return `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div class="p-4 bg-slate-50 rounded-lg border border-slate-200">
                <h3 class="text-sm font-semibold text-slate-900 mb-3">Event Metadata</h3>
                <dl class="space-y-2 text-sm">
                    <div class="flex justify-between gap-4"><dt class="text-slate-500 flex-shrink-0">ID</dt><dd class="font-mono text-slate-700 break-all text-right">${event._id}</dd></div>
                    <div class="flex justify-between gap-4"><dt class="text-slate-500 flex-shrink-0">Type</dt><dd class="text-slate-700 text-right">${event.isBatch ? 'Batch' : 'Real-time'}</dd></div>
                    <div class="flex justify-between gap-4"><dt class="text-slate-500 flex-shrink-0">Source</dt><dd class="text-slate-700 font-medium break-words text-right">${event.srcSys}</dd></div>
                </dl>
            </div>
            <div class="p-4 bg-slate-50 rounded-lg border border-slate-200">
                <h3 class="text-sm font-semibold text-slate-900 mb-3">Channels Enabled</h3>
                <div class="flex gap-2 flex-wrap">
                    ${(event.commsChl || []).map(ch => `<span class="px-3 py-1 bg-white border border-slate-200 rounded-full text-xs font-semibold text-slate-700 shadow-sm">${ch}</span>`).join('')}
                </div>
            </div>
        </div>
    `;
}

// Render Templates with Sample Data
function renderEventTemplates(event) {
    const templates = event.templates || {};
    const channels = (event.commsChl || []);
    if (channels.length === 0) return '<div class="text-center py-8 text-slate-500">No channels configured.</div>';

    return channels.map((channel, index) => {
        const tmpl = templates[channel] || {};
        const cardId = `channel-card-${index}`;

        // EMAIL has subject/body, others have templateText
        let text = tmpl.templateText || '';
        let subjectHtml = '';

        if (channel === 'EMAIL') {
            text = tmpl.body || '';
            const subject = tmpl.subject || '';
            subjectHtml = `
                <div class="mb-3">
                    <div class="text-[10px] font-bold text-slate-400 uppercase mb-1">Subject Line</div>
                    <div class="text-sm font-bold text-slate-700 bg-slate-50 p-2 rounded border border-slate-100">${subject || 'No subject.'}</div>
                </div>
            `;
        }

        const showSample = Object.keys(vendorOptions).includes(channel);

        return `
            <div class="mb-6 border border-slate-200 rounded-lg overflow-hidden">
                <div class="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-100 transition-colors" onclick="toggleChannelCard('${cardId}')">
                    <span class="font-semibold text-sm text-slate-700">${channel} Template</span>
                    <svg id="${cardId}-icon" class="w-5 h-5 text-slate-600 transition-transform" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                    </svg>
                </div>
                <div id="${cardId}" class="p-4 bg-white hidden">
                    ${subjectHtml}
                    ${showSample && text ? renderSampleRenderedHTML(text, event.sampleData) : ''}
                    <div class="mt-4">
                        <div class="text-xs font-bold text-slate-400 uppercase mb-1">${channel === 'EMAIL' ? 'Body Content' : 'Raw Template'}</div>
                        <pre class="text-sm text-slate-600 whitespace-pre-wrap font-mono bg-slate-50 p-3 rounded border border-slate-100">${text || 'No template text.'}</pre>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function renderSampleRenderedHTML(templateText, customData = null) {
    const sampleData = (customData && Object.keys(customData).length > 0) ? customData : sampleDataDefaults;

    let rendered = templateText;
    // Replace {{key}}
    Object.entries(sampleData).forEach(([k, v]) => {
        rendered = rendered.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), v);
    });
    // Replace generic unknowns
    rendered = rendered.replace(/\{\{([^{}]+)\}\}/g, '<span class="text-amber-600 bg-amber-50 px-1 rounded border border-amber-200">[$1]</span>');

    // Highlight links
    rendered = rendered.replace(/(https?:\/\/[^\s]+)/g, '<a href="#" class="text-blue-600 underline pointer-events-none">$1</a>');

    return `
        <div class="bg-indigo-50 border border-indigo-100 rounded-lg p-4 mb-2">
            <div class="text-xs font-bold text-indigo-500 uppercase mb-2">Preview (Sample Data)</div>
            <div class="text-sm text-slate-800 leading-relaxed font-medium">
                ${rendered}
            </div>
        </div>
    `;
}



function renderTechnicalConfig(event) {
    const enrichCfg = event.enrichCfg || {};
    const dispCfg = event.dispCfg || {};
    const channels = event.commsChl || []; // Don't filter out EMAIL here

    // Helper to get enrichment count
    const getEnrichCount = (cfg) => Object.keys(cfg || {}).length;

    return `
        <div class="space-y-8 animate-fade-in">
            <!-- Common Enrichment Section -->
            <div class="relative">
                <div class="absolute -left-3 top-0 bottom-0 w-1 bg-gradient-to-b from-amber-300 to-amber-100 rounded-full"></div>
                <div class="mb-4 pl-4">
                    <h3 class="text-lg font-bold text-slate-800 flex items-center gap-2">
                        <span class="p-1.5 bg-amber-100 text-amber-600 rounded-lg">
                            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.384-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z"></path></svg>
                        </span>
                        Common Enrichment
                    </h3>
                    <p class="text-sm text-slate-500 mt-1">Applied to all channels before routing</p>
                </div>
                
                ${renderEnrichSection(enrichCfg.COMMON, 'common')}
            </div>

            <!-- Channels Configuration -->
            <div>
                 <div class="mb-6 pl-4 border-l-4 border-indigo-500">
                    <h3 class="text-lg font-bold text-slate-800">Channel Configuration</h3>
                    <p class="text-sm text-slate-500 mt-1">Specific enrichment and dispatcher settings per channel</p>
                </div>
                
                <div class="grid grid-cols-1 gap-6">
                    ${channels.map(ch => renderChannelConfigCard(ch, enrichCfg[ch], dispCfg[ch])).join('')}
                </div>
            </div>
        </div>
    `;
}

function renderEnrichSection(config, type = 'channel') {
    if (!config || Object.keys(config).length === 0) {
        return `
            <div class="bg-slate-50 border border-slate-100 rounded-lg p-4 text-center">
                <span class="text-xs text-slate-400 italic">No enrichment rules configured</span>
            </div>
        `;
    }

    const isCommon = type === 'common';
    const bgClass = isCommon ? 'bg-amber-50/50' : 'bg-slate-50/50';
    const borderClass = isCommon ? 'border-amber-100' : 'border-slate-100';

    return `
        <div class="${bgClass} border ${borderClass} rounded-xl overflow-hidden shadow-sm">
            <div class="divide-y divide-slate-100/50">
                ${Object.entries(config).map(([field, handlerStr]) => {
        const isHandler = typeof handlerStr === 'string' && handlerStr.startsWith('@');

        let valueDisplay = '';
        if (isHandler) {
            const parts = handlerStr.substring(1).split(':');
            const handlerName = parts[0];
            const methodName = parts[1] || '';

            // Use flex-wrap to handle long names
            valueDisplay = `
                            <div class="text-[10px] uppercase font-bold text-slate-400 mb-0.5">Handler Method</div>
                            <div class="flex flex-wrap items-center gap-2">
                                 <span class="text-xs px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium border border-indigo-100 break-all">@${handlerName}</span>
                                 <span class="text-sm font-mono text-slate-600 font-medium break-all">${methodName}</span>
                            </div>
                        `;
        } else {
            // Literal Value Display
            valueDisplay = `
                            <div class="text-[10px] uppercase font-bold text-slate-400 mb-0.5">Value</div>
                            <div class="text-sm font-mono text-emerald-700 font-medium break-all whitespace-normal">
                                ${handlerStr}
                            </div>
                        `;
        }

        return `
                    <div class="p-3 flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-4 hover:bg-white transition-colors group">
                        <div class="w-full sm:w-[140px] flex-shrink-0">
                            <div class="text-[10px] uppercase font-bold text-slate-400 mb-0.5">Field / Variable</div>
                            <div class="font-mono text-sm font-semibold text-slate-700 bg-white/50 px-2 py-0.5 rounded border border-slate-200 inline-block break-all">
                                ${field}
                            </div>
                        </div>
                        
                        <div class="flex-1 flex items-start gap-3 min-w-0">
                            <div class="text-slate-300 mt-1 hidden sm:block">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 8l4 4m0 0l-4 4m4-4H3"></path></svg>
                            </div>
                            <div class="w-full min-w-0">
                                ${valueDisplay}
                            </div>
                        </div>
                    </div>
                    `;
    }).join('')}
            </div>
        </div>
    `;
}

function renderChannelConfigCard(channel, enrichConfig, dispConfig) {
    const svgs = {
        EMAIL: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"></path></svg>',
        SMS: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"></path></svg>',
        PUSH: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"></path></svg>',
        IN_APP: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"></path></svg>'
    };

    const styles = {
        EMAIL: 'border-emerald-200 from-emerald-50 to-teal-50 text-emerald-700',
        SMS: 'border-sky-200 from-sky-50 to-blue-50 text-sky-700',
        PUSH: 'border-violet-200 from-violet-50 to-purple-50 text-violet-700',
        IN_APP: 'border-rose-200 from-rose-50 to-pink-50 text-rose-700'
    };

    const style = styles[channel] || 'border-slate-200 from-slate-50 to-gray-50 text-slate-700';
    const icon = svgs[channel] || svgs.IN_APP;
    const cardId = `config-card-${channel}`;

    return `
        <div class="bg-white rounded-xl shadow-lg border border-slate-100 overflow-hidden transform hover:scale-[1.01] transition-transform duration-300">
             <!-- Header -->
            <div class="px-5 py-3 bg-gradient-to-r ${style} border-b border-white/50 flex items-center justify-between cursor-pointer hover:opacity-90 transition-opacity" onclick="toggleChannelCard('${cardId}')">
                <div class="flex items-center gap-3">
                    <div class="p-1.5 bg-white/60 rounded-lg shadow-sm backdrop-blur-sm">
                        ${icon}
                    </div>
                    <span class="font-bold text-lg">${channel}</span>
                </div>
                <svg id="${cardId}-icon" class="w-5 h-5 transition-transform" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                </svg>
            </div>

            <div id="${cardId}" class="p-5 grid grid-cols-1 md:grid-cols-2 gap-8 hidden">
                <!-- Enrichment Column -->
                <div class="min-w-0">
                     <div class="flex items-center gap-2 mb-4">
                        <div class="w-1.5 h-1.5 rounded-full bg-slate-300"></div>
                        <h4 class="text-xs font-bold text-slate-400 uppercase tracking-wider">Channel Enrichment</h4>
                     </div>
                     ${renderEnrichSection(enrichConfig)}
                </div>

                <!-- Dispatcher Column -->
                <div class="min-w-0">
                    <div class="flex items-center gap-2 mb-4">
                        <div class="w-1.5 h-1.5 rounded-full bg-slate-300"></div>
                        <h4 class="text-xs font-bold text-slate-400 uppercase tracking-wider">Dispatcher Config</h4>
                    </div>
                    ${renderDispCard(dispConfig)}
                </div>
            </div>
        </div>
    `;
}

function renderDispCard(config) {
    if (!config) return '<div class="text-sm text-slate-400 italic">Not configured</div>';

    return `
        <div class="bg-slate-50 border border-slate-200 rounded-xl p-4 relative overflow-hidden">
            <div class="absolute top-0 right-0 w-16 h-16 bg-white rounded-full -mr-8 -mt-8 shadow-sm"></div>
            
            <div class="relative z-10">
                <div class="mb-4">
                    <div class="text-[10px] uppercase font-bold text-slate-400 mb-1">Vendor Provider</div>
                    <div class="text-base font-bold text-slate-800 flex items-center gap-2">
                        ${config.vendorType || 'Unknown'}
                        <span class="px-2 py-0.5 bg-green-100 text-green-700 text-[10px] rounded-full uppercase">Connected</span>
                    </div>
                </div>

                ${(config.preProcessors || []).length > 0 ? `
                <div class="mb-3">
                    <div class="text-[10px] uppercase font-bold text-slate-400 mb-1">Pre-Processors</div>
                    <div class="flex flex-wrap gap-1.5">
                        ${config.preProcessors.map(p => `
                            <span class="px-2 py-1 bg-white border border-slate-200 rounded text-xs font-mono text-slate-600 shadow-sm">${p}</span>
                        `).join('')}
                    </div>
                </div>
                ` : ''}

                 ${(config.postProcessors || []).length > 0 ? `
                <div>
                    <div class="text-[10px] uppercase font-bold text-slate-400 mb-1">Post-Processors</div>
                    <div class="flex flex-wrap gap-1.5">
                        ${config.postProcessors.map(p => `
                            <span class="px-2 py-1 bg-white border border-slate-200 rounded text-xs font-mono text-slate-600 shadow-sm">${p}</span>
                        `).join('')}
                    </div>
                </div>
                ` : ''}
            </div>
        </div>
    `;
}


function openModal() {
    const modal = document.getElementById('eventDetailModal');
    if (modal) {
        modal.classList.add('visible');
        document.body.style.overflow = 'hidden';
    }
}

function closeModal() {
    const modal = document.getElementById('eventDetailModal');
    if (modal) {
        modal.classList.remove('visible');
        document.body.style.overflow = '';
        selectedEvent = null;
        renderEvents();
    }
}

function toggleChannelCard(cardId) {
    const card = document.getElementById(cardId);
    const icon = document.getElementById(`${cardId}-icon`);

    if (card && icon) {
        card.classList.toggle('hidden');
        icon.classList.toggle('rotate-180');
    }
}


function setupInfiniteScroll() {
    const mainContent = document.querySelector('.main-content');
    if (!mainContent) return;
    let scrollTimeout;
    mainContent.addEventListener('scroll', () => {
        if (scrollTimeout) clearTimeout(scrollTimeout);
        scrollTimeout = setTimeout(() => {
            const distance = mainContent.scrollHeight - mainContent.scrollTop - mainContent.clientHeight;
            if (distance < 300 && hasMoreEvents && !isLoading) {
                loadMoreEvents();
            }
        }, 100);
    });
}




// --- Create Event Wizard Logic ---
// (Variables declared at top)

window.openCreateModal = function () {
    currentWizardStep = 1;
    selectedChannels = [];
    updateWizardUI();
    document.getElementById('eventCreateModal').classList.add('visible');
    document.body.style.overflow = 'hidden';

    // Reset inputs
    document.getElementById('new-event-name').value = '';
    document.getElementById('new-event-desc').value = '';
    document.getElementById('new-event-src').value = '';

    // Reset Channel selectors
    document.querySelectorAll('.channel-selector-card').forEach(el => el.classList.remove('selected'));

    // Reset Enrichment rows
    document.getElementById('enrichment-rows').innerHTML = '';
    addEnrichmentRow();

    // Reset dynamic suggestions
    document.getElementById('handler-suggestions-container').classList.add('hidden');

    loadAvailableHandlers();
};


window.closeCreateModal = function () {
    document.getElementById('eventCreateModal').classList.remove('visible');
    document.body.style.overflow = '';
};



function updateWizardUI() {
    // Show/Hide steps
    for (let i = 1; i <= 5; i++) {
        const step = document.getElementById(`create-step-${i}`);
        if (step) {
            step.classList.toggle('hidden', i !== currentWizardStep);
            step.classList.toggle('active', i === currentWizardStep);
        }
    }

    // Update Progress
    const progress = (currentWizardStep / 5) * 100;
    const progressEl = document.getElementById('wizardProgress');
    if (progressEl) progressEl.style.width = `${progress}%`;

    const indicatorEl = document.getElementById('wizard-step-indicator');
    if (indicatorEl) indicatorEl.textContent = `Step ${currentWizardStep} of 5`;

    // Update Footer Buttons
    const prevBtn = document.getElementById('wizard-prev');
    const nextBtn = document.getElementById('wizard-next');

    if (prevBtn) prevBtn.style.visibility = currentWizardStep > 1 ? 'visible' : 'hidden';
    if (nextBtn) {
        nextBtn.textContent = currentWizardStep === 5 ? 'Create Notification' : 'Next';
        nextBtn.className = currentWizardStep === 5
            ? 'px-8 py-2 bg-emerald-600 text-white text-sm font-bold rounded-lg shadow-lg shadow-emerald-100'
            : 'px-8 py-2 bg-indigo-600 text-white text-sm font-bold rounded-lg shadow-lg shadow-indigo-100';
    }
}

window.toggleChannelChoice = function (ch) {
    const card = document.querySelector(`.channel-selector-card[data-channel="${ch}"]`);
    if (!card) return;

    if (selectedChannels.includes(ch)) {
        selectedChannels = selectedChannels.filter(c => c !== ch);
        card.classList.remove('selected');
    } else {
        selectedChannels.push(ch);
        card.classList.add('selected');
    }
};

window.handleWizardNext = function () {
    if (currentWizardStep < 5) {
        if (!validateStep(currentWizardStep)) return;

        currentWizardStep++;

        // Dynamic step configuration
        if (currentWizardStep === 3) populateTemplateConfigs();
        if (currentWizardStep === 4) syncEnrichmentRows();
        if (currentWizardStep === 5) populateDispatcherConfigs();

        updateWizardUI();
    } else {
        saveNewEvent();
    }
};

window.handleWizardPrev = function () {
    if (currentWizardStep > 1) {
        currentWizardStep--;
        updateWizardUI();
    }
};

function validateStep(step) {
    if (step === 1) {
        const name = document.getElementById('new-event-name').value.trim();
        const src = document.getElementById('new-event-src').value.trim();
        if (!name || !src) {
            showToast('Event Name and Source System are required', 'error');
            return false;
        }
    }
    if (step === 2) {
        if (selectedChannels.length === 0) {
            showToast('Please select at least one delivery channel', 'error');
            return false;
        }
    }
    return true;
}


window.addEnrichmentRow = function (field = '', handler = '') {
    const container = document.getElementById('enrichment-rows');
    if (!container) return;

    const rowId = 'enrich-row-' + Date.now();
    const row = document.createElement('div');
    row.className = 'enrichment-row mb-3';
    row.id = rowId;

    row.innerHTML = `
        <div class="form-group mb-0">
            <label class="text-[10px] font-bold text-slate-400 uppercase">Field Key</label>
            <input type="text" class="form-input !py-2 enrich-field" placeholder="e.g. userProfile" value="${field}"
                onfocus="lastFocusedInput = this">
        </div>
        <div class="form-group mb-0">
            <label class="text-[10px] font-bold text-slate-400 uppercase">Handler / Value</label>
            <input type="text" class="form-input !py-2 enrich-value" placeholder="@handler.method()" value="${handler}" 
                onfocus="showHandlerDiscovery(true); lastFocusedInput = this;"
                oninput="handleInputTypeAhead(this, 'handler')">
        </div>
        <button class="p-2 text-rose-500 hover:bg-rose-50 rounded-lg" onclick="removeEnrichmentRow('${rowId}')">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12"></path></svg>
        </button>
    `;
    container.appendChild(row);
};

window.removeEnrichmentRow = function (id) {
    const row = document.getElementById(id);
    if (row) row.remove();
};

function syncEnrichmentRows() {
    const container = document.getElementById('enrichment-rows');
    if (!container) return;

    // Get current fields to avoid duplicates
    const existingFields = Array.from(container.querySelectorAll('.enrich-field'))
        .map(input => input.value.trim())
        .filter(val => val !== '');

    if (window.pendingEnrichment) {
        Object.entries(window.pendingEnrichment).forEach(([field, handler]) => {
            if (!existingFields.includes(field)) {
                // If the only row is empty, remove it before adding the real ones
                const rows = container.querySelectorAll('.enrichment-row');
                if (rows.length === 1) {
                    const firstField = rows[0].querySelector('.enrich-field').value.trim();
                    const firstVal = rows[0].querySelector('.enrich-value').value.trim();
                    if (!firstField && !firstVal) rows[0].remove();
                }
                addEnrichmentRow(field, handler);
            }
        });
    }
}

async function loadAvailableHandlers() {
    try {
        const res = await fetch('/api/handlers');
        const data = await res.json();
        availableHandlers = data.handlers || [];

        console.log(`Loaded ${availableHandlers.length} handlers`);

        // Build the variable-to-handler map for suggestions
        varToHandlerMap = {};
        availableHandlers.forEach(h => {
            h.methods.forEach(m => {
                m.returns.forEach(v => {
                    const lowVar = v.toLowerCase();
                    if (!varToHandlerMap[lowVar]) varToHandlerMap[lowVar] = [];
                    varToHandlerMap[lowVar].push({ handlerId: h.id, methodName: m.name, full: `@${h.id}.${m.name}()` });
                });
            });
        });

        renderHandlerList();
    } catch (e) {
        console.error('Failed to load handlers', e);
    }
}

function renderHandlerList() {
    const container = document.getElementById('handler-list');
    if (!container) return;

    if (availableHandlers.length === 0) {
        container.innerHTML = '<div class="text-xs text-slate-400 p-4 text-center">No handlers found in database.</div>';
        return;
    }

    container.innerHTML = availableHandlers.map(h => `
        <div class="p-3 bg-white border border-slate-100 rounded-lg shadow-sm">
            <div class="flex items-center justify-between mb-2">
                <span class="text-xs font-bold text-indigo-600">@${h.id}</span>
                <span class="text-[10px] text-slate-400 uppercase font-medium">${h.name}</span>
            </div>
            <div class="space-y-1">
                ${h.methods.map(m => `
                    <div class="handler-suggestion" onmousedown="applyHandler('@${h.id}.${m.name}()'); event.preventDefault();">
                        <div class="flex items-center justify-between">
                            <span class="text-xs font-mono font-bold text-slate-700">.${m.name}()</span>
                            <div class="flex gap-1">
                                ${m.returns.map(r => `<span class="text-[9px] px-1 bg-slate-100 text-slate-500 rounded">${r}</span>`).join('')}
                            </div>
                        </div>
                        <p class="text-[10px] text-slate-500 mt-1">${m.description}</p>
                    </div>
                `).join('')}
            </div>
        </div>
    `).join('');
}

window.showHandlerDiscovery = function (show) {
    const el = document.getElementById('handler-discovery');
    if (el) el.classList.toggle('hidden', !show);
};

window.applyHandler = function (handlerStr) {
    const activeInput = document.activeElement.classList.contains('enrich-value') ? document.activeElement : lastFocusedInput;

    if (activeInput && activeInput.classList.contains('enrich-value')) {
        activeInput.value = handlerStr;
        activeInput.focus();
        // Trigger oninput manually to update any other state
        activeInput.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
        // Fallback to last added row's value input
        const rows = document.querySelectorAll('.enrich-value');
        if (rows.length > 0) {
            rows[rows.length - 1].value = handlerStr;
            rows[rows.length - 1].focus();
            rows[rows.length - 1].dispatchEvent(new Event('input', { bubbles: true }));
        }
    }
};

function populateDispatcherConfigs() {
    const container = document.getElementById('dispatcher-configs');
    if (!container) return;

    container.innerHTML = selectedChannels.map(ch => {
        const vendors = vendorOptions[ch] || ['Custom Provider'];
        return `
        <div class="p-4 border border-slate-200 rounded-xl bg-slate-50/50 mb-4">
             <div class="flex items-center gap-2 mb-4">
                <div class="w-8 h-8 rounded bg-white flex items-center justify-center shadow-sm text-indigo-600 font-bold">${ch[0]}</div>
                <h4 class="font-bold text-slate-800">${ch} Dispatcher</h4>
            </div>
            <div class="grid grid-cols-1 gap-4">
                <div class="form-group mb-0">
                    <label class="form-label">Vendor / Provider</label>
                    <select id="disp-vendor-${ch}" class="form-input">
                        ${vendors.map(v => `<option value="${v}">${v}</option>`).join('')}
                        <option value="other">Other...</option>
                    </select>
                </div>
                <div class="grid grid-cols-2 gap-4">
                    <div class="form-group mb-0">
                        <label class="form-label">Pre-Processors</label>
                        <input type="text" id="disp-pre-${ch}" class="form-input" placeholder="p1, p2"
                            oninput="handleInputTypeAhead(this, 'processor')">
                    </div>
                    <div class="form-group mb-0">
                        <label class="form-label">Post-Processors</label>
                        <input type="text" id="disp-post-${ch}" class="form-input" placeholder="p3, p4"
                            oninput="handleInputTypeAhead(this, 'processor')">
                    </div>
                </div>
            </div>
        </div>
    `}).join('');
}

function populateTemplateConfigs() {
    const container = document.getElementById('template-configs');
    if (!container) return;

    container.innerHTML = selectedChannels.map(ch => {
        if (ch === 'EMAIL') {
            return `
                <div class="p-4 border border-slate-200 rounded-xl bg-slate-50/50 mb-4">
                    <h4 class="font-bold text-slate-800 mb-3">EMAIL Message Template</h4>
                    <div class="form-group mb-4">
                        <label class="form-label">Subject Line</label>
                        <input type="text" id="tmpl-subject-${ch}" class="form-input" 
                            placeholder="Your {{orderId}} is confirmed" oninput="handleTemplateInput(this)">
                    </div>
                    <div class="form-group mb-0">
                        <label class="form-label">Email Body</label>
                        <textarea id="tmpl-text-${ch}" class="form-input min-h-[150px] template-textarea"
                            placeholder="Hello {{userName}}, ..." oninput="handleTemplateInput(this)"></textarea>
                    </div>
                </div>
            `;
        }
        return `
        <div class="p-4 border border-slate-200 rounded-xl bg-slate-50/50 mb-4">
            <h4 class="font-bold text-slate-800 mb-3">${ch} Message Template</h4>
            <div class="form-group mb-0">
                <label class="form-label">Template Text</label>
                <textarea id="tmpl-text-${ch}" class="form-input min-h-[100px] template-textarea"
                    placeholder="Hello {{userName}}, welcome!"
                    oninput="handleTemplateInput(this)"></textarea>
                <div class="flex justify-between items-center mt-2">
                    <p class="text-[10px] text-slate-400">Use {{variableName}} for dynamic fields.</p>
                    <div class="text-[9px] font-bold text-indigo-500 cursor-pointer" onclick="insertSampleVar('${ch}')">Insert Sample Variable</div>
                </div>
            </div>
        </div>
    `}).join('');
}

window.insertSampleVar = function (ch) {
    const area = document.getElementById(`tmpl-text-${ch}`);
    if (area) {
        area.value += ' {{userName}}';
        handleTemplateInput(area);
    }
};

window.handleTemplateInput = function (textarea) {
    const text = textarea.value;
    const cursorPos = textarea.selectionStart;
    const textBefore = text.slice(0, cursorPos);

    // Detect if typing inside {{...}}
    const lastOpenBraces = textBefore.lastIndexOf('{{');
    const lastCloseBraces = textBefore.lastIndexOf('}}');

    const autocompleteBox = document.getElementById('variable-autocomplete');

    if (lastOpenBraces !== -1 && lastOpenBraces > lastCloseBraces) {
        const query = textBefore.slice(lastOpenBraces + 2).trim();
        const availableVars = Object.keys(varToHandlerMap);
        const matches = availableVars.filter(v => v.toLowerCase().includes(query.toLowerCase()));

        if (matches.length > 0) {
            const rect = textarea.getBoundingClientRect();
            autocompleteBox.style.display = 'block';
            autocompleteBox.style.top = (rect.bottom + window.scrollY + 5) + 'px';
            autocompleteBox.style.left = (rect.left + window.scrollX) + 'px';

            autocompleteBox.innerHTML = matches.map(m => `
                <div class="autocomplete-item" onclick="selectVariableSuggestion('${m}', ${lastOpenBraces}, ${cursorPos}, '${textarea.id}')">
                    <span>${m}</span>
                    <span class="var-tag">Variable</span>
                </div>
            `).join('');
        } else {
            autocompleteBox.style.display = 'none';
        }
    } else {
        autocompleteBox.style.display = 'none';
    }

    // Existing logic for recommended handlers
    const regex = /\{\{([^{}]+)\}\}/g;
    let match;
    const variables = new Set();
    while ((match = regex.exec(text)) !== null) {
        variables.add(match[1].trim());
    }

    const suggestionBox = document.getElementById('handler-suggestions-container');
    const suggestionList = document.getElementById('handler-suggestions-list');

    if (variables.size > 0) {
        suggestionBox.classList.remove('hidden');

        let suggestionsHtml = '';
        variables.forEach(v => {
            const handlers = varToHandlerMap[v.toLowerCase()];
            if (handlers && handlers.length > 0) {
                handlers.forEach(h => {
                    suggestionsHtml += `
                        <div class="flex items-center justify-between p-2 bg-white rounded-lg border border-indigo-100">
                            <div>
                                <span class="text-[10px] font-bold text-slate-400 uppercase">Variable:</span>
                                <span class="text-xs font-bold text-slate-700 ml-1">{{${v}}}</span>
                                <div class="text-[10px] text-indigo-600 mt-0.5">Provided by <span class="font-mono">${h.full}</span></div>
                            </div>
                            <button class="text-[10px] font-bold px-2 py-1 bg-indigo-50 text-indigo-600 rounded hover:bg-indigo-100"
                                onclick="autoAddEnrichment('${v}', '${h.full}')">Add Handler</button>
                        </div>
                    `;
                });
            } else {
                suggestionsHtml += `
                        <div class="flex items-center justify-between p-2 bg-amber-50 rounded-lg border border-amber-100">
                            <div>
                                <span class="text-[10px] font-bold text-slate-400 uppercase">Variable:</span>
                                <span class="text-xs font-bold text-slate-700 ml-1">{{${v}}}</span>
                                <div class="text-[10px] text-amber-600 mt-0.5">No matching handler found for this variable.</div>
                            </div>
                        </div>
                    `;
            }
        });
        suggestionList.innerHTML = suggestionsHtml;
    } else {
        suggestionBox.classList.add('hidden');
    }
};

window.handleInputTypeAhead = function (input, mode) {
    const val = input.value;
    const autocompleteBox = document.getElementById('variable-autocomplete');

    let matches = [];
    let query = val;

    if (mode === 'handler') {
        // Trigger on @
        if (val.startsWith('@')) {
            query = val.slice(1).toLowerCase();
            const allHandlers = [];
            availableHandlers.forEach(h => {
                h.methods.forEach(m => {
                    allHandlers.push({ label: `@${h.id}.${m.name}()`, value: `@${h.id}.${m.name}()`, type: 'Handler' });
                });
            });
            matches = allHandlers.filter(m => m.label.toLowerCase().includes(query) || m.label.toLowerCase().includes('@' + query));
        }
    } else if (mode === 'processor') {
        // Suggested processors
        const lastPart = val.split(',').pop().trim().toLowerCase();
        if (lastPart.length >= 1) {
            const common = processorsList;
            matches = common.filter(c => c.includes(lastPart)).map(c => ({ label: c, value: c, type: 'Processor' }));
        }
    } else if (mode === 'search') {
        if (val.length >= 2) {
            matches = displayedEvents
                .filter(e => e.eventName.toLowerCase().includes(val.toLowerCase()))
                .slice(0, 5)
                .map(e => ({ label: e.eventName, value: e.eventName, type: 'Notification' }));
        }
    }

    if (matches.length > 0) {
        const rect = input.getBoundingClientRect();
        autocompleteBox.style.display = 'block';
        autocompleteBox.style.top = (rect.bottom + window.scrollY + 5) + 'px';
        autocompleteBox.style.left = (rect.left + window.scrollX) + 'px';
        autocompleteBox.style.width = rect.width + 'px';

        autocompleteBox.innerHTML = matches.map(m => `
            <div class="autocomplete-item" onmousedown="applyInputSuggestion('${m.value}', '${input.id || ''}', '${mode}', this); event.preventDefault();">
                <span>${m.label}</span>
                <span class="var-tag">${m.type}</span>
            </div>
        `).join('');
    } else {
        autocompleteBox.style.display = 'none';
    }
};

window.applyInputSuggestion = function (value, inputId, mode, element) {
    let input;
    if (inputId) {
        input = document.getElementById(inputId);
    } else {
        input = (document.activeElement && (document.activeElement.classList.contains('enrich-value') || document.activeElement.classList.contains('form-input')))
            ? document.activeElement
            : lastFocusedInput;
    }

    if (!input) return;

    if (mode === 'processor') {
        const parts = input.value.split(',').map(p => p.trim());
        parts.pop();
        parts.push(value);
        input.value = parts.join(', ') + ', ';
    } else {
        input.value = value;
    }

    document.getElementById('variable-autocomplete').style.display = 'none';
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
};

window.selectVariableSuggestion = function (varName, start, end, textareaId) {
    const textarea = document.getElementById(textareaId);
    if (!textarea) return;

    const text = textarea.value;
    const before = text.slice(0, start + 2);
    const after = text.slice(end);

    textarea.value = before + varName + '}} ' + after;
    textarea.focus();

    // Set cursor after the newly added variable
    const newPos = start + 2 + varName.length + 3;
    textarea.setSelectionRange(newPos, newPos);

    document.getElementById('variable-autocomplete').style.display = 'none';
    handleTemplateInput(textarea);
};

window.autoAddEnrichment = function (field, handler) {
    // Check if step 3 (Enrichment) already has this
    // For now we just go back to step 3 or add it silently if we can
    // The requirement says "suggest the required handlers", so we add them to the data structure
    showToast(`Added logic: ${field} mapping created`, 'success');

    // Check if already exists in inputs
    const existing = Array.from(document.querySelectorAll('.enrich-field')).find(el => el.value === field);
    if (!existing) {
        // We will store these in a temporary data structure to be merged on final save
        // or we can simply switch to step 3 and add a row.
        // Let's add it to a "pending enrichment" list.
        if (!window.pendingEnrichment) window.pendingEnrichment = {};
        window.pendingEnrichment[field] = handler;
    }
};

async function saveNewEvent() {
    const name = document.getElementById('new-event-name').value.trim();
    const desc = document.getElementById('new-event-desc').value.trim();
    const src = document.getElementById('new-event-src').value.trim();
    const active = document.getElementById('new-event-active').value === 'true';
    const batch = document.getElementById('new-event-batch').value === 'true';

    // Enrichment
    const enrichCfg = { COMMON: {} };
    document.querySelectorAll('.enrichment-row').forEach(row => {
        const field = row.querySelector('.enrich-field').value.trim();
        const value = row.querySelector('.enrich-value').value.trim();
        if (field && value) enrichCfg.COMMON[field] = value;
    });

    // Merge pending enhancements from template variables
    if (window.pendingEnrichment) {
        Object.entries(window.pendingEnrichment).forEach(([f, h]) => {
            if (!enrichCfg.COMMON[f]) enrichCfg.COMMON[f] = h;
        });
    }

    // Dispatcher & Templates
    const dispCfg = {};
    const templates = {};
    selectedChannels.forEach(ch => {
        const vendorEl = document.getElementById(`disp-vendor-${ch}`);
        dispCfg[ch] = {
            vendorType: vendorEl.value,
            preProcessors: document.getElementById(`disp-pre-${ch}`).value.split(',').map(s => s.trim()).filter(s => s),
            postProcessors: document.getElementById(`disp-post-${ch}`).value.split(',').map(s => s.trim()).filter(s => s)
        };

        if (ch === 'EMAIL') {
            templates[ch] = {
                subject: document.getElementById(`tmpl-subject-${ch}`).value.trim(),
                body: document.getElementById(`tmpl-text-${ch}`).value.trim(),
                type: 'transactional'
            };
        } else {
            templates[ch] = {
                templateText: document.getElementById(`tmpl-text-${ch}`).value.trim()
            };
        }
    });

    const eventData = {
        eventName: name,
        eventDesc: desc,
        srcSys: src,
        isActive: active,
        isBatch: batch,
        commsChl: selectedChannels,
        enrichCfg,
        dispCfg,
        templates,
        sampleData: {} // Empty for now
    };

    try {
        const btn = document.getElementById('wizard-next');
        const originalText = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Saving...';

        const res = await fetch('/api/events/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(eventData)
        });

        const result = await res.json();
        if (res.ok) {
            showToast('Notification event created successfully!', 'success');
            window.pendingEnrichment = {}; // Clear pending
            closeCreateModal();
            loadEvents(true); // Reload grid
        } else {
            showToast('Error: ' + (result.error || 'Failed to save'), 'error');
            btn.disabled = false;
            btn.textContent = originalText;
        }
    } catch (e) {
        console.error('Save failed', e);
        showToast('Failed to connect to server', 'error');
        const btn = document.getElementById('wizard-next');
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Create Notification';
        }
    }
}

// ===== Repository Analysis Feature =====

let currentRepoAnalysis = null;

async function startRepoAnalysis() {
    const repoUrl = document.getElementById('repo-url-input').value.trim();
    const branch = document.getElementById('repo-branch-input').value.trim() || 'master';

    if (!repoUrl) {
        showToast('Please enter a repository URL', 'error');
        return;
    }

    // Validate GitLab-only URLs
    const urlLower = repoUrl.toLowerCase();
    if (urlLower.includes('github.com')) {
        showToast('GitHub repositories are not supported. Please use a GitLab repository URL.', 'error');
        return;
    }
    if (urlLower.includes('bitbucket.org')) {
        showToast('Bitbucket repositories are not supported. Please use a GitLab repository URL.', 'error');
        return;
    }
    if (!urlLower.includes('gitlab')) {
        showToast('Only GitLab repositories are supported. Please provide a GitLab URL.', 'error');
        return;
    }

    console.log(`🚀 Starting analysis for: ${repoUrl} (branch: ${branch})`);

    // Show loading
    document.getElementById('repo-analysis-input').classList.add('hidden');
    document.getElementById('repo-analysis-loading').classList.remove('hidden');
    document.getElementById('repo-analysis-results').classList.add('hidden');

    // Animate stages
    updateStage('clone', 'active');
    document.getElementById('repo-loading-status').textContent = 'Cloning and analyzing repository structure...';

    try {
        console.log('📡 Sending request to backend...');
        const response = await fetch('/api/repo-analysis/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ repo_url: repoUrl, branch: branch })
        });

        console.log(`📥 Received response: ${response.status} ${response.statusText}`);
        const result = await response.json();

        if (response.ok && result.status === 'completed') {
            console.log('✅ Analysis completed successfully');
            currentRepoAnalysis = result;

            // Mark stages complete based on ACTUAL data received
            const stageMap = {
                'clone': true, // If we got here, clone succeeded
                'overview': !!result.overview,
                'api': (result.api_spec && result.api_spec.source !== 'none'),
                'report': !!result.ai_report,
                'flows': (result.api_flows && result.api_flows.flows && result.api_flows.flows.length > 0)
            };

            Object.entries(stageMap).forEach(([s, success]) => {
                const stage = document.getElementById(`stage-${s}`);
                if (stage) updateStage(s, success ? 'complete' : 'idle');
            });

            // After successful analysis, refresh history
            loadRepoHistory();

            // ... wait for stages ...
            setTimeout(() => {
                displayRepoResults(result);
            }, 500);
        } else {
            console.error('❌ Analysis failed:', result);
            const errorMsg = result.error || 'Analysis failed';
            if (result.errors && result.errors.length > 0) {
                console.error('Stage errors:', result.errors);
            }
            throw new Error(errorMsg);
        }
    } catch (error) {
        console.error('💥 Analysis error:', error);
        showToast('Analysis failed: ' + error.message, 'error');
        resetRepoAnalysis();
    }
}

async function loadRepoHistory() {
    const listContainer = document.getElementById('repo-history-list');
    if (!listContainer) return;

    try {
        const response = await fetch('/api/repo-analysis/history');
        const data = await response.json();
        const analyses = data.analyses || [];
        renderRepoHistory(analyses);
        renderNavAnalyzedRepos(analyses);
    } catch (error) {
        console.error('Failed to load history:', error);
        listContainer.innerHTML = '<div class="repo-history-empty"><p>Failed to load history</p></div>';
    }
}

function renderRepoHistory(analyses) {
    const listContainer = document.getElementById('repo-history-list');
    if (!listContainer) return;

    if (analyses.length === 0) {
        listContainer.innerHTML = `
            <div class="repo-history-empty">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                        d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                </svg>
                <p>No previous analyses found</p>
            </div>
        `;
        return;
    }

    listContainer.innerHTML = analyses.map(analysis => {
        const date = new Date(analysis.created_at).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
        });



        return `
            <div class="repo-history-item" onclick="viewSavedAnalysis('${analysis.analysis_id}')">
                <div class="repo-history-item-header">
                    <div class="repo-history-name">${analysis.project_name || 'Analysis'}</div>
                    <div class="repo-history-date">${date}</div>
                </div>
                <div class="repo-history-url">${analysis.repo_url}</div>
                <div class="repo-history-meta">
                    <span class="repo-history-badge lang">${analysis.primary_language || 'Unknown'}</span>
                    <span class="repo-history-badge" style="background: #f1f5f9; color: #475569;">Score: ${analysis.code_quality_score || 'N/A'}</span>
                </div>
            </div>
        `;
    }).join('');
}

function renderNavAnalyzedRepos(analyses) {
    const navList = document.getElementById('nav-analyzed-repos-list');
    if (!navList) return;

    if (analyses.length === 0) {
        navList.innerHTML = '<div class="px-4 py-3 text-[10px] text-slate-400 font-bold uppercase tracking-widest">No analyses yet</div>';
        return;
    }

    // Grouping logic: repo_url + branch
    const groups = {};
    analyses.forEach(a => {
        const key = `${a.repo_url}#${a.branch}`;
        if (!groups[key]) {
            groups[key] = {
                repo_url: a.repo_url,
                branch: a.branch,
                project_name: a.project_name,
                instances: []
            };
        }
        groups[key].instances.push(a);
    });

    navList.innerHTML = Object.entries(groups).map(([key, group], index) => {
        const repoName = group.project_name || group.repo_url.split('/').pop().replace('.git', '');
        const groupId = `nav-repo-group-${index}`;

        return `
            <div class="nav-repo-group">
                <button class="nav-subitem flex justify-between items-center w-full group !border-none !bg-transparent py-2" onclick="toggleNavRepoGroup('${groupId}')">
                    <div class="flex items-center gap-2 overflow-hidden">
                        <svg class="w-3.5 h-3.5 shrink-0 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                        </svg>
                        <span class="truncate text-xs font-medium text-slate-600 group-hover:text-indigo-600">${repoName}</span>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <span class="text-[9px] font-bold px-1.5 py-0.5 bg-slate-100 text-slate-400 rounded">${group.branch}</span>
                        <svg id="chevron-${groupId}" class="w-3 h-3 text-slate-400 transform transition-transform duration-200" style="transform: rotate(-90deg)" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                        </svg>
                    </div>
                </button>
                <div id="${groupId}" class="nav-repo-instances hidden pl-4 space-y-0.5 mt-0.5 mb-2">
                    ${group.instances.map(inst => {
            const date = new Date(inst.created_at);
            const dateStr = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
            const timeStr = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
            return `
                            <button class="nav-subitem py-1 text-[11px] text-slate-500 hover:text-indigo-600 w-full text-left pl-5 relative flex items-center gap-2 !border-none !bg-transparent" 
                                    onclick="viewSavedAnalysis('${inst.analysis_id}')">
                                <span class="w-1 h-1 rounded-full bg-slate-200"></span>
                                <span>${dateStr} at ${timeStr}</span>
                            </button>
                        `;
        }).join('')}
                </div>
        `;
    }).join('');
}

window.toggleNavRepoGroup = function (groupId) {
    const el = document.getElementById(groupId);
    const chevron = document.getElementById(`chevron-${groupId}`);
    if (el) {
        el.classList.toggle('hidden');
        if (el.classList.contains('hidden')) {
            chevron.style.transform = 'rotate(-90deg)';
        } else {
            chevron.style.transform = 'rotate(0deg)';
        }
    }
};

async function viewSavedAnalysis(analysisId) {
    try {
        // Show loading state briefly
        document.getElementById('repo-analysis-input').classList.add('hidden');
        document.getElementById('repo-analysis-loading').classList.remove('hidden');
        document.getElementById('repo-loading-status').textContent = 'Loading saved analysis...';

        const response = await fetch(`/api/repo-analysis/${analysisId}`);
        if (!response.ok) throw new Error('Analysis not found');

        // Switch to the correct view if not already there
        navigate('repo-analysis');

        const result = await response.json();
        currentRepoAnalysis = result;
        displayRepoResults(result);
    } catch (error) {
        console.error('Error loading analysis:', error);
        showToast('Error loading analysis: ' + error.message, 'error');
        resetRepoAnalysis();
    }
}

function updateStage(stageId, status) {
    const stage = document.getElementById(`stage-${stageId}`);
    if (!stage) return;

    stage.classList.remove('active', 'complete');
    stage.classList.add(status);

    const icon = stage.querySelector('.stage-icon');
    if (icon) {
        if (status === 'active') icon.textContent = '🔄';
        else if (status === 'complete') icon.textContent = '✅';
        else icon.textContent = '⏳';
    }
}

function resetRepoAnalysis() {
    currentRepoAnalysis = null;
    document.getElementById('repo-analysis-input').classList.remove('hidden');
    document.getElementById('repo-analysis-loading').classList.add('hidden');
    document.getElementById('repo-analysis-results').classList.add('hidden');

    // Reset stages
    ['clone', 'overview', 'api', 'report', 'flows'].forEach(s => {
        const stage = document.getElementById(`stage-${s}`);
        if (stage) {
            stage.classList.remove('active', 'complete');
            const icon = stage.querySelector('.stage-icon');
            if (icon) icon.textContent = '⏳';
        }
    });
}

function displayRepoResults(result) {
    document.getElementById('repo-analysis-loading').classList.add('hidden');
    document.getElementById('repo-analysis-results').classList.remove('hidden');

    if (!result || result.error) {
        showToast(result?.error || 'Analysis failed', 'error');
        return;
    }

    const overview = result.overview || {};

    // Header Info
    document.getElementById('repo-result-title').textContent = overview.project_name || 'Repository Analysis';

    const dateEl = document.getElementById('repo-result-date');
    if (dateEl) {
        const date = result.created_at ? new Date(result.created_at).toLocaleDateString() : new Date().toLocaleDateString();
        dateEl.textContent = `Scanned ${date}`;
    }

    if (result.errors && result.errors.length > 0) {
        console.warn('⚠️ Analysis had some partial failures:', result.errors);
        // If we have errors but also some data, we show a minor warning
        if (result.overview || result.ai_report) {
            showToast('Analysis completed with some partial errors', 'warning');
        } else {
            // If everything failed, show as error
            showToast('Repository analysis failed significantly', 'error');
        }
    }


    // Render all tabs
    renderRepoOverviewTab(result);
    renderRepoApiDocsTab(result);
    renderRepoGeneratedApiTab(result);
    renderRepoAiAnalysisTab(result);
    renderRepoApiFlowsTab(result);

    // Show first tab
    switchRepoTab('overview');
}


function switchRepoTab(tabName) {
    document.querySelectorAll('.repo-tab-content-premium').forEach(el => el.classList.add('hidden'));
    document.querySelectorAll('.repo-tab-btn-premium').forEach(btn => btn.classList.remove('active'));

    const tab = document.getElementById(`repo-tab-${tabName}`);
    const btn = document.getElementById(`repo-tab-btn-${tabName}`);

    if (tab) tab.classList.remove('hidden');
    if (btn) btn.classList.add('active');
}



function renderRepoOverviewTab(result) {
    const overview = result.overview || {};
    const container = document.getElementById('repo-tab-overview');
    if (!container) return;

    // Reset container
    container.innerHTML = '';

    if (Object.keys(overview).length === 0) {
        container.innerHTML = `
            <div class="flex flex-col items-center justify-center p-20 text-center bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200">
                <div class="p-4 bg-slate-100 rounded-full mb-4">
                    <svg class="w-8 h-8 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.172 9.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                    </svg>
                </div>
                <h3 class="text-lg font-bold text-slate-800">No Overview Data</h3>
                <p class="text-slate-500 max-w-sm mt-2">The AI was unable to generate a summary for this repository. This can happen if the codebase is very large or doesn't have a recognizable structure.</p>
            </div>
        `;
        return;
    }

    console.log('📊 Rendering Overview Tab...', overview);

    try {
        const features = (overview.key_features || []).map(f => `
            <div class="repo-feature-item">
                <svg class="w-4 h-4 check-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>
                </svg>
                <span>${f}</span>
            </div>
        `).join('');

        const modules = (overview.modules || []).map(m => `
            <div class="repo-module-card">
                <div class="repo-module-name">${m.name || 'Unnamed Module'}</div>
                <div class="repo-module-purpose">${m.purpose || 'No description provided'}</div>
                <div class="repo-module-files">
                    ${(m.key_files || []).slice(0, 4).map(f => `<span class="repo-file-tag">${f}</span>`).join('')}
                </div>
            </div>
        `).join('');

        const frameworks = (overview.frameworks_detected || []).map(f =>
            `<span class="px-3 py-1.5 bg-violet-50 text-violet-700 rounded-lg text-sm font-medium">${f}</span>`
        ).join('');

        const patterns = (overview.design_patterns || []).map(p =>
            `<span class="px-3 py-1.5 bg-slate-100 text-slate-600 rounded-lg text-sm font-medium">${p}</span>`
        ).join('');

        container.innerHTML = `
            <div class="repo-overview-grid">
                <div class="repo-overview-card">
                    <h3>
                        <span class="icon bg-violet-100 text-violet-600">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                            </svg>
                        </span>
                        Project Overview
                    </h3>
                    <div class="space-y-4">
                        ${overview.description ? `<p class="text-sm text-slate-600 leading-relaxed">${overview.description}</p>` : ''}
                        <div class="grid grid-cols-2 gap-4 pt-2">
                            <div>
                                <div class="repo-stat-label">Primary Language</div>
                                <div class="repo-stat-value text-lg">${overview.primary_language || 'Unknown'}</div>
                            </div>
                            <div>
                                <div class="repo-stat-label">Architecture</div>
                                <div class="text-lg font-bold text-slate-700">${overview.architecture_type || 'N/A'}</div>
                            </div>
                        </div>
                    </div>
                </div>
                
                <div class="repo-overview-card">
                    <h3>
                        <span class="icon bg-emerald-100 text-emerald-600">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>
                            </svg>
                        </span>
                        General Capabilities
                    </h3>
                    <div class="repo-feature-list">
                        ${features || '<p class="text-slate-400 text-sm italic">No specific features extracted.</p>'}
                    </div>
                </div>
                
                ${frameworks ? `
                <div class="repo-overview-card">
                    <h3>
                        <span class="icon bg-blue-100 text-blue-600">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z"></path>
                            </svg>
                        </span>
                        Technologies
                    </h3>
                    <div class="flex flex-wrap gap-2">${frameworks}</div>
                </div>
                ` : ''}

                ${overview.dependencies_summary ? `
                <div class="repo-overview-card">
                    <h3>
                        <span class="icon bg-slate-100 text-slate-600">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"></path>
                            </svg>
                        </span>
                        External Deps
                    </h3>
                    <div class="text-xs text-slate-500 italic">${overview.dependencies_summary}</div>
                </div>
                ` : ''}
            </div>
            
            ${modules ? `
            <div class="mt-8">
                <h3 class="text-lg font-bold text-slate-800 mb-4">Code Structure</h3>
                <div class="repo-module-grid">${modules}</div>
            </div>
            ` : ''}
            

        `;

    } catch (err) {
        console.error('❌ Error rendering Overview tab:', err);
        container.innerHTML = `<div class="p-8 text-center text-rose-500 font-medium bg-rose-50 rounded-xl border border-rose-100">
            Failed to render Project Overview. Check console for details.
        </div>`;
    }
}

async function renderApiSequenceDiagram(diagramCode, index) {
    const container = document.getElementById(`api-seq-container-${index}`);
    const diagramEl = document.getElementById(`api-seq-diagram-${index}`);
    const fallbackEl = document.getElementById(`api-logic-fallback-${index}`);

    if (!container || !diagramEl) return;
    if (!window.mermaid) {
        console.warn('Mermaid not available');
        return;
    }

    const diagId = `api_seq_${index}_${Date.now()}`;

    // Sanitize diagram code for Mermaid v10.9.5
    diagramCode = sanitizeMermaidCode(diagramCode);

    try {
        // Modern Mermaid v10 async API
        const { svg } = await mermaid.render(diagId, diagramCode);

        // Inject SVG with professional wrapper
        diagramEl.innerHTML = `
            <div class="mermaid-svg-wrapper" style="
                background: linear-gradient(135deg, rgba(99, 102, 241, 0.05) 0%, rgba(168, 85, 247, 0.05) 100%);
                border-radius: 12px;
                padding: 24px;
                transition: all 0.3s ease;
            ">
                ${svg}
            </div>
        `;

        // Add hover effect
        const wrapper = diagramEl.querySelector('.mermaid-svg-wrapper');
        wrapper.addEventListener('mouseenter', () => {
            wrapper.style.transform = 'scale(1.02)';
            wrapper.style.boxShadow = '0 10px 40px rgba(99, 102, 241, 0.15)';
        });
        wrapper.addEventListener('mouseleave', () => {
            wrapper.style.transform = 'scale(1)';
            wrapper.style.boxShadow = 'none';
        });

        container.classList.remove('hidden');
    } catch (error) {
        console.error(`❌ Failed to render sequence diagram for API ${index}:`, error);
        // Gracefully hide the diagram and show fallback
        container.classList.add('hidden');
        if (fallbackEl) {
            fallbackEl.classList.remove('hidden');
            // Add subtle error note at the top of fallback
            const errorNote = document.createElement('div');
            errorNote.className = 'mb-3 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700';
            errorNote.innerHTML = `
                <span class="font-semibold">⚠️ Diagram unavailable:</span> Error while generating sequence diagram
            `;
            fallbackEl.insertBefore(errorNote, fallbackEl.firstChild);
        }
    }
}

function renderRepoApiFlowsTab(result) {
    const apiFlows = result.api_flows || { flows: [] };
    const container = document.getElementById('repo-tab-api-flows');
    const tabBtn = document.getElementById('repo-tab-btn-api-flows');

    if (!container || !tabBtn) return;

    if (!apiFlows.flows || apiFlows.flows.length === 0) {
        tabBtn.classList.add('hidden');
        container.innerHTML = '';
        return;
    }

    // Show the tab button if we have data
    tabBtn.classList.remove('hidden');

    container.innerHTML = `
        <div class="repo-flows-container">
            <div class="mb-8 pl-4 border-l-4 border-indigo-500 flex justify-between items-end">
                <div>
                    <h3 class="text-xl font-bold text-slate-800">API Interaction Flows</h3>
                    <p class="text-sm text-slate-500 mt-1">Detailed sequence diagrams for identified API endpoints</p>
                </div>
                
            </div>
            
            <!-- Sequence Diagrams Tab -->
            <div id="subtab-content-sequence" class="subtab-content space-y-12">
                ${apiFlows.flows && apiFlows.flows.length > 0 ? apiFlows.flows.map((flow, idx) => {
        const diagramCode = flow.mermaid || "";
        let diagramHtml = "";

        // Store diagram code as base64 data attribute to avoid HTML entity encoding issues
        const diagramB64 = btoa(unescape(encodeURIComponent(diagramCode)));
        diagramHtml = `<div class="mermaid-diagram cursor-zoom-in hover:opacity-90 transition-opacity w-full flex justify-center" 
                             id="flow-diagram-${idx}" 
                             data-mermaid="${diagramB64}"
                             onclick="openZoomModal('${flow.name || `Flow ${idx + 1}`}', this)">
                            <div class="text-sm text-slate-400 py-8">Loading diagram...</div>
                        </div>`;

        return `
                    <div class="repo-flow-card bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                        <div class="p-6 border-b border-slate-50 bg-slate-50/50 flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div>
                                <h4 class="text-lg font-bold text-slate-800 mb-1">${flow.name || `Flow ${idx + 1}`}</h4>
                                <p class="text-sm text-slate-500">${flow.description || ''}</p>
                            </div>
                            ${flow.endpoint ? `
                                <div class="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-600 shadow-sm shrink-0">
                                    ${flow.endpoint}
                                </div>
                            ` : ''}
                        </div>
                        
                        <div class="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
                            <!-- Diagram Column -->
                            <div class="lg:col-span-2 p-8 bg-white overflow-hidden flex flex-col items-center justify-center min-h-[400px]">
                                <div class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                    <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                                    Interaction Flow
                                </div>
                                ${diagramHtml}
                            </div>
                            
                            <!-- Logic Column -->
                            <div class="p-8 bg-slate-50/30">
                                <div class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                    <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg>
                                    Execution Logic
                                </div>
                                <div class="space-y-3 text-sm text-slate-600 leading-relaxed">
                                    ${(Array.isArray(flow.logical_flow) ? flow.logical_flow : (typeof flow.logical_flow === 'string' ? flow.logical_flow.split('\n') : [])).map(line => {
            const cleanLine = line.trim().replace(/^[•\-\*]/, '').trim();
            return cleanLine ? `
                                            <div class="flex gap-3">
                                                <div class="w-1.5 h-1.5 rounded-full bg-indigo-400 mt-2 shrink-0"></div>
                                                <span>${cleanLine}</span>
                                            </div>
                                        ` : '';
        }).join('') || '<p class="italic text-slate-400">No logical details provided.</p>'}
                                </div>
                            </div>
                        </div>
                    </div>
                `;
    }).join('') : `
                    <div class="p-20 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                        <p class="text-slate-500">No individual API flows identified.</p>
                    </div>
                `}
            </div>
        </div>
    `;

    // Modern Mermaid v10 rendering with professional styling
    if (window.mermaid) {
        setTimeout(async () => {
            const diagrams = container.querySelectorAll('.mermaid-diagram');

            for (const diagEl of diagrams) {
                // Decode from base64 data attribute (avoids HTML entity corruption)
                const b64 = diagEl.getAttribute('data-mermaid');
                if (!b64) {
                    console.warn('No mermaid data attribute found on diagram element');
                    continue;
                }
                let content;
                try {
                    content = decodeURIComponent(escape(atob(b64)));
                } catch (e) {
                    console.error('Failed to decode mermaid base64:', e);
                    continue;
                }

                // Client-side sanitization for Mermaid v10.9.5
                content = sanitizeMermaidCode(content);

                if (!content || content.trim().length === 0) {
                    diagEl.innerHTML = `<div class="text-sm text-slate-400 py-4 italic">No diagram data available.</div>`;
                    continue;
                }

                const diagId = `mermaid_flow_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;

                try {
                    // Render with modern async API
                    const { svg } = await mermaid.render(diagId, content);

                    // Professional wrapper with glassmorphism
                    diagEl.innerHTML = `
                        <div class="diagram-professional-wrapper" style="
                            position: relative;
                            background: linear-gradient(135deg, rgba(99, 102, 241, 0.08) 0%, rgba(168, 85, 247, 0.08) 100%);
                            border-radius: 16px;
                            padding: 32px;
                            backdrop-filter: blur(10px);
                            border: 1px solid rgba(99, 102, 241, 0.1);
                            transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
                            cursor: zoom-in;
                        ">
                            <div class="diagram-badge" style="
                                position: absolute;
                                top: 12px;
                                right: 12px;
                                background: rgba(99, 102, 241, 0.9);
                                color: white;
                                padding: 4px 12px;
                                border-radius: 6px;
                                font-size: 10px;
                                font-weight: 700;
                                text-transform: uppercase;
                                letter-spacing: 0.5px;
                                backdrop-filter: blur(10px);
                            ">AI Generated</div>
                            ${svg}
                        </div>
                    `;

                    // Add interactive hover effects
                    const wrapper = diagEl.querySelector('.diagram-professional-wrapper');
                    wrapper.addEventListener('mouseenter', () => {
                        wrapper.style.transform = 'translateY(-4px)';
                        wrapper.style.boxShadow = '0 20px 60px rgba(99, 102, 241, 0.2)';
                        wrapper.style.borderColor = 'rgba(99, 102, 241, 0.3)';
                    });
                    wrapper.addEventListener('mouseleave', () => {
                        wrapper.style.transform = 'translateY(0)';
                        wrapper.style.boxShadow = 'none';
                        wrapper.style.borderColor = 'rgba(99, 102, 241, 0.1)';
                    });

                } catch (error) {
                    console.error(`❌ Failed to render diagram:`, error);
                    console.error(`📝 Diagram code was:\n`, content);
                    // Gracefully hide the failed diagram with subtle message
                    diagEl.innerHTML = `
                        <div class="px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700">
                            <span class="font-semibold">⚠️ Diagram unavailable:</span> Error while generating sequence diagram
                        </div>
                    `;
                }
            }
        }, 150);
    }
}



// --- Zoom Modal Logic ---

function openZoomModal(title, diagramEl) {
    const modal = document.getElementById('zoom-modal');
    const titleEl = document.getElementById('zoom-modal-title');
    const contentEl = document.getElementById('zoom-modal-content');
    const panContainer = document.getElementById('zoom-modal-pan-container');

    if (!modal || !contentEl) return;

    titleEl.textContent = title;

    // Check if we have an image or an SVG
    const svg = diagramEl.querySelector('svg');
    const img = diagramEl.querySelector('img');

    if (!svg && !img) return;

    let clone;
    if (img) {
        clone = img.cloneNode(true);
        clone.className = "max-w-none h-auto transition-transform duration-200 ease-out";
        clone.style.transform = `scale(${currentZoom})`;
    } else {
        clone = svg.cloneNode(true);
        clone.style.width = 'auto';
        clone.style.height = 'auto';
        clone.style.maxWidth = 'none';
        clone.style.maxHeight = 'none';
    }

    contentEl.innerHTML = '';
    contentEl.appendChild(clone);

    modal.classList.add('visible');
    document.body.style.overflow = 'hidden';

    resetZoom();
    setupPanning(panContainer);
}

function closeZoomModal(e) {
    const modal = document.getElementById('zoom-modal');
    if (!modal) return;

    modal.classList.remove('visible');
    document.body.style.overflow = '';
}

function zoomDiagram(delta) {
    const contentEl = document.getElementById('zoom-modal-content');
    if (!contentEl) return;

    currentZoom = Math.max(0.2, Math.min(5, currentZoom + delta));
    contentEl.style.transform = `scale(${currentZoom})`;
}

function resetZoom() {
    const contentEl = document.getElementById('zoom-modal-content');
    if (!contentEl) return;

    currentZoom = 1;
    contentEl.style.transform = `scale(1)`;
}

function setupPanning(container) {
    if (!container) return;

    container.addEventListener('mousedown', (e) => {
        isPanning = true;
        container.classList.add('cursor-grabbing');
        startX = e.pageX - container.offsetLeft;
        startY = e.pageY - container.offsetTop;
        scrollLeft = container.scrollLeft;
        scrollTop = container.scrollTop;
    });

    container.addEventListener('mouseleave', () => {
        isPanning = false;
        container.classList.remove('cursor-grabbing');
    });

    container.addEventListener('mouseup', () => {
        isPanning = false;
        container.classList.remove('cursor-grabbing');
    });

    container.addEventListener('mousemove', (e) => {
        if (!isPanning) return;
        e.preventDefault();
        const x = e.pageX - container.offsetLeft;
        const y = e.pageY - container.offsetTop;
        const walkX = (x - startX) * 1.5;
        const walkY = (y - startY) * 1.5;
        container.scrollLeft = scrollLeft - walkX;
        container.scrollTop = scrollTop - walkY;
    });
}



function renderRepoGeneratedApiTab(result) {
    const apiSpec = result.api_spec || {};
    const container = document.getElementById('repo-tab-generated-api');
    const tabBtn = document.getElementById('repo-tab-btn-generated-api');

    if (!container || !tabBtn) return;

    if (apiSpec.source !== 'generated') {
        tabBtn.classList.add('hidden');
        container.innerHTML = '';
        return;
    }

    tabBtn.classList.remove('hidden');

    container.innerHTML = `
        <div class="repo-api-wrapper h-full flex flex-col">
            <div class="mb-6 flex items-center justify-between">
                <div class="flex items-center gap-3">
                    <div class="p-2 bg-amber-500 rounded-lg shadow-sm">
                        <svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"></path></svg>
                    </div>
                    <div>
                        <div class="text-[10px] font-bold text-amber-500 uppercase tracking-widest leading-none mb-1">AI GENERATED OPENAPI</div>
                        <span class="text-sm font-bold text-slate-800">Generated from codebase structure</span>
                    </div>
                </div>
                <button onclick="copyToClipboard(currentRepoAnalysis.api_spec.spec)" class="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-500 hover:bg-white hover:text-indigo-600 transition-all">
                    Copy YAML
                </button>
            </div>
            <div class="flex-grow rounded-2xl border border-slate-200 overflow-hidden bg-slate-900 shadow-xl" style="height: 800px;">
                <pre class="p-6 text-xs text-slate-300 font-mono overflow-auto h-full leading-relaxed">${apiSpec.spec}</pre>
            </div>
        </div>
    `;
}

function renderRepoApiDocsTab(result) {
    const apiSpec = result.api_spec || {};
    const container = document.getElementById('repo-tab-api-docs');
    const tabBtn = document.getElementById('repo-tab-btn-api-docs');

    if (!container || !tabBtn) return;

    if (!apiSpec.spec || apiSpec.source === 'none') {
        tabBtn.classList.add('hidden');
        container.innerHTML = '';
        return;
    }

    // Show the tab button
    tabBtn.classList.remove('hidden');

    const typeLabel = (apiSpec.source === 'generated' ? 'GENERATED' : (apiSpec.type || 'openapi')).toUpperCase();
    const sourceColor = apiSpec.source === 'generated' ? 'amber' : 'indigo';

    container.innerHTML = `
        <div class="repo-api-wrapper h-full flex flex-col">
            <div class="mb-6 flex items-center justify-between">
                <div class="flex items-center gap-3">
                    <div class="p-2 bg-${sourceColor}-500 rounded-lg shadow-sm">
                        <svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
                    </div>
                    <div>
                        <div class="text-[10px] font-bold text-${sourceColor}-500 uppercase tracking-widest leading-none mb-1">${typeLabel} SPECIFICATION</div>
                        <span class="text-sm font-bold text-slate-800">${apiSpec.filename || 'Found in repository'}</span>
                    </div>
                </div>
                ${apiSpec.source === 'generated' ? `<span class="px-2 py-1 bg-amber-50 text-amber-600 text-[10px] font-bold rounded border border-amber-100 uppercase tracking-tighter">AI Prediction</span>` : ''}
            </div>
            <div class="repo-api-elements-host flex-grow rounded-2xl border border-slate-200 overflow-hidden bg-white shadow-xl" style="height: 800px; display: block !important;">
                <elements-api 
                    id="repo-stoplight-elements" 
                    router="hash" 
                    layout="sidebar" 
                    hideTryIt="false">
                </elements-api>
            </div>
        </div>
    `;

    // Load spec into Stoplight Elements
    setTimeout(() => {
        const elementsEl = document.getElementById('repo-stoplight-elements');
        if (elementsEl) {
            let spec = apiSpec.spec;
            // Defensive: if spec is a JSON string, try to parse it
            if (typeof spec === 'string' && (spec.trim().startsWith('{') || spec.trim().startsWith('['))) {
                try {
                    spec = JSON.parse(spec);
                } catch (e) {
                    console.warn('Failed to parse spec as JSON, using as string');
                }
            }
            elementsEl.apiDescriptionDocument = spec;
        }
    }, 150);
}

function renderRepoAiAnalysisTab(result) {
    const report = result.ai_report || {};
    const container = document.getElementById('repo-tab-ai-analysis');

    const improvements = (report.improvements || []).map(i => `
        <div class="repo-improvement-item">
            <span class="repo-improvement-priority ${(i.priority || 'medium').toLowerCase()}">${i.priority || 'MEDIUM'}</span>
            <div class="repo-improvement-content">
                <h4>${i.area || 'Improvement'}</h4>
                <p>${i.suggestion || ''}</p>
                ${i.impact ? `<p class="mt-2 text-xs text-violet-600 font-medium">Impact: ${i.impact}</p>` : ''}
            </div>
        </div>
    `).join('');

    const strengths = (report.strengths || []).map(s => `
        <div class="repo-feature-item">
            <svg class="w-4 h-4 check-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>
            </svg>
            <div>
                <span class="text-sm font-medium text-slate-700">${typeof s === 'object' ? (s.area || JSON.stringify(s)) : s}</span>
            </div>
        </div>
    `).join('');

    const nextSteps = (report.recommended_next_steps || []).map((step, idx) => `
        <div class="flex gap-4 items-start p-4 bg-white rounded-lg border border-slate-200">
            <span class="flex-shrink-0 w-8 h-8 bg-violet-100 text-violet-700 rounded-full flex items-center justify-center font-bold text-sm">${idx + 1}</span>
            <span class="text-sm text-slate-700">${step}</span>
        </div>
    `).join('');

    container.innerHTML = `
        <div class="repo-ai-scores">
            <div class="repo-score-card">
                <div class="repo-score-value">${report.code_quality_score || '—'}</div>
                <div class="repo-score-label">Code Quality</div>
            </div>
            <div class="repo-score-card">
                <div class="repo-score-value">${report.maintainability_score || '—'}</div>
                <div class="repo-score-label">Maintainability</div>
            </div>
            <div class="repo-score-card">
                <div class="repo-score-value">${report.test_coverage_estimate || '—'}</div>
                <div class="repo-score-label">Test Coverage</div>
            </div>
        </div>
        
        ${strengths ? `
        <div class="repo-overview-card mb-6">
            <h3 class="text-base font-bold text-slate-800 mb-4">Strengths</h3>
            <div class="repo-feature-list">${strengths}</div>
        </div>
        ` : ''}
        
        ${improvements ? `
        <div class="mb-6">
            <h3 class="text-base font-bold text-slate-800 mb-4">Recommended Improvements</h3>
            <div class="repo-improvements-list">${improvements}</div>
        </div>
        ` : ''}
        
        ${report.scalability_assessment ? `
        <div class="repo-overview-card mb-6">
            <h3 class="text-base font-bold text-slate-800 mb-3">Scalability Assessment</h3>
            <p class="text-sm text-slate-600">${report.scalability_assessment}</p>
        </div>
        ` : ''}
        
        ${nextSteps ? `
        <div>
            <h3 class="text-base font-bold text-slate-800 mb-4">Recommended Next Steps</h3>
            <div class="space-y-3">${nextSteps}</div>
        </div>
        ` : ''}
    `;
}



