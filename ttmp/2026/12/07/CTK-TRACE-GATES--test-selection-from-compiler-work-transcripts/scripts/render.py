"""Render an offline HTML dashboard with its starting dataset embedded."""
import json
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
data = json.dumps(json.loads(Path(sys.argv[1]).read_text()), separators=(',', ':')).replace('<', r'\u003c')
bundle = (here/'dist/dashboard.js').read_text().replace('</script', r'<\/script')
Path(sys.argv[2]).write_text('''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test activity</title>
<style>*{box-sizing:border-box}body{margin:auto;max-width:1050px;padding:3vw;color:#162e32;background:#fbfaf4;font:16px/1.5 Inter,system-ui,sans-serif}h1{font:600 3rem Georgia;margin:0}h2{margin:2rem 0 0}header{border-bottom:3px solid #116359}.controls{display:flex;flex-wrap:wrap;gap:1rem;margin:2rem 0}label,small{display:block}input,select,button{display:block;padding:.45rem;font:inherit;max-width:100%}button{display:inline}.bar{display:grid;grid-template-columns:minmax(9em,1fr) 3fr 4em;align-items:center;gap:.5em}.bar meter{width:100%;height:1.25rem}.bar b,td:last-child{text-align:right}table{width:100%;border-collapse:collapse}td,th{padding:.55rem;text-align:left;border-bottom:1px solid #ccc;font-size:.92rem}nav{margin:1rem 0}code{overflow-wrap:anywhere}summary{cursor:pointer}</style>
<div id="root"></div><script type="application/json" id="dataset">''' + data + '</script><script>' + bundle + '</script></html>')
