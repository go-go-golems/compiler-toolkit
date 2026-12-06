#!/usr/bin/env python3
"""12-rv32-image-disasm.py — disassemble an RV32 code image (packages/rv32 `RV32IMG1`) without node.

Written for the phase 4 vault report (CTK-006 diary 06): it reads an image that apps/wasm's compileRv32Image wrote
(for example apps/wasm/p4/build/ours/fib.img on the ctk-007/rv32-board branch), prints the header, the symbols, the
externs and the relocations, writes the code section to OUT.bin and runs objdump on it at the image's link base, with
symbol names inserted as labels. It runs no compiler: objdump on a few KiB takes milliseconds, so it is safe while a
timing session runs on the machine.

Usage (run with python3 -I):
  python3 -I 12-rv32-image-disasm.py IMAGE OBJDUMP [OUTDIR]

The header layout is packages/rv32/src/image.ts's (and wasmrt.c's image_parse): magic "RV32IMG1", then little-endian
words at 8..76: version, header size, ABI hash, flags, link base, code offset and size, symbols offset and count
(8 bytes each: name offset, value), externs offset and count (4 bytes: name offset), relocations offset and count
(16 bytes: at, kind byte, 3 pad, extern index or 0xffffffff, addend), strings offset and size, metadata offset and
size, CRC-32 of everything after the header.
"""
import os
import struct
import subprocess
import sys
import zlib

KINDS = {1: 'call', 2: 'hi20', 3: 'lo12_i', 4: 'lo12_s', 5: 'pcrel', 6: 'abs32'}


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    path, objdump = sys.argv[1], sys.argv[2]
    outdir = sys.argv[3] if len(sys.argv) > 3 else os.path.dirname(os.path.abspath(path))
    b = open(path, 'rb').read()
    if b[:8] != b'RV32IMG1':
        sys.exit(f'{path}: not an RV32IMG1 image')
    w = struct.unpack_from('<18I', b, 8)
    (version, hsize, abi, flags, link, code_off, code_size, syms_off, nsyms, ext_off, next_, rel_off, nrel, str_off,
     str_size, meta_off, meta_size, crc) = w
    ok = zlib.crc32(b[80:]) & 0xffffffff == crc

    def s(off: int) -> str:
        end = b.index(b'\0', str_off + off)
        return b[str_off + off:end].decode('utf-8')

    print(f'{path}: version {version}, header {hsize}, abi 0x{abi:08x}, flags {flags}, link 0x{link:08x}, '
          f'code {code_size} bytes, {nsyms} symbols, {next_} externs, {nrel} relocations, meta {meta_size} bytes, '
          f'crc {"ok" if ok else "BAD"}')
    syms = []
    for i in range(nsyms):
        name, value = struct.unpack_from('<II', b, syms_off + 8 * i)
        syms.append((value, s(name)))
    syms.sort()
    for value, name in syms:
        print(f'  symbol +0x{value:x} {name}')
    exts = [s(struct.unpack_from('<I', b, ext_off + 4 * i)[0]) for i in range(next_)]
    print('  externs:', ', '.join(exts) or '-')
    counts: dict = {}
    for i in range(nrel):
        at, kind = struct.unpack_from('<IB', b, rel_off + 16 * i)
        e, addend = struct.unpack_from('<Ii', b, rel_off + 16 * i + 8)
        key = f'{KINDS.get(kind, kind)}:{"" if e == 0xffffffff else exts[e]}'
        counts[key] = counts.get(key, 0) + 1
    print('  relocations:', counts or '-')

    base = os.path.splitext(os.path.basename(path))[0]
    binp = os.path.join(outdir, f'{base}.code.bin')
    with open(binp, 'wb') as f:
        f.write(b[code_off:code_off + code_size])
    dis = subprocess.run([objdump, '-D', '-b', 'binary', '-m', 'riscv:rv32', '-M', 'no-aliases',
                          f'--adjust-vma=0x{link:x}', binp], capture_output=True, text=True, check=True).stdout
    names = {link + v: n for v, n in syms}  # symbol values are offsets from the link base
    for line in dis.splitlines():
        head = line.strip().split(':', 1)[0]
        try:
            addr = int(head, 16)
        except ValueError:
            continue
        if addr in names and ':' in line and not line.strip().endswith('>:'):
            print(f'\n{names[addr]}:')
        print(line)


if __name__ == '__main__':
    main()
