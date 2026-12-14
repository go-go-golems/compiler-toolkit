# Regular languages over tokens

From the root run `npm run example -w apps/automata`. The expression recognizes words ending in the two tokens a and b. Twelve Thompson states give four reachable subsets. Two of those subsets have the same future language, leaving three deterministic states.

```js
import { alt, compile, distinguish, lit, seq, star } from '@go-go-golems/ctk-automata';
const a = lit('a'), b = lit('b');
const g = compile(seq(star(alt(a,b)), seq(a,b)), ['a','b']);
const match = g.get('accepts');
match(['a','a','b']); // true
distinguish(g.get('dfa'), g.get('minimized')); // null
```

Use `node --conditions=ctk-source`. The supported source is a finite regex tree over an ordered alphabet of unique string tokens. `epsilon` accepts only the empty word. `empty` accepts nothing. Arrays preserve arbitrary token boundaries. Passing a JavaScript string iterates its code points. A recognizer consumes the whole word.

`get('nfa')` gives epsilon and labeled transitions with source occurrence paths. `get('dfa').subsets[q]` gives the epsilon-closed states behind row q. `get('minimized').groups` records the merged rows. Treat stage results as immutable. `distinguish` takes total deterministic tables over the same token set, returns a shortest witness (possibly `[]`) or `null` for equivalence. It explores at most the product of their state counts. Subset construction can require exponentially many rows. Use trusted, bounded experimental inputs.

The independent fixture uses [automata-lib](https://github.com/jeapostrophe/automata/tree/6abe851b83b18fcdcb8f2b19ab87cdabc90c71ce/automata-lib) with Racket 8.10. In a fresh temporary directory link that checkout's `automata-lib` directory as `automata`. From this repository's root, set `COLLECTIONS` to the directory containing that link and regenerate with

```sh
ticket=ttmp/2026/12/13/CTK-AUTOMATA-001--automata-and-deterministic-execution
racket -S "$COLLECTIONS" "$ticket/scripts/02-reference.rkt" > apps/automata/test/reference.json
```

The corpus includes every binary word up to length five. That covers two repetitions of `ab` followed by a partial repetition, overlapping suffixes, the empty word and failure from each state. The product search separately checks full language equivalence after minimization.

## Compile a lexer

`lexer(rules, alphabet)` accepts a priority-ordered array of named patterns. Its stages expose the common NFA with per-rule exits, the subset DFA with winner IDs, the output-preserving quotient and a scanner. Spans are half-open token offsets. Use an array of code points when matching a string.

```js
import { lexer, lit, seq } from '@go-go-golems/ctk-automata';
const equal = lit('=');
const g = lexer([
  {name:'assign',pattern:equal},
  {name:'compare',pattern:seq(equal,equal)},
], ['=']);
console.log([...g.get('scan')([...'==='])]); // compare [0,2), assign [2,3)
```

The longest accepted prefix wins. Break equal-length ties in declaration order. At DFA construction, reject nullable rules since a successful match must advance the cursor. An unrecognized token fails at its starting offset. A scanner can read past the last acceptance before rewinding, so a pattern with unbounded failed lookahead can take quadratic time overall. Keep the input array stable while iterating. The ordinary `distinguish` operation compares language membership only. The scanner tests also verify winner IDs and the quotient transition map.

The generated corpus enumerates every tree through two constructor levels, so each parent sees every possible child kind. The four-leaf maximum motivates all binary words through length four. The 100,564 JavaScript comparisons complement the independent Racket rows. A separate suffix test requires a state for every possible eight-bit history.
