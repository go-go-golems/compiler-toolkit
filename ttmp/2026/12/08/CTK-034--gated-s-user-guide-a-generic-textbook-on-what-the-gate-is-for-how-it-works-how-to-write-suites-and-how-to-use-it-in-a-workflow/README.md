# gated's user guide: a generic textbook on what the gate is for, how it works, how to write suites and how to use it in a workflow

This is the document workspace for ticket CTK-034.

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

- Add documents: `docmgr doc add --ticket CTK-034 --doc-type design-doc --title "My Design"`
- Import sources: `docmgr import file --ticket CTK-034 --file /path/to/doc.md`
- Update metadata: `docmgr meta update --ticket CTK-034 --field Status --value review`
