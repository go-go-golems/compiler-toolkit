# A job database for the gate: every request, job, wait, item and its CPU and memory in SQLite, and the facts of CTK-036 from it

This is the document workspace for ticket CTK-037.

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

- Add documents: `docmgr doc add --ticket CTK-037 --doc-type design-doc --title "My Design"`
- Import sources: `docmgr import file --ticket CTK-037 --file /path/to/doc.md`
- Update metadata: `docmgr meta update --ticket CTK-037 --field Status --value review`
