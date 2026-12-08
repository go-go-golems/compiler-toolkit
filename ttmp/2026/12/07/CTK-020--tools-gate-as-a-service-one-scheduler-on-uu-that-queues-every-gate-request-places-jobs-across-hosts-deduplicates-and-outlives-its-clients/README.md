# tools/gate as a service: one scheduler on uu that queues every gate request, places jobs across hosts, deduplicates, and outlives its clients

This is the document workspace for ticket CTK-020.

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

- Add documents: `docmgr doc add --ticket CTK-020 --doc-type design-doc --title "My Design"`
- Import sources: `docmgr import file --ticket CTK-020 --file /path/to/doc.md`
- Update metadata: `docmgr meta update --ticket CTK-020 --field Status --value review`
