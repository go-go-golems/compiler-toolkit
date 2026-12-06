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
