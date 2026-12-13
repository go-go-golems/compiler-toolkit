// Lower exactly the syntax emitted by 01-transfer.lisp. This is a ticket
// experiment with a closed set of tags, two numeric slots and one special.
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';

const tags = new Map([[':DONE', 1], [':OUTER', 2]]);
const packet = ['i32', 'i32', 'i32', 'i32', 'i32', 'i32'];

export function lower(tree, fault = 'none') {
  const program = mid.program();
  const index = program.declare('probe', ['i32', 'i32'], packet);
  program.exportFunction('probe', index);
  program.define(index, (b, mode, base) => {
    const ctl = new MidControl(b);
    const k = n => b['i32.const'](n);
    const zero = k(0);
    const choose = (test, yes, no) => b.select(yes, no, test);
    const scalar = (x, scale) => {
      if (Number.isInteger(x)) return k(x);
      if (x === 'MODE') return mode;
      if (x === 'BASE') return base;
      if (x === '*SCALE*') return scale;
      if (Array.isArray(x) && (x[0] === '+' || x[0] === '=')) {
        const op = x[0] === '+' ? 'i32.add' : 'i32.eq';
        return b[op](scalar(x[1], scale), scalar(x[2], scale));
      }
      throw Error('unsupported scalar ' + JSON.stringify(x));
    };
    // Each continuation receives [destination, count, v0, v1, observed, scale].
    function emit([op, x, y, z], out, scale, observed) {
      if (op === 'VALUES' || op === 'THROW') {
        const values = op === 'VALUES' ? [x, y].filter(v => v !== undefined) : y.slice(1);
        const tag = op === 'VALUES' ? 0 : tags.get(x);
        if (tag === undefined || values.length > 2 || (op === 'THROW' && y[0] !== 'VALUES'))
          throw Error('unsupported exit');
        const slots = values.map(v => scalar(v, scale));
        ctl.goto(out, k(tag), k(slots.length), slots[0] ?? zero, slots[1] ?? zero, observed, scale);
      } else if (op === 'IF') {
        const t = ctl.label('then'), f = ctl.label('else');
        ctl.branch(scalar(x, scale), t, f);
        ctl.bind(t);
        emit(y, out, scale, observed);
        ctl.bind(f);
        emit(z, out, scale, observed);
      } else if (op === 'LET') {
        if (x.length !== 1 || x[0][0] !== '*SCALE*') throw Error('unsupported binding');
        const pop = ctl.label('unbind', packet);
        emit(y, pop, scalar(x[0][1], scale), observed);
        const [tag, count, a, second, seen, active] = ctl.bind(pop);
        ctl.goto(out, tag, count, a, second, seen, fault === 'skip-unbind' ? active : scale);
      } else if (op === 'CATCH') {
        const handler = ctl.label('catch', packet);
        emit(y, handler, scale, observed);
        const [tag, count, a, second, seen, active] = ctl.bind(handler);
        const matched = fault === 'catch-any' ? k(1) : b['i32.eq'](tag, k(tags.get(x)));
        ctl.goto(out, choose(matched, zero, tag), count, a, second, seen, active);
      } else if (op === 'MULTIPLE-VALUE-PROG1') {
        // The sole allowed trailing effect negates the observation. The
        // normal path executes it. A still-pending transfer skips it.
        if (JSON.stringify(y) !== '["SETQ","*OBSERVED*",["-",0,"*OBSERVED*"]]')
          throw Error('unsupported observer');
        const join = ctl.label('observer', packet);
        emit(x, join, scale, observed);
        const [tag, n, a, second, seen, active] = ctl.bind(join);
        ctl.goto(out, tag, n, a, second, choose(tag, seen, b['i32.sub'](zero, seen)), active);
      } else if (op === 'UNWIND-PROTECT') {
        if (y[0] !== 'SETQ' || y[1] !== '*OBSERVED*') throw Error('unsupported cleanup');
        const cleanup = ctl.label('cleanup', packet);
        const resume = ctl.label('resume', packet);
        emit(x, cleanup, scale, observed);
        const saved = ctl.bind(cleanup);
        const current = saved[5];
        emit(z, resume, current, scalar(y[2], current));
        const after = ctl.bind(resume);
        // A normal cleanup preserves the saved completion. A new throw wins.
        // Both paths preserve the effects of cleanup.
        const result = saved.slice(0, 4).map((v, i) => choose(after[0], after[i], v));
        if (fault === 'drop-second') result[3] = zero;
        if (fault === 'ignore-new-exit') result.splice(0, 4, ...saved.slice(0, 4));
        ctl.goto(out, ...result, after[4], after[5]);
      } else throw Error('unsupported form ' + op);
    }

    const done = ctl.label('done', packet);
    emit(tree, done, base, k(-1));
    ctl.ret(...ctl.bind(done));
  });
  const product = program.finish();
  product.ir.apply(tk.std.verifySSA);
  product.ir.apply(verifyMid);
  return product;
}
