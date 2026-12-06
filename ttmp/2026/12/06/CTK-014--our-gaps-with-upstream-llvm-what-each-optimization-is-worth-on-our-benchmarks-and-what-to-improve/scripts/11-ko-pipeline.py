#!/usr/bin/env python3
# 11-ko-pipeline.py — LLVM 18's default<O2> pipeline with passes knocked out (CTK-014). The pipeline text is what
# `opt-18 -passes='default<O2>' -print-pipeline-passes` prints (12-o2-pipeline.txt beside this script); a knockout
# removes every occurrence of each named pass, and then every adaptor (function(…), loop(…), cgscc(…), …) left empty.
#   11-ko-pipeline.py list                     the knockouts: NAME and the passes each removes
#   11-ko-pipeline.py show NAME                the edited pipeline text
#   11-ko-pipeline.py write DIR                DIR/NAME.txt for every knockout (and base.txt, the unedited pipeline)
#   11-ko-pipeline.py count                    every pass name in the pipeline and how often it occurs
import os, re, sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
TEXT = open(os.path.join(HERE, '12-o2-pipeline.txt')).read().strip()

# A knockout's name and the passes it removes. Single passes first, then families (passes that overlap in what they
# do, so that removing one alone shows little).
KNOCKOUTS = {
    'inline': ['inline'],
    'sroa': ['sroa'],
    'early-cse': ['early-cse'],
    'gvn': ['gvn'],
    'cse-all': ['early-cse', 'gvn'],
    'instcombine': ['instcombine'],
    'aggressive-instcombine': ['aggressive-instcombine'],
    'instsimplify': ['instsimplify', 'loop-instsimplify'],
    'simplifycfg': ['simplifycfg', 'loop-simplifycfg'],
    'licm': ['licm'],
    'loop-rotate': ['loop-rotate'],
    'jump-threading': ['jump-threading'],
    'correlated-propagation': ['correlated-propagation'],
    'jt-cvp': ['jump-threading', 'correlated-propagation'],
    'reassociate': ['reassociate'],
    'constraint-elimination': ['constraint-elimination'],
    'loop-unroll': ['loop-unroll'],
    'loop-unroll-full': ['loop-unroll-full'],
    'unroll-all': ['loop-unroll', 'loop-unroll-full'],
    'indvars': ['indvars'],
    'loop-idiom': ['loop-idiom'],
    'loop-deletion': ['loop-deletion'],
    'simple-loop-unswitch': ['simple-loop-unswitch'],
    'mldst-motion': ['mldst-motion'],
    'sccp': ['sccp', 'ipsccp'],
    'dce': ['adce', 'bdce'],
    'memcpyopt': ['memcpyopt'],
    'dse': ['dse'],
    'tailcallelim': ['tailcallelim'],
    'vectorize': ['loop-vectorize', 'slp-vectorizer', 'vector-combine'],
    'loop-vectorize': ['loop-vectorize'],
    'slp-vectorizer': ['slp-vectorizer'],
    'loop-load-elim': ['loop-load-elim', 'loop-distribute'],
    'div-rem-pairs': ['div-rem-pairs'],
    'libcalls-shrinkwrap': ['libcalls-shrinkwrap'],
    'loop-sink': ['loop-sink'],
    'globalopt': ['globalopt'],
    'ipo-attrs': ['function-attrs', 'rpo-function-attrs', 'inferattrs', 'deadargelim', 'called-value-propagation'],
    'float2int': ['float2int'],
    'lower-expect': ['lower-expect'],
    'speculative-execution': ['speculative-execution'],
    # what is left of loop optimization without these: a family for "LLVM's loop passes"
    'loop-all': ['licm', 'loop-rotate', 'indvars', 'loop-idiom', 'loop-deletion', 'loop-unroll', 'loop-unroll-full',
                 'simple-loop-unswitch', 'loop-instsimplify', 'loop-simplifycfg', 'loop-sink', 'loop-load-elim',
                 'loop-distribute', 'loop-vectorize'],
}

def parse(s):
    pos = 0
    def element():
        nonlocal pos
        m = re.compile(r'[A-Za-z0-9_.-]+').match(s, pos)
        if not m: raise ValueError(f'expected a pass name at {pos}: {s[pos:pos+40]!r}')
        name = m.group(0); pos = m.end(); params = None; kids = None
        if pos < len(s) and s[pos] == '<':
            depth, start = 0, pos
            while True:
                if s[pos] == '<': depth += 1
                elif s[pos] == '>':
                    depth -= 1
                    if depth == 0: break
                pos += 1
            params = s[start:pos + 1]; pos += 1
        if pos < len(s) and s[pos] == '(':
            pos += 1; kids = lst()
            if s[pos] != ')': raise ValueError(f'expected ) at {pos}')
            pos += 1
        return [name, params, kids]
    def lst():
        nonlocal pos
        out = [element()]
        while pos < len(s) and s[pos] == ',':
            pos += 1; out.append(element())
        return out
    r = lst()
    if pos != len(s): raise ValueError(f'trailing text at {pos}')
    return r

def unparse(l):
    return ','.join(n + (p or '') + ('(' + unparse(k) + ')' if k is not None else '') for n, p, k in l)

def remove(l, names):
    out = []
    for n, p, k in l:
        if n in names: continue
        if k is not None:
            k = remove(k, names)
            if not k: continue
        out.append([n, p, k])
    return out

def names(l):
    c = Counter()
    for n, p, k in l:
        if k is None or n in ('loop-mssa',): pass
        if k is None: c[n] += 1
        else: c.update(names(k))
    return c

def knock(name):
    if name == 'base': return TEXT
    return unparse(remove(parse(TEXT), set(KNOCKOUTS[name])))

if __name__ == '__main__':
    tree = parse(TEXT)
    assert unparse(tree) == TEXT, 'the parser does not round-trip the pipeline'
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'list'
    if cmd == 'list':
        for k, v in KNOCKOUTS.items(): print(k, ' '.join(v))
    elif cmd == 'show':
        print(knock(sys.argv[2]))
    elif cmd == 'count':
        for n, c in sorted(names(tree).items(), key=lambda x: -x[1]): print(c, n)
    elif cmd == 'write':
        d = sys.argv[2]; os.makedirs(d, exist_ok=True)
        for k in ['base'] + list(KNOCKOUTS):
            t = knock(k)
            missing = [p for p in KNOCKOUTS.get(k, []) if p not in names(tree)]
            if missing: raise SystemExit(f'{k}: not in the pipeline: {missing}')
            assert k == 'base' or t != TEXT
            open(os.path.join(d, k + '.txt'), 'w').write(t + '\n')
        print(f'{len(KNOCKOUTS) + 1} pipelines in {d}')
    else:
        raise SystemExit(__doc__)
