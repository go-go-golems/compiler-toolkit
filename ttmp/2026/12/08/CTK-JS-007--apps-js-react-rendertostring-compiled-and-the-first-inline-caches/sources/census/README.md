# The probes' census (2026-12-08)

Evidence for the designs of CTK-JS-003 to CTK-JS-007, made from CTK-JS-001's probe drivers (branch `ctk-js-001/packages`,
`ttmp/2026/12/08/CTK-JS-001--…/sources/probes-2026-12-08/`, copied to `.cjs` because that directory is under a
`"type": "module"` package). The packages are the learn-grids site's node_modules (ms 2.1.3, fast-deep-equal 3.1.3,
cookie 1.1.1, semver 6.3.1, picomatch 4.0.4, acorn 8.17.0, react and react-dom 19.2.7).

| File | Made by | What it holds |
|---|---|---|
| `<probe>.json` | `../../scripts/01-library-census.cjs <probe>.cjs <probe>.json` under node 24.18.0 | calls of each built-in function made from the program (callers in `node:` files excluded), and each regular expression executed or constructed, with counts |
| `<probe>-syntax.txt` | `NODE_V8_COVERAGE=<dir> node <probe>.cjs`, then `../../scripts/02-executed-syntax.cjs <dir> <file>` | per package file: functions run, and counts of syntax constructs in the text of the blocks that ran (regular expressions over the text: a construct inside a string or comment counts too) |
| `bytecodes-used.txt` | `../../scripts/03-bytecodes-used.sh <probe>.cjs <dir>` with node 22.23.5 | per bundled probe: the program's functions node compiled, the distinct bytecodes they use, and those apps/js's translator lacks |

Known artifacts of the census:

- It replaces the global constructors (`Map`, `Set`, `RegExp`, `Error`, …) by counting proxies, so a program's
  `x.constructor === RegExp` is false under the census. fast-deep-equal's `RegExp.prototype.toString` 2 comes from that.
- The caller filter: a call counts when the frame that called the built-in (`sites[3]` in `callerFile`) is not in a
  `node:` file. The first census (2026-12-08, before PR #41's review) read `sites[2]`, the census's own wrapper, so it
  excluded nothing: it counted node's console internals (`console.[kWriteToConsole]`, `[kFormatForStdout]`,
  `[kGetInspectOptions]`) and the loader's and console's `Function.prototype.call`/`bind` and
  `String.prototype.toString`. The `.json` files were regenerated with the fix (node 24.18.0); the regular
  expressions were unchanged, and of the calls only those node made went away (React: `call` 17 → 14, `bind` 2 → 1,
  `toString` 7 → 0; acorn: `call` 40 → 37, `bind` 1 → 0). `console.createTask` 1 in React's census is React's own
  call.
- The census and the syntax survey ran on node 24.18.0; the bytecodes on the pinned node 22.23.5. The packages'
  behaviour on the probes' inputs is the same on both (the outputs printed are identical to the probes' recorded node
  output).
