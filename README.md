# UTEC Faculty Collaboration Network

A network visualization of faculty relationships at UTEC, built with **Flask + D3.js** and grounded in graph theory, network metrics, and visualization best practices.

## Quick Start

```bash
pip install -r requirements.txt
python scripts/build_network.py
python scripts/validate_network.py
python app.py
```

Then open [http://localhost:5000](http://localhost:5000).

---

## 1. Network Definition

| Property    | Value                          |
|-------------|--------------------------------|
| Type        | Undirected                     |
| Weighted    | Yes                            |
| Mode        | Unimodal (professor-professor) |

- **Nodes** represent faculty members at UTEC.
- **Edges** represent shared research interests between two professors.
- **Edge weight** equals the number of normalized research areas that both professors share.

### Why undirected?
A similarity relationship is symmetric: if Professor A shares interests with Professor B, the reverse is equally true.

### Why weighted?
Two professors sharing three research areas have a stronger academic affinity than two who share only one. The weight captures this intensity.

### Why unimodal?
All nodes are the same entity type (professors). A bipartite representation (professors ↔ areas) was considered but a projected unimodal graph better supports centrality analysis and community detection.

---

## 2. Metrics

### 2.1 Degree
- **Definition**: Number of distinct professors a node is directly connected to.
- **Interpretation**: High degree → broadly connected across research interests.
- **Visual encoding**: Node radius (sqrt scale to prevent dominant oversized nodes).

### 2.2 Weighted Degree
- **Definition**: Sum of edge weights incident to a node.
- **Interpretation**: Captures both breadth and depth of academic affinity. A professor with weighted degree 12 may have 4 connections averaging 3 shared areas each, indicating deep thematic overlap.
- **Usage**: Displayed in details panel; used for "top collaborator" ranking.

### 2.3 Betweenness Centrality
- **Definition**: Fraction of all shortest paths in the network that pass through a node.
- **Interpretation**: High betweenness → the professor acts as a bridge between different parts of the network. Removing this node would increase distances between other pairs.
- **Visual encoding**: Gold halo around the node. Top 10% (excluding zeros) are labeled `is_bridge`.
- **Caveat**: In very dense subgraphs, betweenness may be low even for well-connected nodes since many alternative paths exist.

### 2.4 Community Detection
- **Method**: Greedy modularity optimization (Clauset-Newman-Moore).
- **Definition**: A community is a group of nodes with denser internal connections than external ones.
- **Interpretation**: Communities may cross departmental lines, revealing interdisciplinary clusters that formal department structures do not capture.
- **Visual encoding**: Shown in tooltip and detail panel. Node color uses **department** (official structure) to allow comparison with detected communities.

### 2.5 Connected Components
- **Definition**: Maximal subgraphs where every node is reachable from every other node.
- **Interpretation**: Multiple components indicate isolated groups with no research overlap. Professors with no research areas or unique areas become isolated nodes.
- **Usage**: Reported in summary panel. Isolated nodes are preserved (not deleted) because their isolation is itself informative.

### 2.6 Density
- **Definition**: `existing edges / possible edges` for an undirected graph: `2E / (N(N-1))`.
- **Interpretation**: A density near 0 indicates a sparse network (most professors do not share areas). A density near 1 would indicate near-complete overlap.

### 2.7 Suggested Collaborations (Structural Link Prediction)
Suggestions are computed **only for pairs of professors who have no existing edge** (`networkx.non_edges`).

- **Score — Resource Allocation index**: `Σ 1/degree(z)` over every common neighbor `z` of the two professors. It rewards pairs that share many *low-degree* (exclusive) intermediaries and penalizes hub intermediaries more aggressively than Adamic-Adar (`1/k` vs `1/log k`), which empirically performs better on collaboration networks.
- **Why purely structural (no content/topic signal)?** In this network an edge is created whenever two professors share **at least one** research area. So any pair *without* an edge shares **zero** areas by construction — a content similarity such as Jaccard of research areas is always `0` for the candidate pairs and cannot add information. The meaningful signal is graph structure (shared collaborators).
- **Ranking**: sorted by descending score, breaking ties in favor of cross-department pairs (to surface interdisciplinary opportunities).
- **Interpretation**: two unconnected professors who share several *exclusive* collaborators are strong candidates to collaborate, even though they list no research area in common yet.
- **Caveat**: These are *potential* collaborations inferred from graph structure, not confirmed co-authorships.

---

## 3. Visual Encoding Rationale

| Channel        | Variable                | Scale / Encoding     |
|----------------|-------------------------|----------------------|
| Node color     | Department (categorical)| d3.schemeTableau10   |
| Node radius    | Degree (quantitative)   | d3.scaleSqrt         |
| Edge width     | Weight (quantitative)   | Linear, 0.5–5 px    |
| Edge opacity   | Weight (quantitative)   | Linear, 0.15–0.6    |
| Node halo      | is_bridge (boolean)     | Gold stroke          |
| Dashed edge    | Suggested collab.       | Orange dashed line   |
| Position       | Force-directed layout   | d3.forceSimulation   |

### Why sqrt for node radius?
Linear scaling with degree would make high-degree nodes visually dominate. The sqrt scale compresses the range so differences remain perceptible without overwhelming the layout.

### Why force-directed layout?
It naturally clusters connected nodes and separates disconnected ones. Positions reflect structural proximity, not geographic or hierarchical relationships.

### Labels
Only top collaborators and bridges show labels by default to avoid clutter. On hover or click, the selected node and its neighbors display labels.

---

## 4. Interaction Design

Follows the Information Visualization Mantra: **overview first → zoom/filter → details on demand**.

### Overview
- Full network rendered on load
- Summary statistics in left panel
- Key insights auto-generated from metrics

### Zoom / Filter
- **Department filter**: isolate a single department's subgraph
- **Weight slider**: show only edges with weight ≥ threshold (removes weak connections progressively)
- **Highlight bridges**: toggle gold halos on high-betweenness nodes
- **Highlight top collaborators**: toggle green borders on high-degree nodes
- **Show suggested collaborations**: display dashed orange lines for the top predicted pairs (Resource Allocation link prediction)
- **Reset**: return to default view

### Details on demand
- **Hover**: highlight node, its neighbors, and incident edges; dim the rest; show tooltip
- **Click**: fix selection; populate right panel with full metrics, research areas, and sorted neighbor list
- **Legend hover**: mousing over a department chip highlights that department in the graph

---

## 5. Data Processing

### Research area normalization
1. Split on semicolons (primary delimiter in the source data)
2. Lowercase, strip whitespace and trailing punctuation
3. Remove noise entries (RENACYT levels like "Nivel VII", award names like "Carlos Monge IV")
4. Unify synonyms (e.g., "machine learning" → "aprendizaje automático", "AI" → "inteligencia artificial")
5. Deduplicate within each professor

### Edge construction
- An edge is created between two professors if they share ≥ 1 normalized research area
- Weight = number of shared areas
- No self-loops; no duplicate edges

---

## 6. Project Structure

```
utec_network_visualization/
├── app.py                  Flask server
├── requirements.txt        Python dependencies
├── README.md               This file
├── data/
│   ├── faculty_network_filtered.json   Raw input data
│   ├── nodes.json          Processed nodes with metrics
│   ├── edges.json          Edges with weights and shared areas
│   ├── suggested_links.json Link-prediction collaboration suggestions (Resource Allocation)
│   └── summary.json        Network-level statistics
├── scripts/
│   ├── inspect_data.py     Explore raw data structure
│   ├── build_network.py    Build graph, compute metrics, generate outputs
│   └── validate_network.py Validate generated network data
├── templates/
│   └── index.html          Main page template
└── static/
    ├── css/style.css       Styles
    └── js/network.js       D3 visualization
```

---

## 7. Limitations

1. **Edges represent research-area similarity, not confirmed co-authorship.** Two professors sharing the area "machine learning" are connected even if they have never collaborated on a paper.

2. **Suggested collaborations are hypotheses, not predictions.** They use graph-structure link prediction (Resource Allocation over shared collaborators) and have not been validated against actual collaboration history.

3. **Force-directed positions indicate network structure, not physical location or ranking.** Node proximity in the visualization reflects connectivity patterns, not geographic closeness or academic hierarchy.

4. **Research area normalization is approximate.** Some semantically similar areas (e.g., "robotics" and "automation") are kept separate because aggressive merging risks conflating distinct fields.

5. **Some professors have no listed research areas** and therefore appear as isolated nodes with no connections. This is preserved intentionally—the absence of data is itself informative.

6. **Community detection depends on graph structure at the time of computation.** Changing the weight threshold or filtering would alter detected communities.
