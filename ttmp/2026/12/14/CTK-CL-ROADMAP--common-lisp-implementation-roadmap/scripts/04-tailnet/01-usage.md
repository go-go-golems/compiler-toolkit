---
Title: Gate over the private network
Ticket: CTK-CL-ROADMAP
Status: active
Topics:
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Reach the existing Gate executors with a scoped client command.
LastUpdated: 2026-12-15T11:24:00-05:00
WhatFor: Run existing scheduler commands from outside the local network.
WhenToUse: Use when local host resolution cannot reach the two Gate machines.
---

# Gate over the private network

When the local resolver cannot reach `uu.local`, use the ticket's `gate` executable from the repository root. It passes all arguments to the regular client. The SSH route and the optional transfer optimization are confined to that client process and its children. Gate retains responsibility for tree selection, publishing, scheduling, job isolation and evidence.

```sh
client=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
"$client" hosts
"$client" checkpoint --base 8345863 --no-supersede
```

The client resolves `uu` and `bling` separately through Tailscale. The initial RET3 measurement used an SSH jump through `bling` while `uu` was only visible on the LAN. Direct membership of `uu` now removes that dependency. Both nodes must already have trusted OpenSSH host keys under their usual LAN names. There is no agent forwarding. The peer address is resolved at invocation. The separate transport for Gate's socket alone would leave the tree and result transfers unresolved.

For uploads to Gate's staging directories the local rsync invocation requests compression and a checksum comparison against the most recent complete tree on the receiving machine. `--copy-dest` copies matching files into the new destination with independent inodes. Publication is still Gate's atomic rename. The optimization does not apply to the download of timing results. A single full transfer of this checkout sent about 416 MB of tracked files per host. The recorded per-host copies took 381.4 and 385.4 seconds on the initial request. The two single-host timing requests copied their trees in 14.5 and 21.5 seconds with reuse. The worktrees and traffic conditions differed, so these observations describe the requests themselves.

See the [RET3 transfer and checkpoint log](../../../../15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/sources/r3-tailnet.txt) and `tools/gate/src/deploy.ts` at `forward` and `upload`.
