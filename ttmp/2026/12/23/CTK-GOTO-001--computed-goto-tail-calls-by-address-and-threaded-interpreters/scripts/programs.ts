// programs.ts: three loops in the test IR of packages/meaning. The first uses cheap ops and the second dear ones; the
// third branches on its data (the total length of the 3x+1 sequences that start below n).
import { Dsp } from '../../../../../../packages/meaning/test/dsp.ts';
export function benchmarks(): { name: string; mod: any; big: number[]; small: number[] }[] {
  const loop = (name: string, body: (b: any, i: any, s: any, g: any) => any) => {
    const mod = Dsp.module() as any;
    mod.fn('f', ['n', 'g'], (b: any, n: any, g: any) => {
      const [head, inner, exit] = ['head', 'body', 'exit'].map(x => b.block(x)), [i, s] = b.params(head, 2);
      b.jump(head.to(b.const(0), b.const(0)));
      b.at(head).br(b.lt(i, n), inner.to(), exit.to());
      b.at(inner);
      const next = body(b, i, s, g);
      b.jump(head.to(b.add(i, b.const(1)), next));
      b.at(exit).ret(s);
    });
    return mod;
  };
  const cheap = loop('cheap', (b, i, s, g) => b.and(b.add(b.mul(s, g), b.sub(b.shl(i, b.const(3)), b.shr(s, b.const(5)))), b.const(0xffffff)));
  const dear = loop('dear', (b, i, s, g) => b.sat16(b.clamp(b.q31(b.shl(s, b.const(15)), g), { lo: -20000, hi: 20000 }), b.sub(b.and(b.mul(i, b.const(7919)), b.const(2047)), b.const(1000))));
  const mod = Dsp.module() as any;
  mod.fn('f', ['n', 'g'], (b: any, n: any, g: any) => {
    const [head, start, test, body, odd, even, on, next, exit] = ['head', 'start', 'test', 'body', 'odd', 'even', 'on', 'next', 'exit'].map(x => b.block(x));
    const [i, s] = b.params(head, 2), [x, c] = b.params(test, 2), [y] = b.params(on, 1);
    b.jump(head.to(b.const(1), b.const(0)));
    b.at(head).br(b.lt(i, n), start.to(), exit.to());
    b.at(start).jump(test.to(i, s));
    b.at(test).br(b.lt(b.const(1), x), body.to(), next.to());
    b.at(body).br(b.and(x, b.const(1)), odd.to(), even.to());
    b.at(odd).jump(on.to(b.add(b.mul(x, b.const(3)), b.const(1))));
    b.at(even).jump(on.to(b.shr(x, b.const(1))));
    b.at(on).jump(test.to(y, b.add(c, b.const(1))));
    b.at(next).jump(head.to(b.add(i, b.const(1)), c));
    b.at(exit).ret(s);
  });
  return [
    { name: 'cheap ops', mod: cheap, big: [20_000_000, 77], small: [20000, 77] },
    { name: 'dear ops', mod: dear, big: [10_000_000, 1 << 30], small: [20000, 1 << 30] },
    { name: 'branches', mod, big: [300_000, 0], small: [2000, 0] },
  ];
}
