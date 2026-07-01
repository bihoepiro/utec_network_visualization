"""
Validate the generated network data for correctness.
Checks for duplicates, self-loops, orphan references, positive weights, etc.
"""
import json
import os

DATA_DIR = os.path.join(os.path.dirname(__file__), '..', 'data')


def load_json(filename):
    path = os.path.join(DATA_DIR, filename)
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)


def main():
    nodes = load_json('nodes.json')
    edges = load_json('edges.json')
    summary = load_json('summary.json')

    errors = []
    warnings = []

    # 1. No duplicate nodes
    node_ids = [str(n['id']) for n in nodes]
    if len(node_ids) != len(set(node_ids)):
        errors.append("FAIL: Duplicate node IDs found!")
    else:
        print("[PASS] No duplicate node IDs.")

    # 2. No duplicate edges
    edge_pairs = [tuple(sorted([str(e['source']), str(e['target'])])) for e in edges]
    if len(edge_pairs) != len(set(edge_pairs)):
        errors.append("FAIL: Duplicate edges found!")
    else:
        print("[PASS] No duplicate edges.")

    # 3. No self-loops
    self_loops = [e for e in edges if str(e['source']) == str(e['target'])]
    if self_loops:
        errors.append(f"FAIL: {len(self_loops)} self-loops found!")
    else:
        print("[PASS] No self-loops.")

    # 4. All edge endpoints exist in nodes
    node_id_set = set(node_ids)
    orphans = []
    for e in edges:
        if str(e['source']) not in node_id_set:
            orphans.append(e['source'])
        if str(e['target']) not in node_id_set:
            orphans.append(e['target'])
    if orphans:
        errors.append(f"FAIL: {len(orphans)} orphan edge endpoints: {orphans[:5]}")
    else:
        print("[PASS] All edge source/target IDs exist in nodes.")

    # 5. All weights positive
    bad_weights = [e for e in edges if e.get('weight', 0) <= 0]
    if bad_weights:
        errors.append(f"FAIL: {len(bad_weights)} edges with non-positive weight!")
    else:
        print("[PASS] All edge weights are positive.")

    # 6. Isolated nodes identified
    connected_ids = set()
    for e in edges:
        connected_ids.add(str(e['source']))
        connected_ids.add(str(e['target']))
    isolated = [n for n in nodes if str(n['id']) not in connected_ids]
    print(f"[INFO] Isolated nodes: {len(isolated)}")
    for n in isolated:
        dept = n.get('department', 'Unknown')
        areas = n.get('research_areas', [])
        label = f"  - {n['name']} ({dept})"
        if not areas:
            label += " [no research areas]"
        print(label)

    # 7. Metrics stored
    required_metrics = ['degree', 'weighted_degree', 'betweenness', 'community']
    missing_metrics = []
    for n in nodes:
        for m in required_metrics:
            if m not in n:
                missing_metrics.append((n['name'], m))
    if missing_metrics:
        errors.append(f"FAIL: Missing metrics in {len(missing_metrics)} node-field pairs.")
    else:
        print("[PASS] All required metrics present in nodes.")

    # 8. Top degree != top betweenness check
    top_degree = sorted(nodes, key=lambda n: n.get('degree', 0), reverse=True)[:5]
    top_between = sorted(nodes, key=lambda n: n.get('betweenness', 0), reverse=True)[:5]
    td_names = {n['name'] for n in top_degree}
    tb_names = {n['name'] for n in top_between}
    if td_names == tb_names:
        warnings.append("NOTE: Top 5 degree and top 5 betweenness are identical professors. This is valid but worth noting.")
    else:
        diff = tb_names - td_names
        if diff:
            print(f"[INFO] Professors in top betweenness but not top degree: {diff}")

    print()
    print("=" * 40)
    print("Network validation summary")
    print("-" * 40)
    print(f"Nodes: {summary['total_nodes']}")
    print(f"Edges: {summary['total_edges']}")
    print(f"Density: {summary['density']}")
    print(f"Connected components: {summary['connected_components']}")
    print(f"Largest component: {summary['largest_component_size']} nodes")
    print(f"Isolated nodes: {summary['isolated_nodes']}")
    print()
    print("Top 5 by degree:")
    for item in summary.get('top_degree', []):
        print(f"  {item['name']}: {item['degree']}")
    print("Top 5 by weighted degree:")
    for item in summary.get('top_weighted_degree', []):
        print(f"  {item['name']}: {item['weighted_degree']}")
    print("Top 5 by betweenness:")
    for item in summary.get('top_betweenness', []):
        print(f"  {item['name']}: {item['betweenness']}")
    print()

    if errors:
        print(f"ERRORS: {len(errors)}")
        for e in errors:
            print(f"  {e}")
    else:
        print("All validations passed.")

    if warnings:
        for w in warnings:
            print(f"  {w}")


if __name__ == '__main__':
    main()
