---
Title: PatchOS project report
Ticket: CTK-OS-009
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Who can read the next revision in PatchOS"
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Who can read the next revision in PatchOS

Open two windows. Type “one two” in Draft, save, select the reader shown by Proof, and refresh. Proof reports two words. Add “three” in Draft and save again. Without obtaining another grant, Proof now reports three words. Withdraw access, save a fourth word, and refresh. Proof reports “No active share”.

What changed between the second and third reads? Both programs stayed alive. Their manifests, source code and window identities were unchanged. The writer modified one relation held by the workstation. The reader retained its ability to ask the service for an update. The service had withdrawn its ability to read this document.

> [!summary]
> Draft and Proof are editable PatchSDK applications compiled into WebAssembly. A live service owns each writer's current document. A separate grant issued to one reader authorizes retrieval. Revocation controls future delivery. A copy that already reached the reader remains information the reader could retain.

## Begin with a request that carries no document name

A straightforward file viewer receives a path or an ID and calls a filesystem read method. The PatchOS document editor already does that within its directory grant. A proofreader needs less authority. It should be able to see the selected text without discovering the names of neighboring files or receiving a write interface.

Proof asks for `os.call('review', 'refresh', {})`. To explain the empty object we need to identify what the host already knows. The workstation creates an owner for each application instance. The runtime resolves the review alias to a broker grant. The broker constructs a context with the actual owner, request identity and cancellation signal. At the service entry, the owner identifies the calling instance.

One can supply an extra ID in a payload. That does not alter the owner. An independent headless check opens two readers with the same label, chooses one, then has the other pass the selected ID to refresh. The other reader is denied. This particular test is useful because labels and app titles are insufficient to identify a running instance.

## Three different permissions

A manifest states which methods a package asks to use. The workstation checks those names against public service methods and connects the package under an owner identity. For the two applications the method sets are small enough to inspect directly.

| Participant | Public operations | Object access |
| --- | --- | --- |
| Draft | save, readers, share, revoke | Its own document |
| Proof | join, refresh | Its current assignment |
| Review service | Internal broker operations | May issue or withdraw a private read grant |

The public call to join enrolls a reader. Its numeric ID subsequently appears in the writer's list of available recipients. That ID selects a destination when the writer issues a grant. A refresh request cannot use the same ID to impersonate the recipient.

The service registers the content operation directly with the broker under `review-private`. The workstation's public import catalog never receives that name. Only the service holds the resulting grant reference. Issuing it to the reader's accounting owner is important. A nested call with the reader's request context must continue under that owner. The broker checks the parent relationship and propagates cancellation to the nested call.

```mermaid
sequenceDiagram
    participant W as Draft
    participant S as Review service
    participant P as Proof
    participant K as Private endpoint
    P->>S: join
    S-->>P: reader ID
    W->>S: save text
    W->>S: share with reader ID
    S->>K: issue read grant for reader
    P->>S: refresh
    S->>K: read using grant and parent context
    K-->>P: text and revision through service
    W->>S: revoke
    P->>S: refresh
    S-->>P: No active share
```

## How a grant names a changing document

The service keeps two maps. The first is indexed by writer owner ID. A draft has a text string and a monotonically increasing revision. A save replaces this record. The second map is indexed by reader owner ID. Each enrolled reader has either no assignment or a pair containing a writer ID and the current read grant.

The assignment refers to the writer's identity. Storing a snapshot of revision 1 in the assignment would give stable content, which is a different operation. Looking up the writer on each read makes later revisions visible without requiring the writer to select the reader again.

```text
refresh(caller):
    assignment = readers[caller.owner.id].access
    require assignment
    send private read with that grant and caller as parent

private read(context):
    current = readers[context.owner.id].access
    require current.grant.id equals context.grantId
    return a copy of drafts[current.writer]
```

The second lookup is consequential. The broker queues work. A share can end while a private call is pending. A reader might then be assigned another document. An older request must not gain the new assignment merely because the numeric reader ID stayed the same. The check on grant identity distinguishes these lifetimes. The broker also ends pending work when the underlying grant is revoked.

## Close a window and observe what disappears

Saving a first revision registers an owner cleanup function. When the writer closes, the function withdraws assignments referring to that writer and removes the draft. Registering cleanup once per document prevents each keystroke or save from adding another callback. Enrollment registers corresponding cleanup for the reader. Runtime destruction revokes grants owned by the window and removes them from the broker.

Proof clears its local display if refresh fails. This helps the reader distinguish the previous display from fresh content. It provides no mechanism to retract an earlier copy. A recipient could have copied the text elsewhere. The authority claim applies to later successful requests.

Diagnostic tools are another possible recipient. The workstation capture path marks both review and review-private for redaction. An operational trace can still show that a call happened while the content is withheld from ordinary payload inspection. This distinction matters when a system includes a debugger that exposes messages to a user.

## Reproduce the observation

Build with `npm run workstation -w os/pulse` and open `os/pulse/workstation/dist/patchos.html`. The final build reported 23 packages and 22 Wasm images. The two applications appear in the ordinary launcher and can be reopened as source. The offline browser check moved their windows apart and exercised the same controls a user would select.

| Operation | Observation |
| --- | --- |
| Save and grant the first revision | Revision 1, two words |
| Save an additional word, refresh | Revision 2, three words |
| Revoke, save an additional word, refresh | Access denied, display empty |
| Select the reader again, refresh | Revision 3, four words |

The headless check also attempts a save through the reader's manifest and closes a writer during an active assignment. These operations address different questions. The first tests which method can be selected. The second tests when an already-issued object reference ceases to be usable.

There is an important boundary around the result. This is a local, trusted workstation. It has no durable identity that connects a window before reboot with a window created afterward. Restoring text would be straightforward. Automatically restoring sharing relationships would require deciding which new instance, if any, should inherit the previous authority.

## Reading the implementation

The experiment is in `compiler-toolkit` on `ctk-os/research`. Inspect revision `20e340d11b` with `git show 20e340d11b`. Paths below start at `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/ctk-os-research`. The intern guide and experiment record are in `ttmp/2026/12/19/CTK-OS-009--patchos-a-capability-driven-desktop-document-workflow`.

- `os/pulse/workstation/review.ts` — Owner-indexed documents, active assignments and the private endpoint.
- `os/pulse/workstation/apps/desktop-apps.ts` — The manifest and editable JSX source entries for Draft and Proof.
- `os/pulse/workstation/runtime.ts` — The connection, per-owner disposal set and public method checks.
- `os/pulse/workstation/capture.ts` — Trace redaction at the root request.
- `os/pulse/workstation/check.ts` — The independent reader, forbidden save and disposal cases.
- `ttmp/2026/12/19/CTK-OS-009--patchos-a-capability-driven-desktop-document-workflow/scripts/01-review.py` — The reproducible offline desktop interaction.
