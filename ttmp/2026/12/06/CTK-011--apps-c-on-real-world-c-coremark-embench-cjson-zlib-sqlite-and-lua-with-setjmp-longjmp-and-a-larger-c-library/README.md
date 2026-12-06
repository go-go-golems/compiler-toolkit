# apps/c on real-world C: CoreMark, Embench, cJSON, zlib, SQLite and Lua, with setjmp/longjmp and a larger C library

This is the document workspace for ticket CTK-011.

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

- Add documents: `docmgr doc add --ticket CTK-011 --doc-type design-doc --title "My Design"`
- Import sources: `docmgr import file --ticket CTK-011 --file /path/to/doc.md`
- Update metadata: `docmgr meta update --ticket CTK-011 --field Status --value review`

## Superseded scripts (CTK-016)

These scripts stay as the record of how this ticket worked; the repository's maintained tools replaced them:

- `16-uu-setup.sh`, `17-uu.sh`, `18-uu-gates.sh`, `19-uu-timed.sh`, `19-uu-calib.c`: `tools/uu/` (setup.sh, sync.sh,
  gates.sh, timed.sh, calib.c). `timed.sh` takes the same lock as 19, so old and new timed runs never overlap;
  nothing of the new tools writes into `~/ctk-uu/scripts/`.
- `02-time-on-uu.sh` and apps/c/realworld's `time` step (time.ts, removed): `tools/bench/uu.sh NAME LABEL --workloads
  programs`.
- `30-uu-simd-runs.sh`, `31-combine-runs.ts`: `tools/bench/uu.sh NAME LABEL` (kernels; `+simd` builds included) and
  `tools/bench/bench.ts report A.json B.json …`.
- `55-native-perf.sh` (SQLite, Lua) and `61`-`63-quickjs-timing` (QuickJS): their workloads are not in the manifests
  yet; given a `workload` there, `tools/bench --workloads programs` times them the same way.
