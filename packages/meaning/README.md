# One meaning per operation

[Library map](../README.md) · [User guide](docs/guide.md) · [Implementation guide](docs/implementation.md) · [Mid](../mid/README.md)

`@go-go-golems/ctk-meaning` lets an op of a task-specific IR say once what it computes. The definition is a function that uses Mid's number instructions. The package runs it as an interpreter, lowers it to Mid, bounds its results, and uses it to check rewrite rules, lowerings and passes for every input.

```js
import { tk } from '@go-go-golems/compiler-toolkit';
import { checkRules, means, toMid } from '@go-go-golems/ctk-meaning';

const Dsp = tk.ir('dsp').use(tk.frag.edges)
  .op('const', means({ attrs: { value: 'i32' } }, (m, _, { value }) => value))
  .op('add', means({ args: 2 }, ({ i32 }, [x, y]) => i32.add(x, y)))
  .op('clamp', means({ args: 1, attrs: { lo: 'i32', hi: 'i32' }, valid: ({ lo, hi }) => lo <= hi },
    ({ i32 }, [x], { lo, hi }) => i32.max_s(lo, i32.min_s(x, hi))));

const mod = Dsp.module();
mod.fn('mix', ['x', 'y'], (b, x, y) => b.ret(b.clamp(b.add(x, y), { lo: -32768, hi: 32767 })));
console.log(mod.run('mix', [30000, 5000])); // the interpreter
console.log(toMid(mod).ir.run('mix', [30000, 5000])); // the same as Mid code

const rules = tk.rules('narrow', Dsp)
  .rule('clamp-clamp').match('v@clamp(clamp(x))')
  .to(({ v, x }, b) => b.clamp(x, { lo: Math.max(v.lo, v.arg(0).lo), hi: Math.min(v.hi, v.arg(0).hi) }));
console.log(String(checkRules(rules)));
```

```text
32767
[ 32767 ]
narrow: 1 WRONG
  clamp-clamp: WRONG in 38 of 272 cases
    before  clamp(clamp(x, lo=1, hi=16), lo=0, hi=0)
    after   clamp(x, lo=1, hi=0)
    for x = 0: 0 before, 1 after
```

The rule looks right and is wrong when the inner range lies above the outer one. The [user guide](docs/guide.md#6-checking-rules-lowerings-and-passes) has the rule that is right.

| Read | For |
| --- | --- |
| [User guide](docs/guide.md) | writing meanings, adding them to an IR you have, lowering, checks, ranges, limits, reference |
| [Implementation guide](docs/implementation.md) | how the pieces fit, how a check decides, how to extend it, what the checks found |

`npm test -w packages/meaning` type-checks the package and runs its tests with the toolkit's checks off and on. The examples of both guides and of this page are among them.
