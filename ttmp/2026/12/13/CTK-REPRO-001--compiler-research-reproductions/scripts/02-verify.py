"""Run from the repository root. Verify links, metadata, source paths and guide structure."""
from pathlib import Path
import re
import yaml
import subprocess

parent = Path(__file__).resolve().parents[1]
tickets = [parent] + [(parent/p).resolve().parent for p in re.findall(
    r'\]\((\.\./[^)]+/index.md)\)', (parent/'index.md').read_text())]
assert len(set(tickets)) == 6
for d in tickets:
    ticket = d.name.split('--')[0]
    guide, = (d/'design-doc').glob('*.md')
    assert (d/'scripts/01-probe.mjs').is_file()
    assert (d/'sources/probe.txt').stat().st_size
    for f in d.rglob('*.md'):
        txt = f.read_text()
        if txt.startswith('---\n'):
            _, fm, txt = txt.split('---\n', 2)
            meta = yaml.safe_load(fm)
            assert meta['Ticket'] == ticket
            for ref in meta['RelatedFiles'] or []:
                assert Path(ref['Path'].removeprefix('repo://')).is_file(), ref
        for dest in re.findall(r'\]\(([^)]+)\)', txt):
            if not dest.startswith(('https:', '#')):
                assert (f.parent/dest).exists(), (f, dest)
        assert txt.count('```') % 2 == 0, f
        if f == guide:
            assert chr(167) not in txt and 'Later' in txt
            assert '```text' in txt and ('->' in txt or re.search(r'^ +v +',txt,re.M))
            assert 'packages/toolkit/' in txt
            print(ticket, len(txt.split()), 'body words', flush=True)
    subprocess.run(['docmgr','doctor','--ticket',ticket],check=True)
