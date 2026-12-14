# CTK-EVM-001 qualification

Read the [initial guide](design-doc/01-compiling-yul-to-evm-bytecode-with-compiler-toolkit.md), the [project report](design-doc/02-compiling-yul-to-ethereum-bytecode-with-word-ssa-and-stack-scheduling.md) and both diaries in `log/`. Run the following commands at the compiler-toolkit repository root. These offline checks use local copies of solc 0.9.0 for Linux x86-64 and the Geth evm command built from v1.17.11. No node, account or signing key is required to execute the bytecode. Node.js runs the TypeScript compiler.

## Reproduce the evidence

The ticket's Gate configuration is local to a linked checkout. Its data directory contains the two executables and a read-only JSON index of the upstream source fixtures. To re-create the index, fetch the matching release. `08-upstream.py` verifies the SHA-256 against the actual archive used for the measurements and reads only regular files below the specified prefix.

```sh
ticket=ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend
mkdir -p /tmp/ctk-evm-001-tools
cp /home/manuel/.local/bin/solc /home/manuel/.local/bin/evm /tmp/ctk-evm-001-tools/
curl -fLsS https://codeload.github.com/argotorg/solidity/tar.gz/refs/tags/v0.9.0 -o /tmp/ctk-evm-001-solidity.tar.gz
python3 "$ticket/scripts/08-upstream.py" /tmp/ctk-evm-001-solidity.tar.gz /tmp/ctk-evm-001-tools/yul-cases.json
npm run -s gate -- link "$ticket/gate"
CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites task/evm-upstream,task/evm-differential,task/evm-controls,test/apps/evm,typecheck/apps/evm
npm run -s gate -- unlink
```

Use a checkout without other local Gate links for this sequence. `unlink` removes local links. On a later branch select its own base for the changed-workspace check. These probes were run on x64. The app's repository tests and type checks do not require the reference binaries.

## Read the results

- `sources/qualified.txt` records the combined local checks. `sources/upstream-regression.txt` is the follow-up with the per-source regression assertions enabled.
- `sources/controls-results.txt` contains two annotated instruction listings, SSA dumps, graph evaluation counts and four detected mutations of copied images.
- `sources/final-comparison.txt` records each named fixture and five plans. `scripts/04-corpus.mjs` generates the boundary matrix and expected answers. `scripts/07-compact.mjs` contains an optional experiment.
- `sources/upstream-results.txt` is the reviewed per-file record. The upstream suite checks acceptance and rejection decisions where the compilers agreed, and preserves successful execution coverage. `sources/resource-pairs.txt` records the paired limits per affected input. The report distinguishes different layout observations, excluded cases and resource limits. The test does not pin bytes.
- `sources/upstream1-differences.txt` and `sources/upstream2-differences.txt` preserve early observations. The first harness called an empty image a failure. The final one classifies it as valid but unexecuted.
- `sources/compare1*`, `sources/ablation*` and `sources/compact*` are intermediate experiments, each with its own plan set. `sources/oracle*` records validation and debugging of the reference-only path.

All source fixture names refer to [Solidity v0.9.0 test/libyul](https://github.com/argotorg/solidity/tree/v0.9.0/test/libyul). The fixture index and reference executables are local test data. The repository contains the extraction procedure and the results.
