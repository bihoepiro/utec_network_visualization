"""
Build the faculty collaboration network from raw data.

Produces:
  - data/nodes.json   : professors with computed metrics
  - data/edges.json   : edges based on shared research areas
  - data/suggested_links.json : potential collaborations via Jaccard similarity

Graph type: undirected, weighted, unimodal (professor-professor).
Edge weight = number of shared normalized research areas.
"""
import json
import os
import re
from itertools import combinations
from collections import Counter

import networkx as nx

DATA_DIR = os.path.join(os.path.dirname(__file__), '..', 'data')

# ---------------------------------------------------------------------------
# Synonym map for normalizing research areas
# ---------------------------------------------------------------------------
SYNONYM_MAP = {
    'ai': 'inteligencia artificial',
    'a.i.': 'inteligencia artificial',
    'artificial intelligence': 'inteligencia artificial',
    'ml': 'aprendizaje automático',
    'machine learning': 'aprendizaje automático',
    'deep learning': 'aprendizaje profundo',
    'aprendizaje profundo de geometría': 'aprendizaje profundo',
    'data science': 'ciencia de datos',
    'data mining': 'minería de datos',
    'minería de datos': 'minería de datos',
    'big data': 'big data',
    'biomechanics': 'biomecánica',
    'biocemánica ortopédica': 'biomecánica',
    'bioengineering': 'bioingeniería',
    'rehabilitation': 'rehabilitación',
    'robotics': 'robótica',
    'robótica médica': 'robótica',
    'robótica móvil': 'robótica',
    'robótica autónoma': 'robótica',
    'robótica para rehabilitación y asistencia': 'robótica',
    'microrobótica': 'robótica',
    'software engineering': 'ingeniería de software',
    'ingenieria de software': 'ingeniería de software',
    'análisis y desarrollo de software': 'ingeniería de software',
    'computer vision': 'visión por computadora',
    'operations research': 'investigación de operaciones',
    'renewable energies': 'energías renovables',
    'renewable energy': 'energías renovables',
    'environmental engineering': 'ingeniería ambiental',
    'representation learning': 'aprendizaje de representaciones',
    'business and economics': 'negocios y economía',
    'machine learning y deep learning a sistemas inteligentes': 'aprendizaje automático',
    'aprendizaje automático para clasificación y pronóstico en diversas aplicaciones': 'aprendizaje automático',
    'aprendizaje automático en inmunología': 'aprendizaje automático',
    'aprendizaje automático y algorítmica': 'aprendizaje automático',
    'inteligencia artificial': 'inteligencia artificial',
    'ciencia de datos': 'ciencia de datos',
    'análisis de datos': 'ciencia de datos',
    'simulación y análisis de datos': 'ciencia de datos',
    'visualización de datos': 'visualización de datos',
    'análisis visual': 'visualización de datos',
    'representación de datos': 'visualización de datos',
    'estadística': 'estadística',
    'estadística aplicada': 'estadística',
    'probabilidades': 'estadística',
    'matemática aplicada': 'matemática aplicada',
    'investigación de operaciones': 'investigación de operaciones',
    'optimización combinatoria': 'investigación de operaciones',
    'métodos heurísticos': 'investigación de operaciones',
    'biomecánica': 'biomecánica',
    'biomateriales': 'biomateriales',
    'uso de fibras naturales para biomateriales y químicos': 'biomateriales',
    'materiales compuestos con fibras naturales': 'materiales compuestos',
    'materiales compuestos para construcción': 'materiales compuestos',
    'diseño y cálculo estructural en acero y materiales compuestos y plásticos': 'materiales compuestos',
    'ciencia de los materiales': 'ciencia de materiales',
    'nanomateriales': 'nanomateriales',
    'nanomateriales y semiconductores': 'nanomateriales',
    'biología sintética': 'biología sintética',
    'biotecnología': 'biotecnología',
    'bioinformática': 'bioinformática',
    'ingeniería genética': 'ingeniería genética',
    'medio ambiente': 'medio ambiente',
    'ingeniería ambiental': 'ingeniería ambiental',
    'educación': 'educación',
    'investigación e innovación en métodos de enseñanza y de evaluación en universidades': 'educación',
    'transformación de los modelos educativos': 'educación',
    'energías renovables': 'energías renovables',
    'integración de energías renovables': 'energías renovables',
    'eficiencia energética': 'eficiencia energética',
    'eficiencia energética térmica': 'eficiencia energética',
    'ingeniería electrónica': 'ingeniería electrónica',
    'elementos finitos': 'elementos finitos',
    'análisis por elementos finitos': 'elementos finitos',
    'elementos micro-finitos': 'elementos finitos',
    'diseño estructural y caracterización de materiales': 'diseño estructural',
    'análisis del comportamiento de materiales para estructuras': 'diseño estructural',
    'diseño de productos': 'diseño de productos',
    'simulaciones computacionales': 'simulación computacional',
    'simulación molecular': 'simulación computacional',
    'modelamiento computacional': 'simulación computacional',
    'física computacional': 'simulación computacional',
    'simulaciones': 'simulación computacional',
    'sistemas logísticos alimentarios': 'sistemas logísticos',
    'logística y ventas del canal tradicional': 'sistemas logísticos',
    'sistemas de distribución del canal tradicional': 'sistemas logísticos',
    'gestión de operaciones': 'gestión de operaciones',
    'opeaciones industriales': 'gestión de operaciones',
    'gestión empresarial': 'gestión empresarial',
    'gestión financiera': 'finanzas',
    'finanas': 'finanzas',
    'finanzas corporativas': 'finanzas',
    'patrimonio y su gestión participativa': 'patrimonio cultural',
    'conservación del patrimonio': 'patrimonio cultural',
    'arte de los virreinatos americanos': 'patrimonio cultural',
    'materialidad y técnicas de patrimonio cultural': 'patrimonio cultural',
    'estudios de patrimonio': 'patrimonio cultural',
    'procesamiento de señales biomédicas': 'procesamiento de señales',
    'adquisición de señales': 'procesamiento de señales',
    'procesamiento de imágenes': 'procesamiento de imágenes',
    'visión por computadora': 'visión por computadora',
    'sistemas inteligentes': 'sistemas inteligentes',
    'estructuras inteligentes': 'sistemas inteligentes',
    'redes eléctricas inteligentes': 'sistemas inteligentes',
    'automatización': 'automatización y control',
    'modelado y control de sistemas mecánicos y mecatrónicos': 'automatización y control',
    'modelamiento de sistemas no lineales': 'automatización y control',
    'identificación de sistemas': 'automatización y control',
    'sociología': 'sociología',
    'sociología de las organizaciones': 'sociología',
    'gestión de la innovación': 'gestión de la innovación',
    'consultoría empresarial': 'gestión empresarial',
    'responsabilidad social': 'responsabilidad social',
    'series temporales': 'ciencia de datos',
    'ingeniería de software': 'ingeniería de software',
    'arquitectura de software': 'ingeniería de software',
    'arquitectura orientada a servicios': 'ingeniería de software',
    'computación sostenible': 'computación sostenible',
    'sistemas embebidos': 'sistemas embebidos',
    'sistemas reconfigurables': 'sistemas embebidos',
    'redes de sensores inalámbricos': 'redes de comunicación',
    'redes de comunicación': 'redes de comunicación',
    'ingeniería sísmica basada en el rendimiento y el riesgo sísmico': 'ingeniería sísmica',
    'termodinámica': 'termodinámica',
    'análisis termodinámicos': 'termodinámica',
    'bioprocesos': 'bioprocesos',
    'ingeniería de bioprocesos': 'bioprocesos',
    'ingeniería bioquímica': 'bioprocesos',
    'bioquímica clínica': 'bioquímica',
    'microbiología': 'microbiología',
    'biocombustibles': 'biocombustibles',
    'biogás y energías de biomasa': 'biocombustibles',
    'gestión de proyectos de construcción con un enfoque en la entrega integrada de proyectos (ipd) con el apoyo de lean': 'gestión de proyectos',
    'teoría de grafos': 'teoría de grafos',
    'conteo y teoría de grafos': 'teoría de grafos',
    'estructuras discretas': 'matemáticas discretas',
    'matemáticas discretas': 'matemáticas discretas',
    'dinámica no lineal y conexiones entre gravedad y termodinámica': 'física teórica',
    'fenomenología de la gravedad fuerte y ondas gravitacionales': 'física teórica',
    'cosmología del universo primitivo: inflación cósmica y teorías alternativas': 'física teórica',
    'interfase cerebro computadora (bci)': 'neurociencia',
    'interfaz cerebro-lenguaje': 'neurociencia',
    'neurociencia': 'neurociencia',
    'descontaminación del agua': 'tratamiento de agua',
    'calidad de aire': 'ingeniería ambiental',
    'hidráulica': 'hidrología',
    'hidrología de montaña': 'hidrología',
    'hidrología de zonas áridas': 'hidrología',
    'procesos hidrológicos': 'hidrología',
    'ingeniería hidrológica': 'hidrología',
    'administracion del agua': 'hidrología',
    'hidroclimatología': 'hidrología',
    'impactos de la variabilidad y el cambio climático': 'cambio climático',
    'dispositivos sensoriales': 'sensores',
    'high performance computing': 'computación de alto rendimiento',
    'modelos interdisciplinarios de alto rendimiento computacional (hpc, bigdata)': 'computación de alto rendimiento',
    'desarrollo de algoritmos para gpu y sistemas híbridos (cpu+gpu)': 'computación de alto rendimiento',
    'desarrollo de hardware y software para hpc': 'computación de alto rendimiento',
    'sistemas perceptivos híbridos': 'visión por computadora',
    'arqueología': 'arqueología',
    'antropología': 'antropología',
    'antropología del movimiento e interacciones interregionales': 'antropología',
    'inmunología del cáncer (oncología)': 'inmunología',
    'inmunología molecular': 'inmunología',
    'biofísica de proteínas': 'biofísica',
    'sistemas biológicos para combatir enfermedades': 'biología',
    'regeneración de tejidos y biología de células madre': 'biología celular',
    'señalización temprana de células t': 'biología celular',
    'mecanobiología de células t y receptores pd 1': 'biología celular',
    'proyectos relacionados con las áreas de ciencia de computación': 'ciencia de la computación',
    'informática': 'ciencia de la computación',
    'métodos de demostración': 'matemáticas discretas',
    'algoritmos': 'algoritmos',
}

# Patterns that are not real research areas (RENACYT levels, award names, etc.)
NOISE_PATTERNS = [
    r'^nivel\s',
    r'^carlos monge',
    r'^maria rostworowski',
    r'^\d+$',
]


def load_raw_data():
    path = os.path.join(DATA_DIR, 'faculty_network_filtered.json')
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)


def normalize_area(area_str):
    """Normalize a single research area string."""
    a = area_str.strip().lower()
    a = a.rstrip('.').rstrip(',').rstrip(';').strip()
    a = re.sub(r'\s+', ' ', a)
    a = a.strip('"').strip("'").strip()
    if not a or len(a) < 3:
        return None
    for pattern in NOISE_PATTERNS:
        if re.match(pattern, a):
            return None
    return SYNONYM_MAP.get(a, a)


# Connective words to ignore when comparing research areas at the word level.
TOKEN_STOPWORDS = {
    'de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'en', 'para', 'con', 'por',
    'a', 'al', 'o', 'u', 'un', 'una', 'sobre', 'entre', 'sus', 'su',
    'and', 'of', 'the', 'in', 'for', 'to', 'on', 'with', 'based',
}


def area_tokens(areas):
    """Return the set of meaningful word tokens across a list of research areas.

    Unlike exact-area matching, this captures topical affinity between areas that
    are related but not identical (e.g. 'aprendizaje automático' vs 'aprendizaje
    profundo' share the token 'aprendizaje').
    """
    tokens = set()
    for area in areas:
        for tok in re.split(r'[^a-záéíóúñ0-9]+', area.lower()):
            if len(tok) >= 3 and tok not in TOKEN_STOPWORDS:
                tokens.add(tok)
    return tokens


def parse_research_areas(raw_str):
    """Parse semicolon/comma-separated research areas into a deduplicated list."""
    if not raw_str or not raw_str.strip():
        return []
    parts = raw_str.replace(';', '|').split('|')
    areas = []
    for part in parts:
        normalized = normalize_area(part)
        if normalized and normalized not in areas:
            areas.append(normalized)
    return areas


def build_graph(nodes_raw):
    """Build a NetworkX graph and return (G, node_data_list, edge_data_list)."""
    G = nx.Graph()

    professors = []
    for n in nodes_raw:
        pid = str(n['id'])
        areas = parse_research_areas(n.get('research_areas', ''))
        prof = {
            'id': pid,
            'name': n['name'],
            'department': n.get('department', 'Unknown Department'),
            'research_areas': areas,
            'email': n.get('email', ''),
            'citations': n.get('citations', 0),
            'image_url': n.get('image_url', ''),
            'research_groups': n.get('research_groups', ''),
        }
        professors.append(prof)
        G.add_node(pid, **prof)

    edges = []
    seen_pairs = set()
    for i, p1 in enumerate(professors):
        for j, p2 in enumerate(professors):
            if j <= i:
                continue
            shared = set(p1['research_areas']) & set(p2['research_areas'])
            if shared:
                pair = tuple(sorted([p1['id'], p2['id']]))
                if pair not in seen_pairs:
                    seen_pairs.add(pair)
                    weight = len(shared)
                    G.add_edge(p1['id'], p2['id'], weight=weight,
                               shared_areas=sorted(shared),
                               relation_type='shared_research_interests')
                    edges.append({
                        'source': p1['id'],
                        'target': p2['id'],
                        'weight': weight,
                        'shared_areas': sorted(shared),
                        'relation_type': 'shared_research_interests',
                    })

    return G, professors, edges


def name_communities(communities, professors):
    """Label each community by the research areas its members most share.

    Returns a list of names aligned with the community index. A community is
    named after the up-to-two most frequent research areas among its members
    (requiring at least 2 members to share an area so the label is meaningful);
    if members list no shared areas, it falls back to the dominant department.
    """
    prof_map = {p['id']: p for p in professors}
    names = []
    for comm in communities:
        area_counter = Counter()
        dept_counter = Counter()
        for node_id in comm:
            p = prof_map.get(node_id)
            if not p:
                continue
            for area in p['research_areas']:
                area_counter[area] += 1
            dept_counter[p['department']] += 1

        shared = [a for a, c in area_counter.most_common() if c >= 2][:2]
        if shared:
            label = ' / '.join(a.title() for a in shared)
        elif area_counter:
            label = area_counter.most_common(1)[0][0].title()
        elif dept_counter:
            label = dept_counter.most_common(1)[0][0]
        else:
            label = 'Mixed'
        names.append(label)
    return names


def compute_metrics(G, professors):
    """Compute centrality metrics and community detection."""
    degree_dict = dict(G.degree())
    weighted_degree_dict = dict(G.degree(weight='weight'))

    # Betweenness treats edge weight as distance/cost, but our 'weight' is
    # affinity (shared research areas), where higher = stronger. Invert it so
    # that stronger collaborations count as shorter distances.
    for u, v, d in G.edges(data=True):
        d['distance'] = 1.0 / d['weight']
    betweenness = nx.betweenness_centrality(G, weight='distance')

    components = list(nx.connected_components(G))
    num_components = len(components)
    largest_component_size = max(len(c) for c in components) if components else 0

    try:
        from networkx.algorithms.community import greedy_modularity_communities
        communities = list(greedy_modularity_communities(G))
    except Exception:
        communities = [set(c) for c in components]

    community_map = {}
    for idx, comm in enumerate(communities):
        for node_id in comm:
            community_map[node_id] = idx

    community_names = name_communities(communities, professors)

    betweenness_values = [v for v in betweenness.values() if v > 0]
    if betweenness_values:
        threshold_90 = sorted(betweenness_values, reverse=True)
        top_10_pct_idx = max(1, len(threshold_90) // 10)
        bridge_threshold = threshold_90[min(top_10_pct_idx - 1, len(threshold_90) - 1)]
    else:
        bridge_threshold = float('inf')

    max_degree = max(degree_dict.values()) if degree_dict else 1
    top_collab_threshold = max(1, int(max_degree * 0.7))

    density = nx.density(G)

    for prof in professors:
        pid = prof['id']
        prof['degree'] = degree_dict.get(pid, 0)
        prof['weighted_degree'] = weighted_degree_dict.get(pid, 0)
        prof['betweenness'] = round(betweenness.get(pid, 0), 6)
        prof['community'] = community_map.get(pid, -1)
        prof['community_name'] = community_names[prof['community']] if prof['community'] >= 0 else ''

        # How many distinct communities this professor touches (own + neighbors').
        # A high count backs up the "bridge" interpretation of betweenness.
        touched = {community_map[pid]} if pid in community_map else set()
        for nb in G.neighbors(pid):
            if nb in community_map:
                touched.add(community_map[nb])
        prof['communities_connected'] = len(touched)

        prof['is_bridge'] = (betweenness.get(pid, 0) >= bridge_threshold and betweenness.get(pid, 0) > 0)
        prof['is_top_collaborator'] = (degree_dict.get(pid, 0) >= top_collab_threshold)

    summary = {
        'total_nodes': len(professors),
        'total_edges': G.number_of_edges(),
        'density': round(density, 6),
        'connected_components': num_components,
        'largest_component_size': largest_component_size,
        'largest_component_pct': round(100 * largest_component_size / max(len(professors), 1), 1),
        'isolated_nodes': sum(1 for p in professors if p['degree'] == 0),
        'communities_detected': len(communities),
        'community_sizes': [len(c) for c in communities],
        'community_names': community_names,
    }

    top_degree = sorted(professors, key=lambda p: p['degree'], reverse=True)[:5]
    top_w_degree = sorted(professors, key=lambda p: p['weighted_degree'], reverse=True)[:5]
    top_between = sorted(professors, key=lambda p: p['betweenness'], reverse=True)[:5]

    summary['top_degree'] = [{'name': p['name'], 'degree': p['degree']} for p in top_degree]
    summary['top_weighted_degree'] = [{'name': p['name'], 'weighted_degree': p['weighted_degree']} for p in top_w_degree]
    summary['top_betweenness'] = [{'name': p['name'], 'betweenness': p['betweenness']} for p in top_between]

    insights = []
    if top_degree:
        insights.append(f"Most connected professor: {top_degree[0]['name']} has {top_degree[0]['degree']} direct connections.")
    if top_w_degree:
        insights.append(f"Strongest academic affinity: {top_w_degree[0]['name']} has the highest weighted degree ({top_w_degree[0]['weighted_degree']}).")
    if top_between:
        insights.append(f"Main bridge: {top_between[0]['name']} has the highest betweenness centrality ({top_between[0]['betweenness']:.4f}).")
    if communities:
        largest_comm_idx = max(range(len(communities)), key=lambda i: len(communities[i]))
        insights.append(f"Largest community: \"{community_names[largest_comm_idx]}\" contains {len(communities[largest_comm_idx])} professors.")
    insights.append(f"Network structure: {summary['largest_component_pct']}% of professors belong to the largest connected component.")

    summary['insights'] = insights

    return professors, summary


def compute_suggested_links(professors, G, alpha=0.6):
    """
    Hybrid link prediction for professors with NO existing edge.

    Two complementary signals are combined so a pair can be suggested even when
    only ONE of them is present:

      1. Structural — Resource Allocation Index: Σ 1/degree(z) over each common
         neighbor z. Rewards pairs that share many *low-degree* (exclusive)
         intermediaries and penalizes hub intermediaries more aggressively than
         Adamic-Adar (1/k vs 1/log k), which works well on collaboration graphs.

      2. Topical — word-level Jaccard over research-area tokens. An edge exists
         only when two professors share an *exact* normalized area, so non-edges
         share zero exact areas by construction. But related-yet-different areas
         (e.g. 'aprendizaje automático' vs 'aprendizaje profundo') still share
         word tokens, which reveals topical affinity the structural signal misses.

    Final score = alpha * RA_norm + (1 - alpha) * topic_jaccard, where RA_norm is
    the Resource Allocation score scaled to [0, 1] across all candidates. This
    keeps both signals on a comparable scale and surfaces pairs that share no
    collaborators but clearly work on the same topics.
    """
    prof_map = {p['id']: p for p in professors}
    token_map = {p['id']: area_tokens(p['research_areas']) for p in professors}
    non_edges = list(nx.non_edges(G))

    ra_scores = {(u, v): s for u, v, s in nx.resource_allocation_index(G, non_edges)}
    max_ra = max(ra_scores.values(), default=0.0)

    suggestions = []
    for u, v in non_edges:
        p1, p2 = prof_map.get(u), prof_map.get(v)
        if not p1 or not p2:
            continue

        ra = ra_scores.get((u, v), 0.0)
        ra_norm = ra / max_ra if max_ra > 0 else 0.0

        t1, t2 = token_map[u], token_map[v]
        shared_tokens = t1 & t2
        union = t1 | t2
        topic = len(shared_tokens) / len(union) if union else 0.0

        score = alpha * ra_norm + (1 - alpha) * topic
        if score <= 0:
            continue

        cn = len(list(nx.common_neighbors(G, u, v)))
        cross_dept = p1['department'] != p2['department']

        reason_parts = []
        if cn > 0:
            reason_parts.append(f"{cn} common collaborator{'s' if cn != 1 else ''}")
        if shared_tokens:
            top_topics = sorted(shared_tokens)[:3]
            reason_parts.append("shared topics: " + ", ".join(top_topics))
        if cross_dept:
            reason_parts.append("cross-department")
        reason = ' · '.join(reason_parts) if reason_parts else "structural affinity"

        suggestions.append({
            'source': p1['id'],
            'target': p2['id'],
            'source_name': p1['name'],
            'target_name': p2['name'],
            'score': round(score, 4),
            'ra_score': round(ra, 4),
            'topic_similarity': round(topic, 4),
            'common_neighbors': cn,
            'shared_topics': sorted(shared_tokens),
            'cross_department': cross_dept,
            'reason': reason,
        })

    suggestions.sort(key=lambda x: (-x['score'], -x['cross_department']))
    return suggestions


def save_json(data, filename):
    path = os.path.join(DATA_DIR, filename)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print(f"  Saved {path} ({len(data) if isinstance(data, list) else 'dict'} items)")


def main():
    print("Loading raw data...")
    raw = load_raw_data()
    nodes_raw = raw.get('nodes', [])
    print(f"  Found {len(nodes_raw)} professors")

    print("Building graph...")
    G, professors, edges = build_graph(nodes_raw)
    print(f"  Graph: {G.number_of_nodes()} nodes, {G.number_of_edges()} edges")

    print("Computing metrics...")
    professors, summary = compute_metrics(G, professors)

    print("Computing suggested collaborations...")
    suggestions = compute_suggested_links(professors, G)
    print(f"  Found {len(suggestions)} suggestions")

    if suggestions:
        top_sugg = suggestions[0]
        summary['insights'].append(
            f"Top suggested collaboration: {top_sugg['source_name']} and {top_sugg['target_name']} "
            f"(score={top_sugg['score']}; {top_sugg['reason']})."
        )

    print("Saving output files...")
    save_json(professors, 'nodes.json')
    save_json(edges, 'edges.json')
    save_json(suggestions, 'suggested_links.json')
    save_json(summary, 'summary.json')

    print()
    print("=" * 50)
    print("Network Summary")
    print("=" * 50)
    print(f"Nodes: {summary['total_nodes']}")
    print(f"Edges: {summary['total_edges']}")
    print(f"Density: {summary['density']}")
    print(f"Connected components: {summary['connected_components']}")
    print(f"Largest component: {summary['largest_component_size']} nodes ({summary['largest_component_pct']}%)")
    print(f"Isolated nodes: {summary['isolated_nodes']}")
    print(f"Communities detected: {summary['communities_detected']}")
    print()
    for insight in summary['insights']:
        print(f"  * {insight}")
    print()
    print("Build complete.")


if __name__ == '__main__':
    main()
