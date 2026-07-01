"""
Inspect the raw faculty data to understand its structure before building the network.
Outputs a summary of fields, departments, research areas, and data quality issues.
"""
import json
import os
from collections import Counter

DATA_DIR = os.path.join(os.path.dirname(__file__), '..', 'data')

def load_raw_data():
    path = os.path.join(DATA_DIR, 'faculty_network_filtered.json')
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)

def parse_areas(raw_areas_str):
    if not raw_areas_str or not raw_areas_str.strip():
        return []
    parts = [a.strip().rstrip('.').rstrip(',') for a in raw_areas_str.replace(';', '|').replace(',', '|').split('|')]
    return [p.lower().strip() for p in parts if p.strip() and len(p.strip()) > 2]

def main():
    data = load_raw_data()
    nodes = data.get('nodes', [])

    print(f"Total professors: {len(nodes)}")
    print(f"Fields per node: {list(nodes[0].keys()) if nodes else 'N/A'}")
    print()

    ids = [n['id'] for n in nodes]
    print(f"Unique IDs: {len(set(ids))} / {len(ids)}")
    if len(set(ids)) != len(ids):
        print("  WARNING: Duplicate IDs found!")

    names = [n['name'] for n in nodes]
    name_counts = Counter(names)
    dups = {k: v for k, v in name_counts.items() if v > 1}
    if dups:
        print(f"  Duplicate names: {dups}")
    else:
        print("  No duplicate names.")
    print()

    depts = Counter(n.get('department', 'Unknown') for n in nodes)
    print(f"Departments ({len(depts)}):")
    for dept, count in depts.most_common():
        print(f"  {dept}: {count}")
    print()

    no_areas = [n['name'] for n in nodes if not n.get('research_areas', '').strip()]
    print(f"Professors without research areas: {len(no_areas)}")
    for name in no_areas:
        print(f"  - {name}")
    print()

    noise_areas = []
    for n in nodes:
        areas = parse_areas(n.get('research_areas', ''))
        for a in areas:
            if len(a) < 5 or a.startswith('nivel') or a.startswith('carlos monge') or a.startswith('maria rostworowski'):
                noise_areas.append((n['name'], a))

    if noise_areas:
        print(f"Potentially noisy research areas ({len(noise_areas)}):")
        for name, area in noise_areas:
            print(f"  {name}: '{area}'")
    print()

    all_areas = []
    for n in nodes:
        all_areas.extend(parse_areas(n.get('research_areas', '')))

    area_counts = Counter(all_areas)
    print(f"Total unique research areas (after basic parse): {len(area_counts)}")
    print("Top 20 most common areas:")
    for area, count in area_counts.most_common(20):
        print(f"  {area}: {count}")

if __name__ == '__main__':
    main()
