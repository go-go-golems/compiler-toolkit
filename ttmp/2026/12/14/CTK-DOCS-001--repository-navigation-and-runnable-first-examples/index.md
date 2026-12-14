---
Title: Repository navigation and runnable first examples
Ticket: CTK-DOCS-001
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://CONTRIBUTING.md
      Note: Development entry point
    - Path: repo://README.md
      Note: First compiler and optimizer examples
    - Path: repo://apps/README.md
      Note: Application guide
    - Path: repo://packages/README.md
      Note: Compilation routes
    - Path: repo://tools/README.md
      Note: Gate and benchmark workflows
ExternalSources: []
Summary: The entry pages now link every workspace to tested first examples, compiler internals and the contribution workflow.
LastUpdated: 2026-12-14T17:00:01.157340789-05:00
WhatFor: Review the first-run experience from a fresh checkout.
WhenToUse: When updating examples, navigation or package boundaries.
---

# Repository navigation and runnable first examples

## Scope

Commit `3ce1034` updates the public documentation on PR #124. The [diary](log/01-repository-browsing-and-verification-diary.md) records the review, two broken tutorial sequences and their fixes. This ticket owns the verification scripts. It introduces no package or runtime dependency.

## Reproduce the checks

From the repository root on a worktree with no other local Gate links, install dependencies with `npm ci`. The test below uses the parent of the documentation change as its base. Use the corresponding branch point for a later change.

```sh
ticket=ttmp/2026/12/14/CTK-DOCS-001--repository-navigation-and-runnable-first-examples
python3 "$ticket/scripts/check-links.py"
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base 570a7a6 --suites task/readme
npm run -s gate -- unlink
npm run -s gate -- plan test --changed packages/toolkit/test/examples.test.ts
```

[The local link audit](scripts/check-links.py) handles repository-relative inline Markdown links and ordinary heading fragments in the READMEs, guides and contributor pages. It checks all 29 workspaces for a README and a directory entry. It skips external sites and the ticket archive. [The result](sources/links.txt) covers 633 local links in 82 documents.

[The example runner](scripts/readme.mjs) executes trusted JS blocks from three documents and checks selected CLI commands, the npm lockfile dry run and the Workbench build. [Gate's verdict](sources/readme-gate.txt), [example output](sources/readme.txt) and [the sample plan](sources/sample-plan.txt) record the results. The sample plan is a preview. The local verdict covers the documentation checks only.

[Tasks](tasks.md) · [Changelog](changelog.md)
