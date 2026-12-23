---
Title: PatchOS intern guide
Ticket: CTK-OS-009
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Run two desktop applications through scoped document access and demonstrate revocation while the applications stay open."
LastUpdated: 2026-12-19T22:09:20.839609375-05:00
WhatFor: ""
WhenToUse: ""
---

# PatchOS and a document shared between two running windows

A writer edits a draft. A proofreader needs to see its current contents and count its words. The writer should be able to withdraw access while the proofreader's window stays open. The proofreader can keep anything it already read. What the system can control is whether the next refresh obtains the next revision.

This guide extends the existing PatchOS workstation under `os/pulse/workstation`. Build two actual editable desktop applications, Draft and Proof. Give each only the methods its role needs. Keep the document in a service so that reads go through the normal PatchOS dispatch mechanism. Publishing a document requires selecting a particular waiting reader.

## Understand a window's authority

PatchSDK is the workstation’s application builder. The code stored in the catalog is source text that the desktop can compile and reopen for editing. A PatchSDK application describes its windows, source files and required service operations. The shell loads the package, creates an owner identity and wires each requested service alias to a broker grant. A grant is a host object authorizing named methods on an endpoint. A component calls `os.call(alias, method, payload)`. The application supplies the payload. The runtime supplies the owner.

Follow `os/pulse/workstation/apps/Document.jsx` from its save handler to the files service. An editor can list and update documents in its directory. A proofreader does not need a directory listing. Giving it the same import would let it reach more objects than the writer selected. Add a new service with a narrow object interface instead.

```text
Draft window          workstation service           Proof window
     |                      |                           |
     |                      | <---- join as owner R ----|
     |---- list readers --->|                           |
     |---- save text A ---->| document W revision 1     |
     |---- share with R --->| issue read grant for R    |
     |                      | <---- refresh ------------|
     |                      | ------ revision 1 ------->|
     |---- save text B ---->| document W revision 2     |
     |---- revoke --------->| invalidate grant          |
     |                      | <---- refresh ------------|
     |                      | ------ denied ----------->|
```

A reader's ID is usable as an address in the writer's selection UI. A caller who guesses it cannot present that ID as evidence of being the reader. The actual read consults the identity in the broker context. This distinction should be visible in the method signatures. Refresh needs no owner argument.

## Locate the extension points

| File relative to `os/pulse/workstation` | Responsibility |
| --- | --- |
| `apps/desktop-apps.ts` | Load JSX as text and construct the editable application manifests. |
| `apps/examples.ts` and `catalog.ts` | Combine application sources and compile the desktop catalog. |
| `runtime.ts` | service registers an endpoint, expose specifies public imports, connect creates the owner, dispose tracks cleanup. |
| `files.ts` | Example of an existing service registered when the workstation starts. |
| `review.ts` (new) | Own the live documents, waiting readers and revocable read grants. |
| `apps/Draft.jsx` and `apps/Proof.jsx` (new) | Provide the two user interfaces through ordinary SDK calls. |

The kernel in `os/pulse/os/kernel.ts` validates grants, schedules owner queues and records requests. Read `Kernel.revoke` and `Kernel.send` together. A revoked grant can already have an outstanding job. The pending set lets the kernel end such a job. Application code must still avoid presenting an older successful response as a new authorization.

## Design the service

Use one live text and revision counter per writer and one active assignment per reader. A second writer cannot take over a reader's current assignment. An unassigned reader can enroll and advertise its live owner ID. A writer can choose a reader, save later revisions, and end the assignment. The implementation may also support several readers for one writer if each assignment has a separate grant.

Keep the content endpoint private to the service. The public review methods manage enrollment and sharing. Only service code can issue a grant on the private endpoint. The grant belongs to the receiving owner, so the service can send through it under the original reader's request context. Associate the grant with the writer's document at issue time.

```text
share(readerID, writerContext):
    find the waiting reader and the caller's document
    create a read grant owned by that reader
    remember (reader owner, writer owner, grant)

refresh(readerContext):
    assignment = active entry for readerContext.owner
    send read through assignment.grant with readerContext
    return a copy of text and revision

revoke(writerContext):
    for matching assignments owned by this writer:
        revoke grant and remove the association
```

Register cleanup in the runtime's disposal set for both sides. A closing writer loses its documents and revokes its shares. A closing reader should disappear from the list. A guessed ID, a stale window and an unselected owner are different cases. Exercise each through the broker. Restrict sizes at the service boundary using the workstation's existing wire budget. Keep document contents out of diagnostic trace payloads using the existing redaction hook.

## Build and evaluate the user interaction

Start with `service`, `expose` and a headless pair created through `connect`. Once the read returns the expected text, add both manifests and components. Use a controlled text editor, a save action, a visible revision number, an explicit reader selection and a revoke control. Proof should show word count and revision from the same response. On denial, distinguish previously delivered text from current authority. Clear stale display data on a failed refresh.

From the repository root, run `npm run workstation -w os/pulse` and open `os/pulse/workstation/dist/patchos.html` in Chrome. Launch the two packages. Use the text “one two”, then “one two three”. Observe two and three words at successive revisions. Revoke, save a third revision, and refresh. A denial while both windows remain open is the significant observation. Regrant access and check that a new refresh sees the newest revision.

## Scope and choices

This is an in-memory experiment on a trusted workstation with its existing application isolation model. It investigates authority on live reads. A copy sent once would let the recipient edit independent text but would say nothing about access to future updates. A full shared filesystem would introduce naming, persistence and synchronization questions that obscure the grant lifecycle.

- The editor owns the document through its runtime identity.
- The reader receives no directory or writer method import.
- A closed reader or writer must leave no active share.

## Later

- Persisting a draft requires an identity that survives a workstation reboot.
- Collaborative editing requires concurrent revision checks and conflict handling.
- A reader approval screen could make the selection mutual.
