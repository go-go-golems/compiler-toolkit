# apps/wasm: signed ranges, exact address folding, and a loop vectorizer for scalar Wasm

This is the document workspace for ticket CTK-013.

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

- Add documents: `docmgr doc add --ticket CTK-013 --doc-type design-doc --title "My Design"`
- Import sources: `docmgr import file --ticket CTK-013 --file /path/to/doc.md`
- Update metadata: `docmgr meta update --ticket CTK-013 --field Status --value review`

## Superseded scripts (CTK-016)

These scripts stay as the record of how this ticket worked; `tools/bench` replaced the timing ones:

- `09-timing.sh`, `11-pve-vec-runs.sh`, `12-pve-jcc-runs.sh`, `13-uu-vec-runs.sh` (builds of several compiler versions,
  timed runs): `tools/bench/uu.sh NAME LABEL --builds ours,ours-novec,…`; another tree's compiler is a build of
  prebuilt objects (`bench.ts build --work DIR` in that tree, then `--extra NAME=DIR/ours`).
- `10-compare.ts` (ratios between builds over several runs): `tools/bench/bench.ts report A.json B.json …
  --baseline B`.
- `08-ctkc-modules.ts` (ctk-c's benchmark modules): the `ctkc` build.
