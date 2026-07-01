"""
Flask application for UTEC Faculty Collaboration Network visualization.
Serves the D3.js frontend and provides API endpoints for network data.
"""
from flask import Flask, render_template, jsonify
import json
import os

app = Flask(__name__)

DATA_DIR = os.path.join(os.path.dirname(__file__), 'data')


def load_json(filename):
    path = os.path.join(DATA_DIR, filename)
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)


@app.route('/')
def index():
    return render_template('index.html')


@app.route('/api/nodes')
def api_nodes():
    return jsonify(load_json('nodes.json'))


@app.route('/api/edges')
def api_edges():
    return jsonify(load_json('edges.json'))


@app.route('/api/suggested-links')
def api_suggested_links():
    return jsonify(load_json('suggested_links.json'))


@app.route('/api/summary')
def api_summary():
    return jsonify(load_json('summary.json'))


if __name__ == '__main__':
    app.run(debug=True, port=5000)
