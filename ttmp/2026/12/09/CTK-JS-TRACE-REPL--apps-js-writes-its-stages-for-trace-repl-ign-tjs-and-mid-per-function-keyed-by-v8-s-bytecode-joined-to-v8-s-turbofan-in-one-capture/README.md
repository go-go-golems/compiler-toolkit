# apps/js writes its stages for trace-repl: ign, tjs and mid per function, keyed by V8's bytecode, joined to V8's TurboFan in one capture

This is the document workspace for ticket CTK-JS-TRACE-REPL.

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

- Add documents: `docmgr doc add --ticket CTK-JS-TRACE-REPL --doc-type design-doc --title "My Design"`
- Import sources: `docmgr import file --ticket CTK-JS-TRACE-REPL --file /path/to/doc.md`
- Update metadata: `docmgr meta update --ticket CTK-JS-TRACE-REPL --field Status --value review`
