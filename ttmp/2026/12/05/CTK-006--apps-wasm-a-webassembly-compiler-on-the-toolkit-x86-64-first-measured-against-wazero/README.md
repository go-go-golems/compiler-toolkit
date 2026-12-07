# apps/wasm: a WebAssembly compiler on the toolkit, x86-64 first, measured against wazero

This is the document workspace for ticket CTK-006.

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

- Add documents: `docmgr doc add --ticket CTK-006 --doc-type design-doc --title "My Design"`
- Import sources: `docmgr import file --ticket CTK-006 --file /path/to/doc.md`
- Update metadata: `docmgr meta update --ticket CTK-006 --field Status --value review`

## Superseded scripts (CTK-016)

These scripts stay as the record of how this ticket worked; the repository's maintained tools replaced them:

- `27-pr5-review-gates-uu.sh` (the gates plus the C corpora on uu, with a patch of 11-corpus.ts on uu) is
  `tools/uu/gates.sh`; the patch is gone (11-corpus.ts honours `CTK_NO_TIMING_WAIT`).
- Benchmark timing (apps/wasm/bench/run.ts, removed, and its wazero engines) is `tools/bench`.
