"""Check the published measurements and prepare the full Obsidian article on stdout."""
import json
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parent.parent
report = next((root / 'design-doc').glob('02-*.md'))
body = report.read_text().split('\n---\n', 1)[1].lstrip()
assert body.startswith('# Compiling Yul')
assert not any(x in body for x in ['<!--','TODO','FIXME'])
assert body.count('```') % 2 == 0
assert [int(n) for n in re.findall(r'^## (\d+)\.', body, re.MULTILINE)] == list(range(1,13))
def result(file, prefix):
    return json.loads(next(s[len(prefix):] for s in (root/'sources'/file).read_text().splitlines() if s.startswith(prefix)))

table = result('upstream-results.txt','groups ')
all_rows = result('upstream-results.txt','all ')
def counts(row):
    return [row.get(k,0) for k in ('bothEmit','bothReject','ctkReject','ctkOnly')]
assert sum(counts(all_rows)) == 1265
assert [sum(ns) for ns in zip(*(counts(r) for r in table.values()))] == counts(all_rows)
for name, row in table.items():
    assert '| '+name+' | '+' | '.join(map(str,counts(row)))+' |' in body,name
classifications = result('upstream-results.txt','execution ')
assert sum(classifications.values()) == all_rows['bothEmit']
assert sum(result('resource-pairs.txt','pairs ').values()) == all_rows['bothEmit'] - classifications['empty-code']
stats = result('final-comparison.txt','totals ')
headline = result('final-comparison.txt','summary ')
assert headline['agreements'] == headline['calls']*(len(stats)-1)
assert headline['failures'] == 0
for k,row in stats.items():
    assert '| '+' | '.join(f'{row[m]:,}' for m in ('bytes','initGas','callGas'))+' |' in body,k
    contracts = [result('final-comparison.txt',f'{c}/irOptimized {k} ') for c in ('counter','sum')]
    assert '| '+' | '.join(f'{x[m]:,}' for x in contracts for m in ('runtime','callGas'))+' |' in body,k
for path in re.findall(r'`((?:apps/evm|packages/toolkit|scripts|sources|log)/[\w./-]+)`',body):
    assert (root / path).exists() or Path(path).exists(),path

frontmatter = """---
title: "Compiling Yul to Ethereum bytecode with word SSA and stack scheduling"
aliases:
  - "CTK-EVM-001"
  - "Compiler Toolkit Yul and EVM"
tags: [article, compiler-toolkit, compilers, ethereum, evm, yul, optimization, testing]
status: active
type: article
created: 2026-12-14
project: compiler-toolkit
repo: /home/manuel/code/wesen/go-go-golems/compiler-toolkit
tickets: [CTK-EVM-001]
---

"""
sys.stdout.write(frontmatter + body)
