// emu.test.ts — the emulator on C programs compiled by ESP-IDF's gcc -O2 (RV32IMFC, libgcc linked; built by
// tools/build-fixtures.ts): every value a program emits equals the same C run on the host. The ilp32f checks are on,
// so every call and return of gcc's code is also checked. Plus the machine's contract: regions, hooks, faults.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Machine, Rv32Fault, assemble, X } from '@go-go-golems/rv32';
import { loadProgram } from './c-fixture.ts';

for (const name of ['int', 'float', 'double']) {
  test(`${name}.c: the emulator gives the host's results`, () => {
    const p = loadProgram(name);
    const r = p.m.call(p.syms.main!, [], { limit: 50e6 });
    assert.equal(r.reason, 'return');
    assert.equal(r.a0, 0);
    assert.ok(p.host.length > 100);
    const first = p.out.findIndex((v, i) => v !== p.host[i]);
    assert.equal(first, -1, `first difference at value ${first}: ours 0x${p.out[first]?.toString(16)}, host 0x${p.host[first]?.toString(16)}`);
    assert.equal(p.out.length, p.host.length);
    const c = p.m.counters;
    assert.ok(c.c16 > 0 && c.returns === c.calls + 1, JSON.stringify(c)); // + the return to the host
  });
}

test('hooks, ecall, ebreak, regions and faults', () => {
  const base = 0x48000000;
  const e = assemble([
    { name: 'main', code: [{ op: 'addi', rd: X.sp, rs1: X.sp, imm: -16 }, { op: 'sw', rs2: X.ra, rs1: X.sp, imm: 12 }, { op: 'li', rd: X.a0, imm: 20 }, { op: 'call', sym: 'twice' }, { op: 'addi', rd: X.a0, rs1: X.a0, imm: 1 }, { op: 'lw', rd: X.ra, rs1: X.sp, imm: 12 }, { op: 'addi', rd: X.sp, rs1: X.sp, imm: 16 }, { op: 'ret' }] },
    { name: 'brk', code: [{ op: 'ebreak' }, { op: 'ret' }] },
    { name: 'bad', code: [{ op: 'li', rd: X.a0, imm: 0x100 }, { op: 'lw', rd: X.a0, rs1: X.a0, imm: 0 }, { op: 'ret' }] },
  ], { base });
  assert.deepEqual(e.unresolved, ['twice']);
  const m = new Machine({ checks: true });
  m.map('code', base, e.bytes, 'rx');
  m.map('stack', 0x4ff00000, 0x1000, 'rw');
  // bind the external: a hook at an address of our choosing, the call patched as a loader would
  const host = 0x4fc00000;
  const rel = e.relocs.find((r) => r.sym === 'twice')!;
  const pc = base + rel.at, off = host - pc, lo = (off << 20) >> 20, hi = ((off - lo) >>> 12) & 0xfffff;
  m.write(pc, new Uint8Array(new Uint32Array([(m.load32(pc) & 0xfff) | (hi << 12), (m.load32(pc + 4) & 0xfffff) | ((lo & 0xfff) << 20)]).buffer));
  m.hook(host, (m) => m.ret(m.x[10]! * 2));
  const r = m.call(base, [], { sp: 0x4ff01000 });
  assert.deepEqual([r.reason, r.a0, m.counters.hooks], ['return', 41, 1]);
  assert.equal(m.call(e.symbols.get('brk')!).reason, 'ebreak');
  assert.throws(() => m.call(e.symbols.get('bad')!), (err: unknown) => err instanceof Rv32Fault && /load of 4 bytes at 0x100 outside memory/.test(err.message));
  assert.throws(() => m.store32(base, 0), /not permitted/);
});
