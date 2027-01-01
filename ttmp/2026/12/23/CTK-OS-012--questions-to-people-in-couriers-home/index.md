---
Title: Questions to people in Courier's home
Ticket: CTK-OS-012
Status: active
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/courier/src/home.ts
      Note: Open questions, reply and update.
    - Path: repo://os/courier/src/kind.ts
      Note: What a home and its workers need to know about a kind of program.
    - Path: repo://os/courier/test/waiting.test.ts
      Note: The first answer counts, an answer before the park, another kind of program and a new version.
ExternalSources: []
Summary: "A process can wait in the home for an answer from a person, as a program of any kind, and go on as a new version."
LastUpdated: 2026-12-23T16:45:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Questions to people in Courier's home

Courier's home performs every request at once. An application that asks people things needs a request whose answer comes hours later, from any device. This ticket adds that to the home, together with two things such applications need: programs that are not compiled, and new versions of a program while work is under way.

- [Guide](../../../../../os/courier/README.md), section "Requests that somebody answers later" and the two after it
- [Diary](log/01-implementation-diary.md)

## Decisions

- **The process is parked while it waits.** The home records the question (`ask`), and the worker parks the image. No worker, lease or timer is tied up while a person is busy. The answer is recorded as the request's `perform`, so the next worker hears it through the replay that already exists for recovery.
- **The first answer counts.** `reply(process, id, answer)` names the question. `id` counts the questions of a process. It is not the request number, because an update can put another question under the same number.
- **The kind of program is a parameter.** The home used the compiler in two places, to check a program and to read the request number from an image. `kind.ts` names these two and the four things a worker does. Compiled programs stay the default.
- **An update is one record, and does nothing by itself.** The home checks only that the image waits for the next request. A question that was open is taken back. The next worker makes the request of the new version, so it is performed once, like every other. Replaying the old answers against the new version is left to the caller, because it needs rules about which answer belongs to which question.

## Open

- The gate's `test` event passed with `--here` on x86-64 (25 items). Its AArch64 part, and a checkpoint on uu and bling, have not run.
- A program in plain JavaScript that uses this runs outside this repository so far. It would become a workspace of its own.
- The journal is never shortened. This was so before and matters more for long work with many questions.
