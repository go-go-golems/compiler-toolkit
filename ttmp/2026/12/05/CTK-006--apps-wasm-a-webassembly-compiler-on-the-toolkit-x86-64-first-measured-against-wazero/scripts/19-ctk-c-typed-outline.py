#!/usr/bin/env python3
"""19-ctk-c-typed-outline.py — print part of ctk-c's typed tree (`ctk-c f.c --typed`, JSON) as an indented outline:
one node per line, `kind : C type` and its scalar fields, positions left out. For the C compiler report.

usage: python3 -I 19-ctk-c-typed-outline.py TYPED.json FUNC_INDEX ITEM_INDEX [cond|body|step]

ITEM_INDEX picks a statement of the function's top-level block; the optional last argument picks a field of it
(for a `for` statement: its condition, body or step).
"""
import json
import sys


def show(x, ind=''):
    if isinstance(x, dict) and 'k' in x:
        extra = [f'{k}={x[k]!r}' for k in x if k not in ('k', 'pos', 'type') and not isinstance(x[k], (dict, list))]
        t = x.get('type')
        print(f"{ind}{x['k']}" + (f' : {t}' if isinstance(t, str) else '') + (' ' + ' '.join(extra) if extra else ''))
        for k, v in x.items():
            if k == 'pos':
                continue
            if isinstance(v, dict) and 'k' in v:
                show(v, ind + '  ')
            elif isinstance(v, list):
                for y in v:
                    if isinstance(y, dict):
                        show(y, ind + '  ')
    elif isinstance(x, dict):
        for v in x.values():
            show(v, ind)


def main() -> None:
    d = json.load(open(sys.argv[1]))
    f = d['funcs'][int(sys.argv[2])]
    item = f['body']['items'][int(sys.argv[3])]
    show(item[sys.argv[4]] if len(sys.argv) > 4 else item)


if __name__ == '__main__':
    main()
