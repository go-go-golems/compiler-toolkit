import json, os, sys, glob, collections
root = os.path.expanduser('~/.claude/projects/-home-manuel-code-wesen-2026-12-04--gb-riscv32')
sessions = ['440b1f73-a309-4fe5-a3ed-02e681e0668f', '7781beb1-8ee8-45e6-bcf1-b78e1ec270ce']
def scan(path):
    first = last = None; cwds = collections.Counter(); ctk = 0; gate = 0; prompt = None
    with open(path, errors='replace') as f:
        for line in f:
            if 'compiler-toolkit' in line: ctk += 1
            if 'npm run gate' in line or 'gate.ts' in line: gate += 1
            try: d = json.loads(line)
            except Exception: continue
            ts = d.get('timestamp')
            if ts:
                first = first or ts; last = ts
            if d.get('cwd'): cwds[d['cwd']] += 1
            if prompt is None and d.get('type') == 'user':
                c = d.get('message', {}).get('content')
                if isinstance(c, str): prompt = c
                elif isinstance(c, list):
                    t = [x.get('text', '') for x in c if isinstance(x, dict) and x.get('type') == 'text']
                    if t: prompt = t[0]
    return dict(first=first, last=last, cwd=cwds.most_common(1)[0][0] if cwds else '', ctk=ctk, gate=gate, prompt=(prompt or '').replace('\n', ' ')[:160])
rows = []
for s in sessions:
    p = f'{root}/{s}.jsonl'
    r = scan(p); r.update(kind='main', id=s, path=p, size=os.path.getsize(p), desc='main session'); rows.append(r)
    for j in sorted(glob.glob(f'{root}/{s}/subagents/*.jsonl')):
        m = {}
        mp = j[:-6] + '.meta.json'
        if os.path.exists(mp): m = json.load(open(mp))
        r = scan(j); r.update(kind=f'subagent of {s[:8]}', id=os.path.basename(j)[6:-6], path=j, size=os.path.getsize(j), desc=m.get('description', '')); rows.append(r)
rows.sort(key=lambda r: r['first'] or '')
out = sys.argv[1]
with open(out, 'w') as f:
    f.write('# Transcripts of the compiler-toolkit work (2026-12-04 to 2026-12-07)\n\n')
    f.write('Generated from `~/.claude/projects/-home-manuel-code-wesen-2026-12-04--gb-riscv32/`. Two main sessions (the second continues the first after it ran out of context); each subagent has its own transcript under `<session>/subagents/agent-<id>.jsonl` with a `.meta.json` (its description). Main-session transcripts contain compacted summaries; subagent transcripts are complete. `ctk` = lines mentioning compiler-toolkit (0 = gb-riscv32 lab work only); `gate` = lines mentioning the gate tool. Times are UTC.\n\n')
    f.write('| first | last | kind | description | MB | ctk | gate | cwd | path |\n|---|---|---|---|--:|--:|--:|---|---|\n')
    for r in rows:
        cwd = r['cwd'].replace(os.path.expanduser('~'), '~')
        f.write(f"| {(r['first'] or '')[:16]} | {(r['last'] or '')[:16]} | {r['kind']} | {r['desc']} | {r['size']/1e6:.1f} | {r['ctk']} | {r['gate']} | {cwd} | `{r['path'].replace(os.path.expanduser('~'), '~')}` |\n")
    rel = [r for r in rows if r['ctk']]
    f.write(f"\n{len(rel)} of {len(rows)} transcripts mention compiler-toolkit.\n")
print(len(rows), sum(1 for r in rows if r['ctk']))
