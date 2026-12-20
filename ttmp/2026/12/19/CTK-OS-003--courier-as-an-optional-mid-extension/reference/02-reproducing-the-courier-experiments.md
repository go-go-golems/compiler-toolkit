---
Title: Reproducing the Courier experiments
Ticket: CTK-OS-003
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension/scripts/01-transfer.ts
      Note: Two-host experiment
    - Path: repo://ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension/sources/01-uu.txt
      Note: Source checkpoint
    - Path: repo://ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension/sources/02-bling.txt
      Note: Receiving worker receipts
    - Path: repo://ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension/sources/03-orders.txt
      Note: Build order, frame counts and size study
ExternalSources: []
Summary: Gate commands for the x86-64 and AArch64 study.
LastUpdated: 2026-12-19T18:43:58.115474419-05:00
WhatFor: Schedule and review the native transfer and cost experiments.
WhenToUse: When reviewing the compiler, home, recovery tests or measurements.
---

# Reproducing the Courier experiments

The measured compiler and OS revision is `1c3002d738814d2960811395fa3bc8923a3e722b` above `c22d462`. Use the implementation branch including this ticket. If repeating on another implementation, set the revision in `gate/45-transfer.ts` to the actual compiler commit. It labels the program under test. The gate records each complete input tree separately.

From the repository root, link the ticket suites for this worktree. Leave the link out of any shared gate configuration.

```sh
t=ttmp/2026/12/19/CTK-OS-003--courier-as-an-optional-mid-extension
npm run -s gate -- link "$t/gate"
npm run -s gate -- test --base c22d462 --suites task/courier-capture --arch x64
```

The original capture was r11893 on uu. The checked-in `sources/01-uu.txt` is already the immutable input for replaying that run on bling. To use a new capture, replace the ID in the following command and save the filtered log in that file in a separate worktree. The bundle consists of the two committed histories including source text and image bytes, encoded by the Courier wire codec, gzipped and base64 encoded. It contains only the public example. Never use this transport for private guest data.

```sh
npm run -s gate -- log r11893 task/courier-capture@x64 --tail 60 |
  grep -E 'CAPTURE |SIZE |COURIER_BUNDLE |native on x64' > "$t/sources/01-uu.txt"
npm run -s gate -- test --base c22d462 --suites task/courier-restore --arch arm64
npm run -s gate -- test --base c22d462 --suites task/courier-orders --arch x64
npm run -s gate -- timing --label os003-courier-repeat
npm run -s gate -- unlink
```

The original destination job was r11898. Check the two RESTORE lines in `sources/02-bling.txt`. Compare each incarnation and image digest with its CAPTURE line. The source database was closed before the receiving job opened its own local copy of the same history. The first run finishes on generation 2. The second loses the response to request 4 and kills the worker. A new home retires that grant and generation 3 finishes. Each run checks for exactly the sequence 1 through 27 and the entire expected console.

The order and size study r11901 runs both compilations on the original input, then calls the CTK-OS-002 measurement script in check mode. It is independent of the two transfer jobs. The timing job uses the same script in time mode on uu. It measures native and WebAssembly guest calls and local stop costs. These figures do not include SQLite or inter-host transport.

For normal repository checks use the unlinked configuration with `npm run -s gate -- checkpoint --base c22d462`. The two workspace suites and type checks are in the shared configuration. The temporary jobs above are experiments.
