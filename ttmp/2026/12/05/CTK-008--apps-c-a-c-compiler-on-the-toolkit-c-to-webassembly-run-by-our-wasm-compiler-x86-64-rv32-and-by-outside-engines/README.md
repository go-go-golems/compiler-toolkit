# apps/c: a C compiler on the toolkit, C to WebAssembly, run by our wasm compiler (x86-64, RV32) and by outside engines

This is the document workspace for ticket CTK-008.

## Structure

- **design/**: Design documents and architecture notes
- **reference/**: Reference documentation and API contracts
- **playbooks/**: Operational playbooks and procedures
- **scripts/**: Utility scripts and automation
- **sources/**: External sources and imported documents
- **various/**: Scratch or meeting notes, working notes
- **archive/**: Optional space for deprecated or reference-only artifacts

## Getting Started

Use docmgr commands to manage this workspace:

- Add documents: `docmgr doc add --ticket CTK-008 --doc-type design-doc --title "My Design"`
- Import sources: `docmgr import file --ticket CTK-008 --file /path/to/doc.md`
- Update metadata: `docmgr meta update --ticket CTK-008 --field Status --value review`

## Superseded scripts (CTK-016)

These scripts stay as the record of how this ticket worked; `tools/bench` replaced the benchmark ones:

- `03-bench-checksums.ts`, `05-bench-native.ts`, `06-bench-expected.ts` (ctk-c's and clang's benchmark modules and
  their checksums): `node --conditions=ctk-source tools/bench/bench.ts check` (every build, `ctkc` included, against
  clang's checksums) and `run --builds ctkc,…`.
- `20-bench-images.ts` (RV32 images of the benchmarks): `tools/bench/bench.ts run --engines p4model --builds ours,ctkc`
  on the P4 cycle model; `22-board-bench.ts` (the board itself) has no replacement: the board runs are apps/wasm/p4's.
- `11-corpus.ts`, `12-c-testsuite.ts`, `13-gcc-torture.ts` moved into the repository (CTK-017, `git mv`): they are
  `apps/c/corpus/corpus.ts`, `c-testsuite.ts` and `gcc-torture.ts`, the corpus suites of `tools/gate` (CTK-016 had
  removed their wazero engine and made `$CTK_THIRD_PARTY` their default corpus location).
