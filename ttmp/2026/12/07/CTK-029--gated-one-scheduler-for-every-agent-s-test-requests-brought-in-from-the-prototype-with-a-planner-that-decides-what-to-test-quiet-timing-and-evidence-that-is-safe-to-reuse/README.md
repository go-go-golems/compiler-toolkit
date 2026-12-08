# gated: one scheduler for every agent's test requests, brought in from the prototype, with a planner that decides what to test, quiet timing and evidence that is safe to reuse

This is the document workspace for ticket CTK-029.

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

- Add documents: `docmgr doc add --ticket CTK-029 --doc-type design-doc --title "My Design"`
- Import sources: `docmgr import file --ticket CTK-029 --file /path/to/doc.md`
- Update metadata: `docmgr meta update --ticket CTK-029 --field Status --value review`
