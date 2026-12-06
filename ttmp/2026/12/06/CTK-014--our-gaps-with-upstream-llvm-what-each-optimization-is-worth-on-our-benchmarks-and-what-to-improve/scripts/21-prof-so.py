#!/usr/bin/env python3
# 21-prof-so.py — a profiling copy of a module compiled by apps/wasm's x86-64 backend (CTK-014). The backend's
# assembler text names functions __ctkw_f<wasm function index>, as plain labels without type or size, so valgrind
# attributes no instruction to them. This rewrites MODULE.s (written next to MODULE.so by compileToSo) into
# MODULE.prof.s: each __ctkw_fN becomes w.<the function's name from the module's name section> (sanitized, made
# unique), declared @function with its size, and links it like compileToSo does (cc -shared … -lctkwasm). The code is
# the same instructions; only symbols are added. The .wasm is parsed as data (its name section), never run.
#   python3 -I 21-prof-so.py MODULE.wasm MODULE.s OUT.so LIBDIR
import re, subprocess, sys

def leb(b, i):
    r = s = 0
    while True:
        x = b[i]; i += 1; r |= (x & 0x7f) << s; s += 7
        if x < 0x80: return r, i

def func_names(wasm):
    b = open(wasm, 'rb').read(); i = 8; names = {}
    while i < len(b):
        sid = b[i]; i += 1; size, i = leb(b, i); end = i + size
        if sid == 0:
            n, j = leb(b, i); nm = b[j:j + n].decode('utf8', 'replace'); j += n
            if nm == 'name':
                while j < end:
                    sub = b[j]; j += 1; ss, j = leb(b, j); send = j + ss
                    if sub == 1:
                        cnt, k = leb(b, j)
                        for _ in range(cnt):
                            idx, k = leb(b, k); ln, k = leb(b, k); names[idx] = b[k:k + ln].decode('utf8', 'replace'); k += ln
                    j = send
        i = end
    return names

def main(wasm, asm, out, libdir):
    names = func_names(wasm)
    used, sym = set(), {}
    def symbol(i):
        if i not in sym:
            base = 'w.' + re.sub(r'[^A-Za-z0-9_.$]', '_', names.get(int(i), f'f{i}'))
            s, k = base, 1
            while s in used: k += 1; s = f'{base}.{k}'
            used.add(s); sym[i] = s
        return sym[i]
    text = open(asm).read()
    text = re.sub(r'\b__ctkw_f(\d+)\b', lambda m: symbol(m.group(1)), text)
    lines, out_lines, cur = text.split('\n'), [], None
    for line in lines:
        m = re.match(r'^(w\.[A-Za-z0-9_.$]+):$', line)
        if m or line.startswith('__ctkw_text_end:'):
            if cur: out_lines.append(f'  .size {cur}, .-{cur}')
            cur = None
            if m:
                cur = m.group(1); out_lines.append(f'  .type {cur}, @function')
        out_lines.append(line)
    s = out[:-3] + '.s' if out.endswith('.so') else out + '.s'
    open(s, 'w').write('\n'.join(out_lines))
    subprocess.run(['cc', '-shared', '-o', out, s, f'-L{libdir}', '-lctkwasm', f'-Wl,-rpath,{libdir}', '-Wl,-z,noexecstack'], check=True)
    print(f'{out}: {len(sym)} functions named')

if __name__ == '__main__':
    main(*sys.argv[1:5])
