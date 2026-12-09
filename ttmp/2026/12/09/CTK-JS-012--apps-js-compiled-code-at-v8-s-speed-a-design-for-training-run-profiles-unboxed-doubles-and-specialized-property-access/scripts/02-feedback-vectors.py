# 02-feedback-vectors.py — print the feedback-vector records of a v8.log (node 22.23.5, --log-feedback-vector), slot lines only.
# usage: python3 -I 02-feedback-vectors.py v8.log [name-substring]
import sys, re
path = sys.argv[1]; want = sys.argv[2] if len(sys.argv) > 2 else None
for line in open(path, encoding='utf-8', errors='replace'):
    if not line.startswith('feedback-vector,'):
        continue
    text = line.rstrip('\n').replace('\\n', '\n')
    m = re.search(r'<SharedFunctionInfo ?([^>]*)>', text)
    name = m.group(1) if m else '?'
    if want is not None and want != name:
        continue
    inv = re.search(r'invocation count: (\d+)', text)
    print(f'--- {name or "(anonymous)"}: invocation count {inv.group(1) if inv else "?"}')
    for l in text.split('\n'):
        l = l.strip()
        if l.startswith('- slot') or l.startswith('[weak]') or re.match(r'^\[\d+\]:', l) or 'Handler' in l:
            print('   ', l[:200])
