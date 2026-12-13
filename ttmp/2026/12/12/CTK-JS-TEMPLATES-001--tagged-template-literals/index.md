---
Title: Tagged template literals
Ticket: CTK-JS-TEMPLATES-001
Status: complete
Topics:
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/bytecodes.ts
      Note: Existing GetTemplateObject encoding
    - Path: repo://apps/js/src/front/generate.ts
      Note: Template expressions and receiver-aware calls
    - Path: repo://apps/js/src/program.ts
      Note: Constant pool records
    - Path: repo://apps/js/src/runtime.ts
      Note: Host-owned cache
    - Path: repo://apps/js/src/translate.ts
      Note: Instruction lowering
    - Path: repo://apps/js/src/verify.ts
      Note: Constant operand checks
ExternalSources: []
Summary: Call template tags with stable frozen string arrays, raw text and the original substitution values.
LastUpdated: 2026-12-12T20:21:43.328796535-05:00
WhatFor: Plan tagged template literals for CTK browser applications.
WhenToUse: Before implementing or reviewing CTK-JS-TEMPLATES-001.
---

# Tagged template literals

**Medium priority.** Call template tags with stable frozen string arrays, raw text and the original substitution values. The design is ready for review. Implementation is open.

- [Design and implementation notes](design-doc/01-preserve-template-identity-and-tag-receivers.md)
- [Tasks](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Standalone Node example](scripts/01-host.mjs)
- [JavaScript roadmap](../../../../../apps/js/ROADMAP.md)

## Evidence

One site reused its object, another site with identical text did not. Both arrays were frozen. An invalid escape preserved raw text and yielded an undefined cooked value. This is a host observation. CTK does not implement this feature yet.
