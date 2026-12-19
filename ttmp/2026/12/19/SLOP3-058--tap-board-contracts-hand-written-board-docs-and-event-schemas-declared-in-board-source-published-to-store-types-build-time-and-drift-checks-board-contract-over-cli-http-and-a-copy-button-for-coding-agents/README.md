# Tap board contracts: hand-written board docs and event schemas declared in board source, published to store types, build-time and drift checks, board contract over CLI, HTTP and a copy button for coding agents

This is the document workspace for ticket SLOP3-058.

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

- Add documents: `docmgr doc add --ticket SLOP3-058 --doc-type design-doc --title "My Design"`
- Import sources: `docmgr import file --ticket SLOP3-058 --file /path/to/doc.md`
- Update metadata: `docmgr meta update --ticket SLOP3-058 --field Status --value review`
