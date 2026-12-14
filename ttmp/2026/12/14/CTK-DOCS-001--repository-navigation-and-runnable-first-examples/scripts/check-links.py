"""Check repository-local inline links from the public manuals and directory READMEs."""
from functools import cache
from pathlib import Path
import json
import os
import re
import subprocess
from urllib.parse import unquote, urlsplit

paths = subprocess.check_output(
    ['git', 'ls-files', '--cached', '--others', '--exclude-standard', '-z',
     '--', 'README.md', 'CONTRIBUTING.md', 'apps', 'packages', 'tools', ':(exclude)ttmp'],
    text=True).strip('\0').split('\0')
docs = sorted({Path(p) for p in paths if p.endswith('.md') and
               (Path(p).name in ('README.md', 'CONTRIBUTING.md') or
                'docs' in Path(p).parts or p == 'apps/js/ROADMAP.md')})
tracked = set(subprocess.check_output(['git', 'ls-files', '-z'], text=True).split('\0'))
allowed = tracked.union(str(f) for f in docs)
directories = {str(parent) for p in allowed for parent in Path(p).parents}
errors = []
links = fragments = 0

@cache
def lines(path):
    return re.sub(r'^(```|~~~).*?^\1[ \t]*$', lambda m: '\n' * m[0].count('\n'),
                  path.read_text(), flags=re.M | re.S).splitlines()

@cache
def anchors(path):
    seen = set()
    for line in lines(path):
        seen.update(re.findall(r'<a (?:id|name)="([^"]+)"', line))
        if re.match(r'^#{1,6} ', line):
            title = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', line.lstrip('#').strip())
            slug = re.sub(r'[^\w -]', '', title.lower()).replace(' ', '-')
            candidate, i = slug, 0
            while candidate in seen:
                i += 1
                candidate = f'{slug}-{i}'
            seen.add(candidate)
    return seen

for path in docs:
    for n, line in enumerate(lines(path), 1):
        for target in re.findall(r'\]\(([^\s)]+)\)', line):
            url = urlsplit(target)
            if url.scheme or url.netloc:
                continue
            to = Path(os.path.normpath(path.parent / unquote(url.path))) if url.path else path
            links += 1
            if str(to) not in allowed and str(to) not in directories:
                errors.append(f'{path}:{n}: missing {target}')
                continue
            if to.is_dir():
                to = to / 'README.md'
            if url.fragment and to.suffix == '.md' and to.is_file():
                fragments += 1
                if unquote(url.fragment) not in anchors(to):
                    errors.append(f'{path}:{n}: unknown heading {target}')
workspaces = {ws for pattern in json.loads(Path('package.json').read_text())['workspaces']
              for ws in Path('.').glob(pattern) if (ws / 'package.json').is_file()}
for ws in sorted(workspaces):
    if ws / 'README.md' not in docs or f']({ws.name}/README.md' not in (ws.parent / 'README.md').read_text():
        errors.append(f'{ws}: missing README or entry in {ws.parent}/README.md')
print(f'{len(docs)} documents, {links} local links, {fragments} heading links, {len(workspaces)} workspaces')
print(*errors, sep='\n') if errors else print('OK')
raise SystemExit(bool(errors))
