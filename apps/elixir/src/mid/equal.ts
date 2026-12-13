import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { define } from './emit.ts';
import { CLOSURE, NEG, POS, WORD } from './layout.ts';

// All integer representations are canonical. Compare limbs and closure ids
// as raw words. In particular an odd limb is not a tagged reference.
export function equality(p: ProgramBuilder) {
  define(p, '$equal', 2, (c, left, right) => {
    const b = c.b;
    const compare = c.label('compare', ['i32', 'i32']);
    c.goto(compare, left, right);
    const [x, y] = c.bind(compare);
    c.returnIf(b['i32.eq'](x, y), c.i(1));
    c.returnIf(b['i32.ne'](c.tag(x), c.i(1)), c.i(0));
    c.returnIf(b['i32.ne'](c.tag(y), c.i(1)), c.i(0));
    const px = c.ptr(x), py = c.ptr(y), h = c.load(px);
    c.returnIf(b['i32.ne'](h, c.load(py)), c.i(0));
    const kind = c.kind(h), n = c.length(h);
    const limbs = b['i32.or'](b['i32.eq'](kind, c.i(POS)), b['i32.eq'](kind, c.i(NEG)));
    const fields = c.label('fields', ['i32']), raw = c.label('raw'), term = c.label('term');
    c.goto(fields, c.i(1));
    const [i] = c.bind(fields);
    c.returnIf(b['i32.gt_u'](i, n), c.i(1));
    const offset = b['i32.mul'](i, c.i(WORD));
    const a = c.load(b['i32.add'](px, offset)), d = c.load(b['i32.add'](py, offset));
    const id = b['i32.and'](b['i32.eq'](kind, c.i(CLOSURE)), b['i32.eq'](i, c.i(1)));
    c.branch(b['i32.or'](id, limbs), raw, term);
    c.bind(raw);
    c.returnIf(b['i32.ne'](a, d), c.i(0));
    c.goto(fields, c.add(i, 1));
    c.bind(term);
    // Iterate on the last field. A list's tail needs no recursive stack frame.
    c.branchOut(b['i32.eq'](i, n), compare, a, d);
    c.returnIf(b['i32.eqz'](c.call('$equal', a, d)), c.i(0));
    c.goto(fields, c.add(i, 1));
  });
}
