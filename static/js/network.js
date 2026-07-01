/**
 * UTEC Faculty Collaboration Network – D3.js Visualization (v2)
 *
 * Visual encoding:
 *   Node color  → department (d3.schemeTableau10)
 *   Node size   → degree (sqrt scale)
 *   Edge width  → weight / shared areas (linear)
 *   Edge curve  → curved paths for readability
 *   Node halo   → bridge (high betweenness)
 *   Dashed edge → suggested collaboration
 *   Labels      → always visible for connected nodes, scaled with zoom
 */

// ── State ─────────────────────────────────────────────────────────────────
let nodesData = [], edgesData = [], suggestedLinks = [], summaryData = {};
let simulation, svg, g;
let linkGroup, nodeGroup, labelGroup, haloGroup, suggestedGroup;
let selectedNode = null;
let highlightBridges = false, highlightTopCollab = false, showSuggested = false;
let activeDeptPair = null;   // T5: which department-pair is isolated (null = all)
let selectedDepts = new Set();
let currentMinWeight = 1;
let adjacency = new Map();
let currentZoom = 1;

// Shortest path state
let pathMode = false;
let pathSource = null;

// Research area index: area → set of node ids
let areaIndex = new Map();
let activeArea = null;

const WIDTH = () => document.getElementById('viz-container').clientWidth;
const HEIGHT = () => document.getElementById('viz-container').clientHeight;

const DEPT_COLORS = d3.scaleOrdinal()
    .range(['#003B5C','#0077B6','#00B4D8','#0e7c6b','#2563eb',
            '#7c3aed','#dc2626','#ea580c','#d97706','#16a34a',
            '#0891b2','#6366f1','#be185d','#4f46e5','#059669']);

// ── Load data ─────────────────────────────────────────────────────────────
Promise.all([
    d3.json('/api/nodes'),
    d3.json('/api/edges'),
    d3.json('/api/suggested-links'),
    d3.json('/api/summary'),
]).then(([nodes, edges, suggested, summary]) => {
    nodesData = nodes;
    edgesData = edges;
    suggestedLinks = suggested;
    summaryData = summary;
    init();
});

function init() {
    buildAreaIndex();
    setupOnboarding();
    setupSVG();
    populateFilters();
    renderSummary();
    renderDeptLegend();
    bindControls();
    setupSearch();
    buildVisualization();
}

// ── Onboarding ────────────────────────────────────────────────────────────
function setupOnboarding() {
    const overlay = document.getElementById('onboarding');
    document.getElementById('btn-start').addEventListener('click', () => {
        overlay.classList.add('hidden');
    });
    document.getElementById('btn-help').addEventListener('click', () => {
        overlay.classList.remove('hidden');
    });
}

// ── SVG + zoom ────────────────────────────────────────────────────────────
function setupSVG() {
    const w = WIDTH(), h = HEIGHT();
    svg = d3.select('#network-svg').attr('width', w).attr('height', h);

    const defs = svg.append('defs');

    // Glow filter for bridges
    const glow = defs.append('filter').attr('id', 'glow');
    glow.append('feGaussianBlur').attr('stdDeviation', '3').attr('result', 'coloredBlur');
    const merge = glow.append('feMerge');
    merge.append('feMergeNode').attr('in', 'coloredBlur');
    merge.append('feMergeNode').attr('in', 'SourceGraphic');

    const zoom = d3.zoom()
        .scaleExtent([0.3, 6])
        .on('zoom', (event) => {
            g.attr('transform', event.transform);
            currentZoom = event.transform.k;
            updateLabelVisibility();
        });
    svg.call(zoom);

    g = svg.append('g');
    suggestedGroup = g.append('g').attr('class', 'suggested-links');
    linkGroup = g.append('g').attr('class', 'links');
    haloGroup = g.append('g').attr('class', 'halos');
    nodeGroup = g.append('g').attr('class', 'nodes');
    labelGroup = g.append('g').attr('class', 'labels');
}

// ── Filters ───────────────────────────────────────────────────────────────
function populateFilters() {
    const departments = [...new Set(nodesData.map(n => n.department))].sort();
    const container = document.getElementById('dept-checkboxes');

    // All / None buttons
    const actions = document.createElement('div');
    actions.className = 'dept-cb-actions';
    actions.innerHTML = `<button id="dept-all">All</button><button id="dept-none">None</button>`;
    container.appendChild(actions);

    departments.forEach(d => {
        const label = document.createElement('label');
        label.className = 'dept-cb-item';
        label.innerHTML = `
            <input type="checkbox" value="${d}" checked>
            <span class="dept-cb-dot" style="background:${DEPT_COLORS(d)}"></span>
            <span class="dept-cb-label">${shortDept(d)}</span>`;
        container.appendChild(label);
    });

    // All departments selected initially
    selectedDepts = new Set(departments);

    container.addEventListener('change', () => {
        const checked = container.querySelectorAll('input[type="checkbox"]:checked');
        selectedDepts = new Set([...checked].map(cb => cb.value));
        applyFilters();
    });

    document.getElementById('dept-all')?.addEventListener('click', () => {
        container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = true);
        selectedDepts = new Set(departments);
        applyFilters();
    });

    document.getElementById('dept-none')?.addEventListener('click', () => {
        container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
        selectedDepts = new Set();
        applyFilters();
    });

    const maxW = edgesData.length > 0 ? Math.max(...edgesData.map(e => e.weight)) : 1;
    document.getElementById('weight-slider').max = Math.max(maxW, 2);
}

function shortDept(d) {
    return d.replace('Departamento de ', '').replace('Facultad de ', '');
}

// ── Summary panel ─────────────────────────────────────────────────────────
function renderSummary() {
    const s = summaryData;
    document.getElementById('summary-stats').innerHTML = [
        ['Professors', s.total_nodes],
        ['Connections', s.total_edges],
        ['Density', s.density?.toFixed(4)],
        ['Components', s.connected_components],
        ['Main component', `${s.largest_component_size} (${s.largest_component_pct}%)`],
        ['Isolated', s.isolated_nodes],
        ['Communities', s.communities_detected],
    ].map(([l, v]) =>
        `<div class="stat-row"><span class="stat-label">${l}</span><span class="stat-value">${v}</span></div>`
    ).join('');
}

// Insights removed — the user should deduce patterns from the visualization.

// ── Department legend ─────────────────────────────────────────────────────
function renderDeptLegend() {
    const depts = [...new Set(nodesData.map(n => n.department))].sort();
    const el = document.getElementById('dept-legend');
    el.innerHTML = depts.map(d =>
        `<span class="dept-chip" data-dept="${d}"><span class="chip-dot" style="background:${DEPT_COLORS(d)}"></span>${shortDept(d)}</span>`
    ).join('');

    el.querySelectorAll('.dept-chip').forEach(chip => {
        chip.addEventListener('mouseenter', () => highlightDepartment(chip.dataset.dept));
        chip.addEventListener('mouseleave', () => { if (!selectedNode) restoreOpacity(); });
    });
}

// ── Controls ──────────────────────────────────────────────────────────────
let activeTask = null;

function clearTaskState() {
    activeTask = null;
    highlightBridges = false;
    highlightTopCollab = false;
    showSuggested = false;
    activeDeptPair = null;
    document.querySelectorAll('.task-card').forEach(b => b.classList.remove('active'));
}

function activateTask(taskName, btn) {
    const wasActive = activeTask === taskName;
    clearTaskState();
    if (wasActive) {
        if (window._viz) {
            window._viz.nodes.select('.node-ring')
                .transition().duration(300)
                .attr('fill', d => DEPT_COLORS(d.department))
                .attr('stroke', '#fff').attr('stroke-width', 2);
        }
        restoreOpacity();
        suggestedGroup?.selectAll('line').remove();
        applyFilters();
        showTaskResults(null);
        return;
    }
    activeTask = taskName;
    btn.classList.add('active');

    if (taskName === 'top-collab') {
        highlightTopCollab = true;
        applyHighlights();
        showTaskResults('top-collab');
    } else if (taskName === 'bridges') {
        highlightBridges = true;
        applyHighlights();
        showTaskResults('bridges');
    } else if (taskName === 'suggested') {
        showSuggested = true;
        renderSuggestedLinks();
        showTaskResults('suggested');
    } else if (taskName === 'communities') {
        highlightCommunities();
        showTaskResults('communities');
    } else if (taskName === 'dept-interaction') {
        highlightCrossDept();
        showTaskResults('dept-interaction');
    }
}

function showTaskResults(task) {
    const el = document.getElementById('detail-content');
    const nEl = document.getElementById('neighbor-list');
    if (!task) {
        el.innerHTML = '<div class="placeholder-box"><svg width="48" height="48" viewBox="0 0 48 48"><circle cx="24" cy="18" r="10" fill="none" stroke="#b0bec5" stroke-width="2"/><path d="M8 42c0-8.8 7.2-16 16-16s16 7.2 16 16" fill="none" stroke="#b0bec5" stroke-width="2"/></svg><p>Click on a professor node to see details</p></div>';
        nEl.innerHTML = '<div class="placeholder-box"><svg width="48" height="48" viewBox="0 0 48 48"><circle cx="14" cy="24" r="6" fill="none" stroke="#b0bec5" stroke-width="2"/><circle cx="34" cy="24" r="6" fill="none" stroke="#b0bec5" stroke-width="2"/><line x1="20" y1="24" x2="28" y2="24" stroke="#b0bec5" stroke-width="2"/></svg><p>Select a professor to see connections</p></div>';
        return;
    }

    if (task === 'top-collab') {
        const sorted = [...nodesData].filter(n => n.degree > 0).sort((a, b) => b.weighted_degree - a.weighted_degree).slice(0, 10);
        el.innerHTML = `<div class="detail-card"><h4 style="color:var(--utec-navy);margin-bottom:8px;font-size:0.8rem;">T1: MOST CONNECTED PROFESSORS</h4>
            <p style="font-size:0.72rem;color:var(--text-muted);margin-bottom:10px;">Ranked by weighted degree (total strength of connections)</p></div>`;
        nEl.innerHTML = sorted.map((n, i) => `<div class="neighbor-item" onclick="clickNodeById(${n.id})">
            <span class="neighbor-name">${i+1}. ${n.name}</span>
            <span class="neighbor-weight">WD: ${n.weighted_degree}</span></div>`).join('');
    } else if (task === 'bridges') {
        const sorted = [...nodesData].filter(n => n.betweenness > 0).sort((a, b) => b.betweenness - a.betweenness).slice(0, 10);
        el.innerHTML = `<div class="detail-card"><h4 style="color:var(--utec-navy);margin-bottom:8px;font-size:0.8rem;">T2: BRIDGE PROFESSORS</h4>
            <p style="font-size:0.72rem;color:var(--text-muted);margin-bottom:10px;">Ranked by <b>betweenness centrality</b> (BC) — how often a professor lies on the shortest paths between others. Higher = stronger bridge. <b>Comm</b> = distinct communities they connect.</p></div>`;
        nEl.innerHTML = sorted.map((n, i) => `<div class="neighbor-item" onclick="clickNodeById(${n.id})">
            <span class="neighbor-name">${i+1}. ${n.name}</span>
            <span class="neighbor-weight">BC: ${n.betweenness?.toFixed(3)} · ${n.communities_connected ?? '?'} comm</span></div>`).join('');
    } else if (task === 'communities') {
        const comms = new Map();
        nodesData.forEach(n => {
            if (n.community == null) return;
            if (!comms.has(n.community)) comms.set(n.community, []);
            comms.get(n.community).push(n);
        });
        const sorted = [...comms.entries()].sort((a, b) => b[1].length - a[1].length);
        el.innerHTML = `<div class="detail-card"><h4 style="color:var(--utec-navy);margin-bottom:8px;font-size:0.8rem;">T3: ACADEMIC COMMUNITIES</h4>
            <p style="font-size:0.72rem;color:var(--text-muted);margin-bottom:10px;">${sorted.length} communities detected via greedy modularity</p></div>`;
        nEl.innerHTML = sorted.map(([cid, members]) => {
            const depts = [...new Set(members.map(m => shortDept(m.department)))];
            const cname = members[0].community_name || `Community ${cid}`;
            return `<div class="neighbor-item" style="flex-direction:column;align-items:flex-start;gap:2px;cursor:default;">
                <span class="neighbor-name">${cname} (${members.length} professors)</span>
                <span style="font-size:0.65rem;color:var(--text-muted);">${depts.join(', ')}</span></div>`;
        }).join('');
    } else if (task === 'suggested') {
        const top = suggestedLinks.slice(0, 10);
        el.innerHTML = `<div class="detail-card"><h4 style="color:var(--utec-navy);margin-bottom:8px;font-size:0.8rem;">T4: POTENTIAL COLLABORATIONS</h4>
            <p style="font-size:0.72rem;color:var(--text-muted);margin-bottom:10px;">Hybrid link prediction for pairs with <b>no existing connection</b>, blending shared <i>exclusive</i> collaborators (Resource Allocation) with <i>topical</i> affinity (shared research-area keywords). Click a professor to see their suggestions.</p></div>`;
        nEl.innerHTML = top.map((l, i) => `<div class="neighbor-item" style="flex-direction:column;align-items:flex-start;gap:2px;cursor:default;">
            <span class="neighbor-name">${i+1}. ${l.source_name} ↔ ${l.target_name}</span>
            <span style="font-size:0.65rem;color:var(--text-muted);">${l.reason || ''}</span></div>`).join('');
    } else if (task === 'dept-interaction') {
        const crossEdges = edgesData.filter(e => {
            const s = getNode(e.source), t = getNode(e.target);
            return s && t && s.department !== t.department;
        });
        const pairCount = new Map();
        crossEdges.forEach(e => {
            const s = getNode(e.source), t = getNode(e.target);
            const key = [shortDept(s.department), shortDept(t.department)].sort().join(' ↔ ');
            pairCount.set(key, (pairCount.get(key) || 0) + 1);
        });
        const sorted = [...pairCount.entries()].sort((a, b) => b[1] - a[1]);
        const hint = activeDeptPair
            ? `Showing only <b style="color:#ff5a1f;">${activeDeptPair}</b>. Click it again (or another pair) to change.`
            : `${crossEdges.length} cross-department collaborations. <b>Click a pair</b> to isolate its connections; <b style="color:#ff5a1f;">thick lines</b> link two departments (thicker = more shared areas).`;
        el.innerHTML = `<div class="detail-card"><h4 style="color:var(--utec-navy);margin-bottom:8px;font-size:0.8rem;">T5: CROSS-DEPARTMENT INTERACTION</h4>
            <p style="font-size:0.72rem;color:var(--text-muted);margin-bottom:10px;">${hint}</p></div>`;
        nEl.innerHTML = sorted.map(([pair, count]) => {
            const active = activeDeptPair === pair;
            return `<div class="neighbor-item" onclick="filterCrossDeptPair('${pair.replace(/'/g, "\\'")}')" style="cursor:pointer;${active ? 'background:#fff1ea;border-left:3px solid #ff5a1f;' : ''}">
            <span class="neighbor-name">${pair}</span>
            <span class="neighbor-weight">${count}</span></div>`;
        }).join('');
    }
}

function highlightCommunities() {
    if (!window._viz) return;
    const { nodes, links, labels } = window._viz;
    const commColors = d3.scaleOrdinal(d3.schemeTableau10);
    nodes.select('.node-ring')
        .transition().duration(300)
        .attr('fill', d => d.community != null ? commColors(d.community) : '#94a3b8')
        .attr('stroke', d => d.community != null ? d3.color(commColors(d.community)).darker(0.5) : '#fff')
        .attr('stroke-width', 2.5);
    labels
        .style('display', d => d.degree > 0 ? 'block' : 'none')
        .attr('fill', d => d.community != null ? d3.color(commColors(d.community)).darker(1) : '#6b7280');
}

// Department-pair key for a cross-department edge, matching the T5 list keys.
function deptPairKey(d) {
    const s = getNode(d.source), t = getNode(d.target);
    if (!s || !t) return null;
    return [shortDept(s.department), shortDept(t.department)].sort().join(' ↔ ');
}

// Toggle isolation of a single department pair in the T5 view.
function filterCrossDeptPair(pair) {
    activeDeptPair = (activeDeptPair === pair) ? null : pair;
    highlightCrossDept(activeDeptPair);
    showTaskResults('dept-interaction');
}

function highlightCrossDept(pairFilter = null) {
    if (!window._viz) return;
    const { nodes, links, labels, edgeW } = window._viz;
    const XDEPT = '#ff5a1f';   // vivid accent for interdepartmental "highways"

    // An edge is "active" when it crosses departments and, if a pair is
    // selected, belongs to that specific pair.
    const isCrossEdge = d => {
        const s = getNode(d.source), t = getNode(d.target);
        if (!s || !t || s.department === t.department) return false;
        return !pairFilter || deptPairKey(d) === pairFilter;
    };

    // Nodes that sit at the end of at least one active cross-department edge = connectors
    const crossNodes = new Set();
    links.each(function(d) {
        if (isCrossEdge(d)) {
            crossNodes.add(String(getNode(d.source).id));
            crossNodes.add(String(getNode(d.target).id));
        }
    });

    // Dim everything that is not a connector
    nodes.transition().duration(250)
        .attr('opacity', d => crossNodes.has(String(d.id)) ? 1 : 0.1);

    // Connector nodes get a clean vivid ring ("interchange" nodes) — no blur/glow
    nodes.select('.node-ring').attr('filter', null);
    nodes.select('.node-ring').transition().duration(250)
        .attr('stroke', d => crossNodes.has(String(d.id)) ? XDEPT : '#fff')
        .attr('stroke-width', d => crossNodes.has(String(d.id)) ? 3.5 : 2);

    // Cross-department edges become thick highways (no glow).
    // Thickness encodes the weight (number of shared research areas).
    links.attr('filter', null);
    links.transition().duration(250)
        .attr('stroke', d => isCrossEdge(d) ? XDEPT : '#94a3b8')
        .attr('stroke-opacity', d => isCrossEdge(d) ? 0.9 : 0.03)
        .attr('stroke-width', d => isCrossEdge(d) ? Math.max(3, edgeW(d.weight) * 1.8) : edgeW(d.weight));

    labels
        .style('display', d => crossNodes.has(String(d.id)) ? 'block' : 'none')
        .attr('fill', d => crossNodes.has(String(d.id)) ? '#c2410c' : '#6b7280');
}

function clickNodeById(id) {
    const node = nodesData.find(n => n.id === id);
    if (node) {
        selectedNode = node;
        focusNode(node);
        showDetails(node);
    }
}

function bindControls() {
    document.getElementById('weight-slider').addEventListener('input', e => {
        currentMinWeight = +e.target.value;
        document.getElementById('weight-value').textContent = currentMinWeight;
        applyFilters();
    });

    document.querySelectorAll('.task-card').forEach(btn => {
        btn.addEventListener('click', () => activateTask(btn.dataset.task, btn));
    });

    document.getElementById('btn-reset').addEventListener('click', resetView);
}

// ── Build visualization ───────────────────────────────────────────────────
function buildVisualization() {
    const w = WIDTH(), h = HEIGHT();

    const maxDeg = d3.max(nodesData, d => d.degree) || 1;
    const nodeR = d3.scaleSqrt().domain([0, maxDeg]).range([8, 28]);
    const edgeW = d3.scaleLinear().domain([1, d3.max(edgesData, d => d.weight) || 1]).range([1, 6]);
    const edgeO = d3.scaleLinear().domain([1, d3.max(edgesData, d => d.weight) || 1]).range([0.2, 0.65]);

    // Adjacency
    adjacency = new Map();
    nodesData.forEach(n => adjacency.set(String(n.id), new Set()));
    edgesData.forEach(e => {
        adjacency.get(String(e.source))?.add(String(e.target));
        adjacency.get(String(e.target))?.add(String(e.source));
    });

    // Clip paths for circular images
    const defsSel = svg.select('defs');
    nodesData.forEach(d => {
        defsSel.append('clipPath')
            .attr('id', `clip-${d.id}`)
            .append('circle')
            .attr('r', nodeR(d.degree))
            .attr('cx', 0).attr('cy', 0);
    });

    // Links as curved paths
    const links = linkGroup.selectAll('path')
        .data(edgesData)
        .join('path')
        .attr('fill', 'none')
        .attr('stroke', d => {
            const c = d3.color(DEPT_COLORS(getNode(d.source)?.department));
            return c ? c.darker(0.2) : '#94a3b8';
        })
        .attr('stroke-opacity', d => edgeO(d.weight))
        .attr('stroke-width', d => edgeW(d.weight))
        .attr('stroke-linecap', 'round');

    // Halos
    const halos = haloGroup.selectAll('circle')
        .data(nodesData.filter(d => d.is_bridge))
        .join('circle')
        .attr('r', d => nodeR(d.degree) + 7)
        .attr('fill', 'none')
        .attr('stroke', '#e6a700')
        .attr('stroke-width', 3)
        .attr('stroke-opacity', 0)
        .attr('filter', 'url(#glow)');

    // Nodes as groups with image + border ring
    const nodeGroups = nodeGroup.selectAll('g.node-g')
        .data(nodesData)
        .join('g')
        .attr('class', 'node-g')
        .style('cursor', 'pointer')
        .call(drag());

    // Department color ring (background circle)
    nodeGroups.append('circle')
        .attr('class', 'node-ring')
        .attr('r', d => nodeR(d.degree) + 3)
        .attr('fill', d => DEPT_COLORS(d.department))
        .attr('stroke', '#fff')
        .attr('stroke-width', 2);

    // Fallback circle (behind image, visible when no image or image fails)
    nodeGroups.append('circle')
        .attr('class', 'node-fallback')
        .attr('r', d => nodeR(d.degree))
        .attr('fill', d => DEPT_COLORS(d.department))
        .attr('opacity', 0.7);

    // Initials text fallback (shown when no image)
    nodeGroups.append('text')
        .attr('class', 'node-initial')
        .attr('text-anchor', 'middle')
        .attr('dy', '0.35em')
        .attr('fill', '#fff')
        .attr('font-size', d => Math.max(8, nodeR(d.degree) * 0.8) + 'px')
        .attr('font-weight', '700')
        .attr('font-family', 'Inter, sans-serif')
        .attr('pointer-events', 'none')
        .text(d => (d.name || '?')[0].toUpperCase());

    // Professor image (on top of fallback).
    //
    // The ~90 avatars all live on the same CDN (cris.utec.edu.pe). Requesting
    // them all at once makes the CDN throttle the burst, so a handful fail
    // transiently. Two safeguards keep every photo visible:
    //   1. Stagger the initial request (href is assigned on a small delay per
    //      node) so we never fire ~90 requests in the same tick.
    //   2. On error, retry a few times instead of removing the element. If it
    //      still never loads, the fallback circle + initial simply show through
    //      (an SVG <image> with no valid source renders transparent).
    let imgLoadIndex = 0;
    nodeGroups.each(function(d) {
        if (!d.image_url) return;
        const gSel = d3.select(this);
        const r = nodeR(d.degree);
        const img = gSel.append('image')
            .attr('class', 'node-img')
            .attr('x', -r)
            .attr('y', -r)
            .attr('width', r * 2)
            .attr('height', r * 2)
            .attr('clip-path', `url(#clip-${d.id})`)
            .attr('preserveAspectRatio', 'xMidYMid slice');

        const imgEl = img.node();
        let attempts = 0;

        imgEl.addEventListener('load', () => {
            gSel.select('.node-fallback').attr('opacity', 0);
            gSel.select('.node-initial').style('display', 'none');
        });

        imgEl.addEventListener('error', () => {
            attempts += 1;
            if (attempts <= 3) {
                const sep = d.image_url.includes('?') ? '&' : '?';
                setTimeout(() => imgEl.setAttribute('href', d.image_url + sep + 'retry=' + attempts), 500 * attempts);
            }
            // else: give up quietly; fallback circle + initial remain visible.
        });

        // Stagger the first request to avoid a ~90-image burst.
        const delay = (imgLoadIndex++) * 35;
        setTimeout(() => imgEl.setAttribute('href', d.image_url), delay);
    });

    const nodes = nodeGroups;

    // Labels
    const labels = labelGroup.selectAll('text')
        .data(nodesData)
        .join('text')
        .attr('font-family', 'Inter, sans-serif')
        .attr('font-size', '10px')
        .attr('font-weight', d => d.is_bridge || d.is_top_collaborator ? '700' : '500')
        .attr('fill', d => d.is_bridge ? '#b38600' : d.is_top_collaborator ? '#16a34a' : '#374151')
        .attr('text-anchor', 'middle')
        .attr('dy', d => -nodeR(d.degree) - 5)
        .attr('pointer-events', 'none')
        .attr('paint-order', 'stroke')
        .attr('stroke', '#fff')
        .attr('stroke-width', '3px')
        .attr('stroke-linejoin', 'round')
        .text(d => firstName(d.name))
        .style('display', d => d.degree > 0 ? 'block' : 'none');

    // Simulation
    simulation = d3.forceSimulation(nodesData)
        .force('link', d3.forceLink(edgesData)
            .id(d => d.id)
            .distance(d => 120 / Math.sqrt(d.weight || 1))
            .strength(d => 0.4 * Math.sqrt(d.weight || 1)))
        .force('charge', d3.forceManyBody()
            .strength(d => d.degree > 0 ? -150 : -30))
        .force('center', d3.forceCenter(w / 2, h / 2))
        .force('collision', d3.forceCollide().radius(d => nodeR(d.degree) + 8))
        .force('x', d3.forceX(w / 2).strength(0.04))
        .force('y', d3.forceY(h / 2).strength(0.04))
        .on('tick', () => {
            links.attr('d', linkArc);

            nodes.attr('transform', d => `translate(${d.x},${d.y})`);
            halos.attr('cx', d => d.x).attr('cy', d => d.y);
            labels.attr('x', d => d.x).attr('y', d => d.y);

            suggestedGroup.selectAll('line')
                .attr('x1', d => findNode(d.source)?.x || 0)
                .attr('y1', d => findNode(d.source)?.y || 0)
                .attr('x2', d => findNode(d.target)?.x || 0)
                .attr('y2', d => findNode(d.target)?.y || 0);
        });

    // Store refs
    window._viz = { nodes, links, halos, labels, nodeR, edgeW, edgeO };

    // Dim hint after first hover
    let hintShown = true;
    nodes.on('mouseover.hint', () => {
        if (hintShown) {
            document.getElementById('viz-hint')?.classList.add('hidden');
            hintShown = false;
        }
    });

    setupEvents(nodes, links, halos, labels);
}

function linkArc(d) {
    const sx = d.source.x, sy = d.source.y;
    const tx = d.target.x, ty = d.target.y;
    const dx = tx - sx, dy = ty - sy;
    const dr = Math.sqrt(dx * dx + dy * dy) * 1.5;
    return `M${sx},${sy}A${dr},${dr} 0 0,1 ${tx},${ty}`;
}

function firstName(name) {
    const parts = name.split(' ');
    if (parts.length <= 2) return parts[0];
    return parts[0];
}

function getNode(ref) {
    if (typeof ref === 'object') return ref;
    return nodesData.find(n => String(n.id) === String(ref));
}

function findNode(id) {
    return nodesData.find(n => String(n.id) === String(id));
}

// ── Drag ──────────────────────────────────────────────────────────────────
function drag() {
    return d3.drag()
        .on('start', (event, d) => {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            d.fx = d.x; d.fy = d.y;
        })
        .on('drag', (event, d) => { d.fx = event.x; d.fy = event.y; })
        .on('end', (event, d) => {
            if (!event.active) simulation.alphaTarget(0);
            d.fx = null; d.fy = null;
        });
}

// ── Events ────────────────────────────────────────────────────────────────
function setupEvents(nodes, links, halos, labels) {
    nodes.on('mouseover', function(event, d) {
        if (selectedNode) return;
        focusNode(d);
        showTooltip(event, d);
    });

    nodes.on('mousemove', function(event) {
        moveTooltip(event);
    });

    nodes.on('mouseout', function() {
        if (selectedNode) return;
        restoreOpacity();
        hideTooltip();
    });

    nodes.on('click', function(event, d) {
        event.stopPropagation();

        if (pathMode) {
            findAndShowPath(d);
            return;
        }

        if (activeTask === 'suggested') {
            selectedNode = d;
            showSuggestedForNode(d);
            hideTooltip();
            return;
        }

        if (selectedNode && String(selectedNode.id) === String(d.id)) {
            selectedNode = null;
            restoreOpacity();
            clearDetails();
            return;
        }
        selectedNode = d;
        focusNode(d);
        showDetails(d);
        hideTooltip();
    });

    // Double-click → ego network
    nodes.on('dblclick', function(event, d) {
        event.stopPropagation();
        event.preventDefault();
        showEgoNetwork(d);
    });

    // Right-click → start shortest path mode
    nodes.on('contextmenu', function(event, d) {
        event.preventDefault();
        event.stopPropagation();
        startPathMode(d);
    });

    svg.on('click', () => {
        if (pathMode) return;
        if (activeArea) { activeArea = null; restoreOpacity(); return; }
        if (activeTask === 'suggested' && selectedNode) {
            selectedNode = null;
            restoreOpacity();
            renderSuggestedLinks();
            showTaskResults('suggested');
            return;
        }
        if (selectedNode) {
            selectedNode = null;
            restoreOpacity();
            clearDetails();
        }
    });
}

function focusNode(d) {
    const { nodes, links, labels } = window._viz;
    const neighbors = adjacency.get(String(d.id)) || new Set();
    const isRelated = id => String(id) === String(d.id) || neighbors.has(String(id));

    nodes.transition().duration(200)
        .attr('opacity', n => isRelated(n.id) ? 1 : 0.08);

    nodes.select('.node-ring')
        .attr('stroke', n => String(n.id) === String(d.id) ? '#003B5C' : '#fff')
        .attr('stroke-width', n => String(n.id) === String(d.id) ? 3 : 2);

    links.transition().duration(200)
        .attr('stroke-opacity', l => {
            const sid = String(l.source.id ?? l.source), tid = String(l.target.id ?? l.target);
            return (sid === String(d.id) || tid === String(d.id)) ? 0.7 : 0.02;
        })
        .attr('stroke', l => {
            const sid = String(l.source.id ?? l.source), tid = String(l.target.id ?? l.target);
            return (sid === String(d.id) || tid === String(d.id)) ? '#0077B6' : '#94a3b8';
        });

    labels
        .style('display', n => isRelated(n.id) ? 'block' : 'none')
        .attr('fill', n => String(n.id) === String(d.id) ? '#003B5C' : '#374151');
}

// ── Tooltip ───────────────────────────────────────────────────────────────
function showTooltip(event, d) {
    const tip = document.getElementById('tooltip');
    tip.style.display = 'block';

    const areas = (d.research_areas || []).slice(0, 4).join(', ');
    const moreAreas = d.research_areas?.length > 4 ? ` +${d.research_areas.length - 4} more` : '';

    const imgTag = d.image_url ? `<img class="tt-img" src="${d.image_url}" alt="">` : '';
    tip.innerHTML = `
        <div class="tt-header">${imgTag}<div><div class="tt-name">${d.name}</div>
        <div class="tt-dept">${shortDept(d.department)}</div></div></div>
        ${areas ? `<div class="tt-areas">${areas}${moreAreas}</div>` : ''}
        <div class="tt-metrics">
            <div class="tt-metric">Connections: <span>${d.degree}</span></div>
            <div class="tt-metric">Strength: <span>${d.weighted_degree}</span></div>
            <div class="tt-metric">Betweenness: <span>${d.betweenness?.toFixed(4)}</span></div>
            <div class="tt-metric">Community: <span>${d.community_name || d.community}</span></div>
        </div>`;
    moveTooltip(event);
}

function moveTooltip(event) {
    const tip = document.getElementById('tooltip');
    const rect = document.getElementById('viz-container').getBoundingClientRect();
    let x = event.clientX - rect.left + 16;
    let y = event.clientY - rect.top - 12;
    if (x + 300 > rect.width) x = event.clientX - rect.left - 310;
    if (y + 160 > rect.height) y = rect.height - 170;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
}

function hideTooltip() {
    document.getElementById('tooltip').style.display = 'none';
}

// ── Details panel ─────────────────────────────────────────────────────────
function showDetails(d) {
    const neighbors = adjacency.get(String(d.id)) || new Set();
    const el = document.getElementById('detail-content');

    const areas = (d.research_areas || []).map(a =>
        `<span class="area-tag" data-area="${a}" title="Click to highlight all professors with this area">${a}</span>`
    ).join('');

    let badges = '';
    if (d.is_bridge) badges += '<span class="dc-badge bridge">&#9670; Bridge</span>';
    if (d.is_top_collaborator) badges += '<span class="dc-badge top-collab">&#9733; Top Collaborator</span>';

    const imgHtml = d.image_url ? `<img class="dc-avatar" src="${d.image_url}" alt="${d.name}">` : '';
    el.innerHTML = `
        <div class="detail-card">
            <div class="dc-header">${imgHtml}<div><div class="dc-name">${d.name}</div>
            <div class="dc-dept">${shortDept(d.department)}</div></div></div>
            ${badges ? `<div class="dc-badges">${badges}</div>` : ''}
            <div class="dc-metrics">
                <div class="dc-row"><span class="dc-label">Connections</span><span class="dc-val">${d.degree}</span></div>
                <div class="dc-row"><span class="dc-label">Weighted degree</span><span class="dc-val">${d.weighted_degree}</span></div>
                <div class="dc-row"><span class="dc-label">Betweenness</span><span class="dc-val">${d.betweenness?.toFixed(4)}</span></div>
                <div class="dc-row"><span class="dc-label">Communities connected</span><span class="dc-val">${d.communities_connected ?? '—'}</span></div>
                <div class="dc-row"><span class="dc-label">Community</span><span class="dc-val">${d.community_name || d.community}</span></div>
                <div class="dc-row"><span class="dc-label">Citations</span><span class="dc-val">${d.citations}</span></div>
            </div>
            <div class="dc-areas">
                <h4>Research Areas</h4>
                ${areas || '<span style="color:#94a3b8">None listed</span>'}
            </div>
        </div>`;

    // Neighbors
    const nEl = document.getElementById('neighbor-list');
    if (neighbors.size === 0) {
        nEl.innerHTML = '<div class="placeholder-box"><p>No connections</p></div>';
        return;
    }

    const nNodes = nodesData.filter(n => neighbors.has(String(n.id)));
    nNodes.sort((a, b) => {
        const wa = findEdgeWeight(d.id, a.id), wb = findEdgeWeight(d.id, b.id);
        return wb - wa;
    });

    nEl.innerHTML = nNodes.map(n => {
        const w = findEdgeWeight(d.id, n.id);
        const edge = findEdge(d.id, n.id);
        const shared = edge?.shared_areas?.join(', ') || '';
        return `<div class="neighbor-item" data-id="${n.id}" title="${shared}">
            <span class="neighbor-name">${n.name}</span>
            <span class="neighbor-weight">${w} shared</span>
        </div>`;
    }).join('');

    nEl.querySelectorAll('.neighbor-item').forEach(item => {
        item.addEventListener('click', () => {
            const node = nodesData.find(n => String(n.id) === item.dataset.id);
            if (node) { selectedNode = node; focusNode(node); showDetails(node); }
        });
    });

    // Clickable area tags → Research Area Explorer
    document.querySelectorAll('.area-tag[data-area]').forEach(tag => {
        tag.addEventListener('click', (e) => {
            e.stopPropagation();
            const area = tag.dataset.area;
            if (activeArea === area) {
                activeArea = null;
                restoreOpacity();
                document.querySelectorAll('.area-tag').forEach(t => t.classList.remove('area-active'));
            } else {
                highlightArea(area);
            }
        });
    });
}

function clearDetails() {
    document.getElementById('detail-content').innerHTML =
        `<div class="placeholder-box">
            <svg width="48" height="48" viewBox="0 0 48 48"><circle cx="24" cy="18" r="10" fill="none" stroke="#b0bec5" stroke-width="2"/><path d="M8 42c0-8.8 7.2-16 16-16s16 7.2 16 16" fill="none" stroke="#b0bec5" stroke-width="2"/></svg>
            <p>Click on a professor node to see details</p>
        </div>`;
    document.getElementById('neighbor-list').innerHTML =
        `<div class="placeholder-box">
            <svg width="48" height="48" viewBox="0 0 48 48"><circle cx="14" cy="24" r="6" fill="none" stroke="#b0bec5" stroke-width="2"/><circle cx="34" cy="24" r="6" fill="none" stroke="#b0bec5" stroke-width="2"/><line x1="20" y1="24" x2="28" y2="24" stroke="#b0bec5" stroke-width="2"/></svg>
            <p>Select a professor to see connections</p>
        </div>`;
}

// ── Helpers ────────────────────────────────────────────────────────────────
function findEdgeWeight(id1, id2) {
    const edge = findEdge(id1, id2);
    return edge?.weight || 0;
}

function findEdge(id1, id2) {
    return edgesData.find(e => {
        const s = String(e.source?.id ?? e.source), t = String(e.target?.id ?? e.target);
        return (s === String(id1) && t === String(id2)) || (s === String(id2) && t === String(id1));
    });
}

// ── Restore ───────────────────────────────────────────────────────────────
function restoreOpacity() {
    const { nodes, links, labels } = window._viz;

    nodes.transition().duration(250)
        .attr('opacity', 1);

    nodes.select('.node-ring')
        .attr('filter', null)
        .attr('stroke', '#fff')
        .attr('stroke-width', 2);

    links.attr('filter', null);
    links.transition().duration(250)
        .attr('stroke-opacity', d => window._viz.edgeO(d.weight))
        .attr('stroke-width', d => window._viz.edgeW(d.weight))
        .attr('stroke', d => {
            const c = d3.color(DEPT_COLORS(getNode(d.source)?.department));
            return c ? c.darker(0.2) : '#94a3b8';
        });

    updateLabelVisibility();
    applyHighlights();
}

function updateLabelVisibility() {
    if (!window._viz) return;
    const { labels } = window._viz;
    if (selectedNode) return;

    labels.style('display', d => {
        if (d.degree === 0) return 'none';
        if (d.is_bridge || d.is_top_collaborator) return 'block';
        if (currentZoom > 1.5) return 'block';
        if (currentZoom > 1 && d.degree >= 3) return 'block';
        return d.degree >= 5 ? 'block' : 'none';
    });
}

// ── Highlight department ──────────────────────────────────────────────────
function highlightDepartment(dept) {
    const { nodes, links, labels, edgeW } = window._viz;
    const deptColor = d3.color(DEPT_COLORS(dept));

    const touchesDept = l => {
        const s = getNode(l.source), t = getNode(l.target);
        return s?.department === dept || t?.department === dept;
    };

    // Professors this department connects to (either endpoint in the department)
    const connected = new Set();
    edgesData.forEach(l => {
        if (touchesDept(l)) {
            connected.add(String(getNode(l.source).id));
            connected.add(String(getNode(l.target).id));
        }
    });

    // Light up the department's own professors AND the ones it collaborates with
    nodes.transition().duration(150)
        .attr('opacity', n => (n.department === dept || connected.has(String(n.id))) ? 1 : 0.08);

    // Illuminate every edge touching the department, in the department's colour
    links.transition().duration(150)
        .attr('stroke-opacity', l => touchesDept(l) ? 0.8 : 0.02)
        .attr('stroke', l => touchesDept(l) ? (deptColor ? deptColor.darker(0.2) : '#0077B6') : '#94a3b8')
        .attr('stroke-width', l => touchesDept(l) ? Math.max(1.5, edgeW(l.weight)) : edgeW(l.weight));

    labels.style('display', n =>
        (n.department === dept || connected.has(String(n.id))) && n.degree > 0 ? 'block' : 'none');
}

// ── Filters ───────────────────────────────────────────────────────────────
function applyFilters() {
    const { nodes, links, halos, labels } = window._viz;
    const allSelected = selectedDepts.size === 0 ||
        selectedDepts.size === [...new Set(nodesData.map(n => n.department))].length;
    const visible = new Set();
    nodesData.forEach(n => {
        if (allSelected || selectedDepts.has(n.department))
            visible.add(String(n.id));
    });

    nodes.style('display', d => visible.has(String(d.id)) ? null : 'none').attr('opacity', 1);
    halos.style('display', d => highlightBridges && visible.has(String(d.id)) ? null : 'none');

    links.style('display', d => {
        const s = String(d.source.id ?? d.source), t = String(d.target.id ?? d.target);
        return visible.has(s) && visible.has(t) && (d.weight >= currentMinWeight) ? null : 'none';
    });

    labels.style('display', d => {
        if (!visible.has(String(d.id)) || d.degree === 0) return 'none';
        if (d.is_bridge || d.is_top_collaborator) return 'block';
        return d.degree >= 3 ? 'block' : 'none';
    });

    if (showSuggested) renderSuggestedLinks();
}

// ── Highlights ────────────────────────────────────────────────────────────
function applyHighlights() {
    const { nodes, halos, links, labels } = window._viz;

    halos.transition().duration(300)
        .attr('r', d => window._viz.nodeR(d.degree) + 9)
        .attr('stroke-width', 4)
        .attr('stroke-opacity', d => highlightBridges && d.is_bridge ? 0.85 : 0);

    if (highlightBridges) {
        nodes.transition().duration(200)
            .attr('opacity', d => d.is_bridge ? 1 : 0.12);
        links.transition().duration(200)
            .attr('stroke-opacity', 0.04);
        labels.style('display', d => d.is_bridge ? 'block' : 'none');
    } else if (highlightTopCollab) {
        nodes.transition().duration(200)
            .attr('opacity', d => d.is_top_collaborator ? 1 : 0.12);
        links.transition().duration(200)
            .attr('stroke-opacity', 0.04);
        labels.style('display', d => d.is_top_collaborator ? 'block' : 'none');
    }

    nodes.select('.node-ring')
        .attr('stroke', d => {
            if (highlightBridges && d.is_bridge) return '#e6a700';
            if (highlightTopCollab && d.is_top_collaborator) return '#16a34a';
            if (selectedNode && String(selectedNode.id) === String(d.id)) return '#003B5C';
            return '#fff';
        })
        .attr('stroke-width', d => {
            if (highlightBridges && d.is_bridge) return 3.5;
            if (highlightTopCollab && d.is_top_collaborator) return 3.5;
            if (selectedNode && String(selectedNode.id) === String(d.id)) return 3;
            return 2;
        });
}

// ── Suggested links ───────────────────────────────────────────────────────
function renderSuggestedLinks() {
    if (!showSuggested) { suggestedGroup.selectAll('line').remove(); return; }
    const top = suggestedLinks.slice(0, 25);
    drawSuggestedLines(top);
}

function drawSuggestedLines(data) {
    suggestedGroup.selectAll('line')
        .data(data, d => d.source + '-' + d.target)
        .join(
            enter => enter.append('line')
                .attr('stroke', '#ea580c')
                .attr('stroke-width', 2.2)
                .attr('stroke-dasharray', '8,5')
                .attr('stroke-opacity', 0)
                .call(e => e.transition().duration(600).attr('stroke-opacity', 0.55)),
            update => update,
            exit => exit.transition().duration(300).attr('stroke-opacity', 0).remove()
        )
        .attr('x1', d => findNode(d.source)?.x || 0)
        .attr('y1', d => findNode(d.source)?.y || 0)
        .attr('x2', d => findNode(d.target)?.x || 0)
        .attr('y2', d => findNode(d.target)?.y || 0);
}

function showSuggestedForNode(d) {
    const sid = String(d.id);
    const matches = suggestedLinks.filter(l => String(l.source) === sid || String(l.target) === sid);

    drawSuggestedLines(matches);

    const relatedIds = new Set([sid]);
    matches.forEach(l => { relatedIds.add(String(l.source)); relatedIds.add(String(l.target)); });

    if (window._viz) {
        window._viz.nodes.transition().duration(200)
            .attr('opacity', n => relatedIds.has(String(n.id)) ? 1 : 0.1);
        window._viz.links.transition().duration(200).attr('stroke-opacity', 0.03);
        window._viz.labels.style('display', n => relatedIds.has(String(n.id)) ? 'block' : 'none');
    }

    const imgTag = d.image_url
        ? `<img src="${d.image_url}" style="width:48px;height:48px;border-radius:50%;object-fit:cover;border:2px solid var(--utec-blue);" onerror="this.style.display='none'">`
        : '';
    document.getElementById('detail-content').innerHTML =
        `<div class="detail-card">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
                ${imgTag}
                <div>
                    <h4 style="color:var(--utec-navy);font-size:0.8rem;margin-bottom:2px;">T4: POTENTIAL COLLABORATIONS</h4>
                    <p style="font-size:0.85rem;font-weight:700;color:var(--text-primary);">${d.name}</p>
                    <p style="font-size:0.7rem;color:var(--text-muted);">${d.department}</p>
                </div>
            </div>
            <p style="font-size:0.72rem;color:var(--text-secondary);">${matches.length} potential collaboration${matches.length !== 1 ? 's' : ''} found (no existing connection)</p>
        </div>`;

    document.getElementById('neighbor-list').innerHTML = matches.length
        ? matches.map((l, i) => {
            const otherName = String(l.source) === sid ? l.target_name : l.source_name;
            return `<div class="neighbor-item" style="flex-direction:column;align-items:flex-start;gap:2px;">
                <span class="neighbor-name">${i+1}. ${otherName}</span>
                <span style="font-size:0.65rem;color:var(--text-muted);">${l.reason || ''}</span>
            </div>`;
        }).join('')
        : '<div class="placeholder-box"><p>No suggested collaborations for this professor</p></div>';
}

// ── Area index ────────────────────────────────────────────────────────────
function buildAreaIndex() {
    areaIndex = new Map();
    nodesData.forEach(n => {
        (n.research_areas || []).forEach(a => {
            if (!areaIndex.has(a)) areaIndex.set(a, new Set());
            areaIndex.get(a).add(String(n.id));
        });
    });
}

// ── Search ────────────────────────────────────────────────────────────────
function setupSearch() {
    const input = document.getElementById('search-input');
    const results = document.getElementById('search-results');

    input.addEventListener('input', () => {
        const q = input.value.trim().toLowerCase();
        if (q.length < 2) { results.classList.remove('visible'); return; }

        const matches = [];

        // Match professors
        nodesData.forEach(n => {
            if (n.name.toLowerCase().includes(q)) {
                matches.push({ type: 'prof', node: n });
            }
        });

        // Match areas
        for (const [area, nodeIds] of areaIndex) {
            if (area.toLowerCase().includes(q)) {
                matches.push({ type: 'area', area, count: nodeIds.size });
            }
        }

        if (matches.length === 0) { results.classList.remove('visible'); return; }

        results.innerHTML = matches.slice(0, 12).map((m, i) => {
            if (m.type === 'prof') {
                return `<div class="search-result-item" data-type="prof" data-id="${m.node.id}">
                    <div class="sr-name">${m.node.name}</div>
                    <div class="sr-dept">${shortDept(m.node.department)}</div>
                </div>`;
            } else {
                return `<div class="search-result-item sr-area-match" data-type="area" data-area="${m.area}">
                    <div class="sr-area">${m.area}</div>
                    <div class="sr-dept">${m.count} professors</div>
                </div>`;
            }
        }).join('');

        results.classList.add('visible');

        results.querySelectorAll('.search-result-item').forEach(item => {
            item.addEventListener('click', () => {
                if (item.dataset.type === 'prof') {
                    const node = nodesData.find(n => String(n.id) === item.dataset.id);
                    if (node) {
                        selectedNode = node;
                        focusNode(node);
                        showDetails(node);
                        zoomToNode(node);
                    }
                } else {
                    highlightArea(item.dataset.area);
                }
                results.classList.remove('visible');
                input.value = '';
            });
        });
    });

    input.addEventListener('blur', () => {
        setTimeout(() => results.classList.remove('visible'), 200);
    });
}

function zoomToNode(node) {
    const w = WIDTH(), h = HEIGHT();
    const t = d3.zoomIdentity.translate(w/2 - node.x * 2, h/2 - node.y * 2).scale(2);
    svg.transition().duration(600).call(d3.zoom().transform, t);
}

// ── Research Area Explorer ────────────────────────────────────────────────
function highlightArea(area) {
    activeArea = area;
    const nodeIds = areaIndex.get(area);
    if (!nodeIds || nodeIds.size === 0) return;

    const { nodes, links, labels } = window._viz;

    nodes.transition().duration(200)
        .attr('opacity', n => nodeIds.has(String(n.id)) ? 1 : 0.06);

    nodes.select('.node-ring')
        .attr('stroke', n => nodeIds.has(String(n.id)) ? '#0077B6' : '#fff')
        .attr('stroke-width', n => nodeIds.has(String(n.id)) ? 3 : 2);

    links.transition().duration(200)
        .attr('stroke-opacity', l => {
            const s = String(l.source.id ?? l.source), t = String(l.target.id ?? l.target);
            return nodeIds.has(s) && nodeIds.has(t) ? 0.7 : 0.02;
        })
        .attr('stroke', l => {
            const s = String(l.source.id ?? l.source), t = String(l.target.id ?? l.target);
            return nodeIds.has(s) && nodeIds.has(t) ? '#0077B6' : '#94a3b8';
        });

    labels
        .style('display', n => nodeIds.has(String(n.id)) ? 'block' : 'none')
        .attr('fill', n => nodeIds.has(String(n.id)) ? '#003B5C' : '#6b7280');

    // Mark active tags in detail panel
    document.querySelectorAll('.area-tag').forEach(tag => {
        tag.classList.toggle('area-active', tag.textContent.trim() === area);
    });
}

// ── Shortest Path Finder ──────────────────────────────────────────────────
function startPathMode(sourceNode) {
    pathMode = true;
    pathSource = sourceNode;
    document.getElementById('search-bar').style.display = 'none';
    document.getElementById('path-banner').classList.remove('hidden');
    document.getElementById('path-status').textContent =
        `From: ${sourceNode.name} → Click another professor to find path...`;

    document.getElementById('path-cancel').onclick = cancelPathMode;
}

function cancelPathMode() {
    pathMode = false;
    pathSource = null;
    document.getElementById('path-banner').classList.add('hidden');
    document.getElementById('search-bar').style.display = '';
    restoreOpacity();
}

function findAndShowPath(targetNode) {
    if (!pathSource || String(pathSource.id) === String(targetNode.id)) return;
    pathMode = false;

    // BFS shortest path
    const path = bfsPath(String(pathSource.id), String(targetNode.id));

    if (!path) {
        document.getElementById('path-status').textContent =
            `No path between ${pathSource.name} and ${targetNode.name} (different components)`;
        setTimeout(cancelPathMode, 3000);
        return;
    }

    document.getElementById('path-status').textContent =
        `Path: ${path.map(id => findNode(id)?.name?.split(' ')[0]).join(' → ')} (${path.length - 1} hops)`;

    // Highlight path
    const pathSet = new Set(path);
    const pathEdges = new Set();
    for (let i = 0; i < path.length - 1; i++) {
        pathEdges.add(path[i] + '-' + path[i+1]);
        pathEdges.add(path[i+1] + '-' + path[i]);
    }

    const { nodes, links, labels } = window._viz;

    nodes.transition().duration(300)
        .attr('opacity', n => pathSet.has(String(n.id)) ? 1 : 0.06);

    nodes.select('.node-ring')
        .attr('stroke', n => pathSet.has(String(n.id)) ? '#dc2626' : '#fff')
        .attr('stroke-width', n => pathSet.has(String(n.id)) ? 3 : 2);

    links.transition().duration(300)
        .attr('stroke-opacity', l => {
            const s = String(l.source.id ?? l.source), t = String(l.target.id ?? l.target);
            return pathEdges.has(s + '-' + t) ? 0.9 : 0.02;
        })
        .attr('stroke', l => {
            const s = String(l.source.id ?? l.source), t = String(l.target.id ?? l.target);
            return pathEdges.has(s + '-' + t) ? '#dc2626' : '#94a3b8';
        })
        .attr('stroke-width', l => {
            const s = String(l.source.id ?? l.source), t = String(l.target.id ?? l.target);
            return pathEdges.has(s + '-' + t) ? 5 : window._viz.edgeW(l.weight);
        });

    labels
        .style('display', n => pathSet.has(String(n.id)) ? 'block' : 'none')
        .attr('fill', n => pathSet.has(String(n.id)) ? '#dc2626' : '#6b7280');

    // Show path details in right panel
    showPathDetails(path);
}

function bfsPath(startId, endId) {
    const visited = new Set();
    const queue = [[startId]];
    visited.add(startId);

    while (queue.length > 0) {
        const path = queue.shift();
        const current = path[path.length - 1];

        if (current === endId) return path;

        const neighbors = adjacency.get(current) || new Set();
        for (const neighbor of neighbors) {
            if (!visited.has(neighbor)) {
                visited.add(neighbor);
                queue.push([...path, neighbor]);
            }
        }
    }
    return null;
}

function showPathDetails(path) {
    const el = document.getElementById('detail-content');
    let html = '<div class="detail-card"><h4 style="color:#dc2626;margin-bottom:10px;font-size:0.8rem;">SHORTEST PATH</h4>';

    for (let i = 0; i < path.length; i++) {
        const node = findNode(path[i]);
        if (!node) continue;

        html += `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;">
            <div style="width:10px;height:10px;border-radius:50%;background:${DEPT_COLORS(node.department)};flex-shrink:0;"></div>
            <div>
                <div style="color:#fff;font-weight:600;font-size:0.8rem;">${node.name}</div>
                <div style="color:#6b7280;font-size:0.7rem;">${shortDept(node.department)}</div>
            </div>
        </div>`;

        if (i < path.length - 1) {
            const edge = findEdge(path[i], path[i+1]);
            const shared = edge?.shared_areas?.join(', ') || 'connected';
            html += `<div style="padding:2px 0 2px 4px;border-left:2px solid #dc2626;margin-left:4px;padding-left:14px;">
                <span style="color:#dc2626;font-size:0.7rem;">↓ ${shared}</span>
            </div>`;
        }
    }

    html += '</div>';
    el.innerHTML = html;

    document.getElementById('neighbor-list').innerHTML =
        `<div class="placeholder-box"><p style="color:#dc2626;">Path length: ${path.length - 1} hops</p></div>`;
}

// ── Ego Network ───────────────────────────────────────────────────────────
function showEgoNetwork(centerNode) {
    const overlay = document.getElementById('ego-overlay');
    overlay.classList.remove('hidden');
    document.getElementById('ego-title').textContent = `Ego Network: ${centerNode.name}`;

    const egoSvg = d3.select('#ego-svg');
    egoSvg.selectAll('*').remove();

    const w = egoSvg.node().clientWidth || WIDTH();
    const h = egoSvg.node().clientHeight || HEIGHT() - 40;

    const hop1 = adjacency.get(String(centerNode.id)) || new Set();
    const hop2 = new Set();
    hop1.forEach(nid => {
        (adjacency.get(nid) || new Set()).forEach(nid2 => {
            if (nid2 !== String(centerNode.id) && !hop1.has(nid2)) hop2.add(nid2);
        });
    });

    const egoIds = new Set([String(centerNode.id), ...hop1, ...hop2]);
    const egoNodes = nodesData.filter(n => egoIds.has(String(n.id))).map(n => ({...n}));
    const egoEdges = edgesData.filter(e => {
        const s = String(e.source?.id ?? e.source), t = String(e.target?.id ?? e.target);
        return egoIds.has(s) && egoIds.has(t);
    }).map(e => ({
        source: String(e.source?.id ?? e.source),
        target: String(e.target?.id ?? e.target),
        weight: e.weight,
        shared_areas: e.shared_areas,
    }));

    const nodeR = d3.scaleSqrt().domain([0, d3.max(egoNodes, d => d.degree) || 1]).range([8, 30]);
    const edgeW = d3.scaleLinear().domain([1, d3.max(egoEdges, d => d.weight) || 1]).range([1, 5]);

    const egoG = egoSvg.append('g');

    // Zoom
    egoSvg.call(d3.zoom().scaleExtent([0.3, 5]).on('zoom', e => egoG.attr('transform', e.transform)));

    const links = egoG.selectAll('line')
        .data(egoEdges)
        .join('line')
        .attr('stroke', '#94a3b8')
        .attr('stroke-opacity', d => hop1Connects(d, centerNode.id) ? 0.5 : 0.2)
        .attr('stroke-width', d => edgeW(d.weight));

    const nodes = egoG.selectAll('circle')
        .data(egoNodes)
        .join('circle')
        .attr('r', d => nodeR(d.degree))
        .attr('fill', d => {
            if (String(d.id) === String(centerNode.id)) return '#003B5C';
            if (hop1.has(String(d.id))) return DEPT_COLORS(d.department);
            return d3.color(DEPT_COLORS(d.department))?.brighter(0.5) || '#94a3b8';
        })
        .attr('stroke', d => String(d.id) === String(centerNode.id) ? '#0077B6' : '#fff')
        .attr('stroke-width', d => String(d.id) === String(centerNode.id) ? 4 : 2)
        .attr('opacity', d => hop2.has(String(d.id)) ? 0.6 : 1)
        .style('cursor', 'pointer');

    const labels = egoG.selectAll('text')
        .data(egoNodes)
        .join('text')
        .attr('font-family', 'Inter, sans-serif')
        .attr('font-size', d => String(d.id) === String(centerNode.id) ? '13px' : '10px')
        .attr('font-weight', d => String(d.id) === String(centerNode.id) ? '800' : '500')
        .attr('fill', d => {
            if (String(d.id) === String(centerNode.id)) return '#003B5C';
            if (hop1.has(String(d.id))) return '#1a2332';
            return '#6b7280';
        })
        .attr('text-anchor', 'middle')
        .attr('dy', d => -nodeR(d.degree) - 5)
        .attr('paint-order', 'stroke')
        .attr('stroke', '#fff')
        .attr('stroke-width', '3px')
        .attr('stroke-linejoin', 'round')
        .text(d => firstName(d.name));

    const egoSim = d3.forceSimulation(egoNodes)
        .force('link', d3.forceLink(egoEdges).id(d => d.id).distance(80).strength(0.5))
        .force('charge', d3.forceManyBody().strength(-200))
        .force('center', d3.forceCenter(w / 2, h / 2))
        .force('collision', d3.forceCollide().radius(d => nodeR(d.degree) + 10))
        .on('tick', () => {
            links.attr('x1', d => d.source.x).attr('y1', d => d.source.y)
                 .attr('x2', d => d.target.x).attr('y2', d => d.target.y);
            nodes.attr('cx', d => d.x).attr('cy', d => d.y);
            labels.attr('x', d => d.x).attr('y', d => d.y);
        });

    // Ego tooltip
    const tip = document.getElementById('tooltip');
    nodes.on('mouseover', (event, d) => {
        tip.style.display = 'block';
        const hopLabel = String(d.id) === String(centerNode.id) ? 'Center' : hop1.has(String(d.id)) ? 'Hop 1' : 'Hop 2';
        tip.innerHTML = `<div class="tt-name">${d.name}</div>
            <div class="tt-dept">${shortDept(d.department)} · ${hopLabel}</div>
            <div class="tt-metrics">
                <div class="tt-metric">Degree: <span>${d.degree}</span></div>
                <div class="tt-metric">Betweenness: <span>${d.betweenness?.toFixed(4)}</span></div>
            </div>`;
        moveTooltip(event);
    });
    nodes.on('mouseout', () => { tip.style.display = 'none'; });

    // Drag
    nodes.call(d3.drag()
        .on('start', (e, d) => { if (!e.active) egoSim.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y; })
        .on('drag', (e, d) => { d.fx = e.x; d.fy = e.y; })
        .on('end', (e, d) => { if (!e.active) egoSim.alphaTarget(0); d.fx = null; d.fy = null; })
    );

    document.getElementById('ego-close').onclick = () => {
        overlay.classList.add('hidden');
        egoSim.stop();
        egoSvg.selectAll('*').remove();
    };
}

function hop1Connects(edge, centerId) {
    return String(edge.source?.id ?? edge.source) === String(centerId) ||
           String(edge.target?.id ?? edge.target) === String(centerId);
}

// ── Reset ─────────────────────────────────────────────────────────────────
function resetView() {
    selectedNode = null;
    currentMinWeight = 1;
    activeArea = null;
    clearTaskState();
    cancelPathMode();
    document.getElementById('ego-overlay').classList.add('hidden');
    document.getElementById('search-input').value = '';
    document.getElementById('search-results').classList.remove('visible');

    const allDepts = [...new Set(nodesData.map(n => n.department))];
    selectedDepts = new Set(allDepts);
    document.querySelectorAll('#dept-checkboxes input[type="checkbox"]').forEach(cb => cb.checked = true);

    document.getElementById('weight-slider').value = 1;
    document.getElementById('weight-value').textContent = '1';

    // Restore node ring colors to department colors (in case communities changed them)
    if (window._viz) {
        window._viz.nodes.select('.node-ring')
            .attr('fill', d => DEPT_COLORS(d.department));
    }

    restoreOpacity();
    applyFilters();
    suggestedGroup.selectAll('line').remove();
    clearDetails();
    showTaskResults(null);

    svg.transition().duration(500).call(d3.zoom().transform, d3.zoomIdentity);
}
