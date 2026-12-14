$ npm ci --dry-run --offline --ignore-scripts --no-audit --no-fund
1 JavaScript blocks
README.md
$ /home/manuel/.nvm/versions/node/v24.18.0/bin/node --conditions=ctk-source --input-type=module
fn answer() {
  entry:
    %0 = const 40
    %1 = const 2
    %2 = add %0, %1
    ret %2
}
fn answer() {
  entry:
    %3 = const 42
    ret %3
}
42
15 JavaScript blocks
packages/toolkit/README.md
$ /home/manuel/.nvm/versions/node/v24.18.0/bin/node --conditions=ctk-source --input-type=module
fn scale(%x) {
  entry:
    %5 = const 3
    %6 = shl %x, %5
    ret %6
}
mini    %6 = shl %x, %5    peephole: mul-pow2
mini    %2 = mul %x, %1
source  return x * 8 + 0   scale.js:1
fn sum(%n) {
  entry:
    %1 = const 0
    br head
  head:
    %i = phi [entry: %1, body: %i1]
    %s = phi [entry: %1, body: %s1]
    %4 = lt %i, %n
    cbr %4, body, exit
  body:
    %5 = const 1
    %i1 = add %i, %5
    %s1 = add %s, %i
    br head
  exit:
    ret %s
}
twice  3 -> 2 values
  dce: erase 1
g  5 -> 3 values
  peephole: mul-pow2: create 2, replace 1
  peephole: add-zero: replace 1
  dce: erase 2
fn k() {
  entry:
    %8 = const 20
    ret %8
}
asm       3  slli %2, %x, 3
rv32    %2 = slli %x, 3       select
mini    %6 = shl %x, %5       peephole: mul-pow2
mini    %2 = mul %x, %1
source  return x * 8 + 0      scale.js:1
pass        self ms   total ms        %       runs    changed
select         0.27       0.27       79.7          1          1
peephole       0.04       0.04       12.7          5          0
fold           0.02       0.02        4.6          5          0
dce            0.01       0.01        3.0          5          0
total          0.34
2 JavaScript blocks
packages/backend/README.md
$ /home/manuel/.nvm/versions/node/v24.18.0/bin/node --conditions=ctk-source --input-type=module
42 and an AArch64 listing
$ npm run -s scheme -w apps/scheme -- examples/03-hygiene.scm
$ npm run -s scheme -w apps/scheme -- examples/03-hygiene.scm core
Scheme result 42, Core keys [ 'main', 'procedures', 'bindings', 'usedPrimitives', 'texts' ]
$ npm run -s example -w apps/automata
{ states: [ 12, 4, 3 ], witness: null, aab: true }
┌─────────┬───┬───┬─────────┐
│ (index) │ a │ b │ accepts │
├─────────┼───┼───┼─────────┤
│ 0       │ 1 │ 0 │ false   │
│ 1       │ 1 │ 2 │ false   │
│ 2       │ 1 │ 0 │ true    │
└─────────┴───┴───┴─────────┘
$ npm run -s example -w apps/halide
1 bands from y=0 step 3: F[3 x 3] y+0 for 3 {
  output: Uint16Array(9) [
     63,  72,  81, 108,
    117, 126, 153, 162,
    171
  ],
  producerEvaluations: 27,
  evaluations: Map(2) { 'P' => 27, 'F' => 9 },
  peakScratchElements: 0,
  scratchBytes: 0
}
1 bands from y=0 step 3: P[3 x 5] y+0 for 5 -> F[3 x 3] y+0 for 3 {
  output: Uint16Array(9) [
     63,  72,  81, 108,
    117, 126, 153, 162,
    171
  ],
  producerEvaluations: 15,
  evaluations: Map(2) { 'P' => 15, 'F' => 9 },
  peakScratchElements: 15,
  scratchBytes: 30
}
1 bands from y=0 step 2: P[3 x 4] y+0 for 4 -> F[3 x 3] y+0 for 2
1 bands from y=2 step 2: P[3 x 4] y+0 for 3 -> F[3 x 3] y+0 for 1 {
  output: Uint16Array(9) [
     63,  72,  81, 108,
    117, 126, 153, 162,
    171
  ],
  producerEvaluations: 21,
  evaluations: Map(2) { 'P' => 21, 'F' => 9 },
  peakScratchElements: 12,
  scratchBytes: 24
}
domain runs 1 plan runs 3
$ npm run -s example -w apps/minikanren
checked
query.fresh.2 check
query.fresh.1 check
query.fresh.0[0] check
query.fresh.0[1] check
[ [ '(red)' ] ] {
  steps: 8,
  calls: 0,
  peakPending: 2,
  attempts: 4,
  checks: 4,
  visits: 8,
  lookups: 11,
  rows: 0,
  probes: 0
}
specialized
query.fresh.2 ground left
query.fresh.1 ground right
query.fresh.0[0] ground right
query.fresh.0[1] ground right
[ [ '(red)' ] ] {
  steps: 8,
  calls: 0,
  peakPending: 2,
  attempts: 4,
  checks: 0,
  visits: 0,
  lookups: 9,
  rows: 0,
  probes: 0
}
cyclic query {
  answers: [],
  work: {
    steps: 4,
    calls: 0,
    peakPending: 2,
    attempts: 2,
    checks: 1,
    visits: 2,
    lookups: 1,
    rows: 0,
    probes: 0
  },
  stopped: 'exhausted'
}
$ npm run -s demo -w apps/egraph
input { cost: 7, text: '(add (twice x) (add (twice y) 0))', operations: 4 }
strengthFirst { cost: 5, text: '(add (shift x) (shift y))', operations: 3 }
factorFirst { cost: 5, text: '(add (shift x) (shift y))', operations: 3 }
cleanupFirst { cost: 4, text: '(shift (add x y))', operations: 2 }
joint { cost: 4, text: '(shift (add x y))', operations: 2 }
extracted { cost: 4, text: '(shift (add x y))', operations: 2 }
search {
  stop: 'saturated',
  rounds: 4,
  matches: 17,
  initialNodes: 7,
  nodes: 12,
  classes: 7,
  merges: 5
}
┌─────────┬──────┬───────┬────────────┐
│ (index) │ left │ right │ reason     │
├─────────┼──────┼───────┼────────────┤
│ 0       │ 1    │ 7     │ 'strength' │
│ 1       │ 3    │ 8     │ 'strength' │
│ 2       │ 5    │ 3     │ 'zero'     │
│ 3       │ 6    │ 10    │ 'factor'   │
│ 4       │ 6    │ 11    │ 'strength' │
└─────────┴──────┴───────┴────────────┘
$ node --conditions=ctk-source apps/evm/src/cli.ts --listing -
0000  PUSH1 0x2a  @1:13
0002  PUSH0  @1:10
0003  MSTORE  @1:3
0004  PUSH1 0x20  @1:35
0006  PUSH0  @1:32
0007  RETURN  @1:25
$ node --conditions=ctk-source apps/evm/src/cli.ts --baseline --listing -
0000  PUSH1 0x02  @1:21
0002  PUSH1 0x28  @1:17
0004  ADD  @1:13
0005  PUSH0  @1:10
0006  MSTORE  @1:3
0007  PUSH1 0x20  @1:35
0009  PUSH0  @1:32
000a  RETURN  @1:25
$ npm run -s wasm -w apps/wasm -- validate /home/manuel/.cache/ctk-gate/gated/local-jobs/28b75b-j2/tmp/ctk-docs-He07m3/hygiene.wasm
valid: 83 functions
$ npm run build -w apps/workbench -- --languages --out /home/manuel/.cache/ctk-gate/gated/local-jobs/28b75b-j2/tmp/ctk-docs-He07m3
workbench: /home/manuel/.cache/ctk-gate/gated/local-jobs/28b75b-j2/tmp/ctk-docs-He07m3/workbench-languages.html, 441844 bytes (worker 495026 bytes, packed 225648 bytes)
