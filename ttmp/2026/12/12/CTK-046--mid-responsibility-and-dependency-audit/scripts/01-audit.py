"""Inventory explicitly scoped git trees and source edits since the extraction.
Run from the repository root. Only small text tables are written under sources/.
"""
from pathlib import Path
from subprocess import check_output
import io, re, tarfile

out = Path(__file__).resolve().parents[1] / 'sources'
out.mkdir(exist_ok=True)
start = 'a3b80b4002daad4e12502f265aa921fee1330c57'
tips = {'branch': '4b8603434cbfa02351a63f1f342a8ad1f5750cf4',
        'main': '557aa514fae582417198c9b6750f09f52ef6523c'}
mid = 'packages/mid/src/'
core = mid + 'ir.ts'
backend = 'packages/backend/src/'
toolkit = 'packages/toolkit/src/'
def git(*args):
    return check_output(['git', *args]).decode()
def owner(path):
    m = re.fullmatch(r'((?:apps|packages)/[^/]+)/src/.+\.ts', path)
    if m:
        return m[1]
    if re.fullmatch(r'apps/gb/compiler/.*\.ts', path):
        return 'apps/gb'
def area(path):
    name = path.removeprefix(mid)
    if name == 'ir.ts': return 'definition'
    if name in ('module.ts', 'opcodes.ts'): return 'format'
    if name in ('numeric.ts', 'simd.ts', 'facts.ts', 'runtime.ts'): return 'semantics'
    if name.startswith('spec/'): return 'specializer'
    if name == 'opt/gcroots.ts': return 'roots'
    if name.startswith('opt/'): return 'optimizer'
    if name.startswith('instrument/'): return 'instrumentation'
    return name.removesuffix('.ts')
def table(name, labels, rows):
    with (out/name).open('w') as f:
        print(*labels.split(), sep='\t', file=f)
        for row in rows:
            print(*row, sep='\t', file=f)

# Source text only. Count literal package references in import/export declarations,
# including type-only clauses. List bound Mid names for review (no transitive inference).
imp = re.compile(r"""^(?:import|export)\s+(type\s+)?(\{[^}]*\}|\*\s+as\s+\w+|\*|\w+)\s+from\s+['"](@go-go-golems/[^'"]+)['"]""", re.M)
def snapshot(tip, sha):
    names = [p for p in git('ls-tree','-r','--name-only',sha,'apps','packages').splitlines() if owner(p)]
    data = check_output(['git','archive',sha,'--',*names])
    modules, uses = {}, []
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        for f in archive:
            if not f.isfile(): continue
            s = archive.extractfile(f).read().decode()
            modules[f.name] = len(s.splitlines())
            for m in imp.finditer(s):
                typeonly, clause, spec = m.groups()
                items = [x.strip() for x in clause.strip('{}').split(',') if x.strip()]
                for x in items:
                    mode = 'type' if typeonly or x.startswith('type ') else 'value'
                    uses.append((f.name, s.count('\n',0,m.start())+1, spec.split('/',1)[1], mode,
                                 x.removeprefix('type ').split(' as ')[0]))
            for line in s.splitlines():
                if re.search(r"""from\s+['"]@go-go-golems/""", line) and not any(
                        line.strip() in m.group(0) or m.group(0).splitlines()[-1] in line for m in imp.finditer(s)):
                    print('inspect unparsed line', f.name, line[:120])
    assert set(names) == set(modules)
    table(tip+'-mid-files.tsv', 'path area physical_lines', (
        (p,area(p),n) for p,n in sorted(modules.items()) if p.startswith(mid)))
    table(tip+'-imports.tsv', 'path line package syntax name', sorted(uses))
    rows = []
    for o in sorted({owner(p) for p in modules}):
        group = [p for p in modules if owner(p)==o]
        def files(dep,kind=None):
            return {p for p,_,spec,mode,_ in uses if owner(p)==o and spec.split('/')[0]==dep
                    and (not kind or mode==kind)}
        mids = files('ctk-mid')
        rows.append((o,len(group),len(files('compiler-toolkit')),len(mids),
                     len(mids-files('ctk-mid','value')),len(files('ctk-backend')),len(files('ctk-wasm'))))
    table(tip+'-surface.tsv','workspace files toolkit mid mid_type_only backend wasm',rows)
    return [r[0] for r in rows]
def history(tip,sha,owners):
    log = git('log','--no-merges','--format=@@%H %s','--name-only',start+'..'+sha,'--','apps/','packages/')
    commits = []
    for rec in log.split('@@')[1:]:
        h,*paths=rec.splitlines()
        cid,subject = h.split(' ',1)
        paths = {x for x in paths if owner(x)}
        if paths: commits.append((cid,subject,paths))
    groups = {o:(lambda p,o=o:owner(p)==o) for o in owners}
    groups['apps/src-only'] = lambda p:p.startswith('apps/') and '/src/' in p
    groups['apps/including-gb'] = lambda p:p.startswith('apps/')
    def touches(paths,prefix): return any(p.startswith(prefix) for p in paths)
    rows=[]
    for o,match in groups.items():
        selections=[paths for _,_,paths in commits if any(map(match,paths))]
        rows.append((o,len(selections),sum(touches(s,mid) for s in selections),
                     sum(core in s for s in selections),sum(touches(s,backend) for s in selections),
                     sum(touches(s,toolkit) for s in selections)))
    table(tip+'-history.tsv','workspace commits with_mid with_ir_ts with_backend with_toolkit',rows)
    rows = []
    for cid,subject,paths in commits:
        files = sorted(p for p in paths if p.startswith(mid))
        if not files: continue
        rows.append((cid,','.join(sorted({owner(p) for p in paths if not p.startswith(mid)})) or '-',
                     ','.join(sorted({area(p) for p in files})),','.join(p[len(mid):] for p in files),subject))
    table(tip+'-mid-edits.tsv','commit other_workspaces areas files subject',rows)
    print(tip,sha,len(commits),'source edits,',len(rows),'Mid,',sum(r[1]=='-' for r in rows),'Mid alone in scope')
for tip,sha in tips.items():
    history(tip,sha,snapshot(tip,sha))
