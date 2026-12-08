# Gate friction log — CTK-032-D

## 03:40 A ticket gate script cannot import .gate.d/lib.ts by a relative path
- **Command:** `npm run gate -- link ttmp/.../gate` then `npm run gate -- plan test --base 203187b76a1b`
- **What happened:** `gate: .gate.d/45-eh-spec.local.ts: Cannot find module '.../ttmp/2026/12/08/CTK-032-D--.../lib.ts' imported from .../gate/45-eh-spec.ts`, and with `../../../../../.gate.d/lib.ts` the path became `ttmp/.gate.d/lib.ts` — the link loads the script from a rewritten location, so relative imports resolve against the wrong directory.
- **What I expected:** the config-api doc says a helper the scripts import may live beside them; for a linked ticket script, `../lib.ts` should reach the repository's `.gate.d/lib.ts` (as .gate.d's own scripts do).
- **Cost:** ~5 minutes; fixed by inlining the three constants (NODE, ALL, at) into the ticket's script.
- **Severity:** annoyed

## 03:50 `g.event.replace` fails when the ticket's script is numbered before the event table
- **Command:** `npm run gate -- plan test --base 203187b76a1b` with the ticket script named `45-eh-spec.ts`
- **What happened:** `gate: 45-eh-spec.local.ts: event test: replace of an event nobody declared` — the event table is `.gate.d/90-events.ts`, which loads after 45.
- **What I expected:** the config-api doc says "A later file sees what earlier ones declared" — it does not say that a script that wants to *replace* an event must be numbered after the file that declares it; a ticket adding a suite naturally numbers its file in the 40s, next to the other suite scripts, and then cannot join an event's take.
- **Cost:** one failed plan (~1 minute); fixed by renaming the ticket script to `95-eh-spec.ts` (after 90-events.ts).
- **Severity:** annoyed
## 04:20 A new `fetch` is refused until the data exists under the fetch's name on the hosts
- **Command:** `npm run gate -- test --base 203187b76a1b` (r929), then `ledger r929`
- **What happened:** `error spec/native-eh @x64 (no x64 host has data:eh-spec)` — the scheduler's `has` probe asks each host whether `$CTK_THIRD_PARTY/<fetch name>` exists, and a fetch whose data has never been fetched fails the whole demand. The existing `spec` fetch is exempt from the probe (`data:spec` is filtered out in remote.ts), which is why this never bit before.
- **What I expected:** a declared fetch to be runnable everywhere (the deployment says "the data jobs fetch into their tree themselves: every host has it"); instead the data must exist *before* the first request, at a path equal to the fetch's name, and neither the user guide nor the config API says so.
- **Cost:** one wasted request (r929: the eh suites errored); fixed by naming the data directory after the fetch (`eh-spec`) and running the fetch once on uu and bling over ssh.
- **Severity:** slowed

## 04:30 wast2json's JSON embeds the absolute source path, so per-host conversions differed
- **Command:** the fetch of `eh-spec` on the laptop, uu and bling; compared sha256s
- **What happened:** the `.wasm` and `.wast` files were identical, but every `.json` differed: wast2json writes `source_filename` as the *absolute path* of its input.
- **What I expected:** the same pinned inputs to convert to the same bytes on every host (my ehdata.ts comment claimed determinism).
- **Cost:** a comparison round across three hosts (~3 minutes); fixed by converting with a relative filename (cwd + plain name), which makes `source_filename` the same everywhere.
- **Severity:** slowed
## 04:50 The fetch's fast path is a file-count check, and wast2json's extra files broke it
- **Command:** `npm run gate -- test --base 203187b76a1b` (r941)
- **What happened:** every eh job errored: `ENOTEMPTY: directory not empty, rename '.../eh-spec.tmp-…' -> '.../eh-spec' (3 attempts)` — my per-script file counts were wrong (wast2json also emits the `.wat` text modules and my prepared `.wast` stayed behind), so the "extracted already" fast path never matched and the full fetch kept trying to rename onto the populated directory.
- **What I expected:** the fetch mechanism to tolerate a re-fetch over existing data (the existing data.ts's fast path says "remove X and fetch again" instead — that behavior is the better one, and my first version plowed through).
- **Cost:** one wasted request (r941); fixed with the exact 31-file check, the copy of data.ts's "remove and fetch again" message, and re-fetching the hosts.
- **Severity:** slowed
## 05:05 A suite's enforced job fails with a read the 20-suites' inputs already allow
- **Command:** `npm run gate -- test --base 203187b76a1b` (r959)
- **What happened:** every eh item failed with `read outside its inputs: apps/wasm/p4/host/serial.ts` — the spec runner imports the P4 board's host side (for `--rv32-board`), which the committed spec suites declare in their inputs (`own: ['package.json', 'src/**', 'p4/host/**']`) but my new suite's declaration dropped.
- **What I expected:** nothing — the failure message is exact and helpful; this one is on me. Recorded because the inputs rule (declaration completeness) is easy to get wrong when copying a suite's shape by memory.
- **Cost:** one request (r959, which otherwise ran everything: 795 passed).
- **Severity:** slowed
## 05:35 `expect` is keyed by the runner key, not by script
- **Command:** `npm run gate -- wait r971` / `r985`
- **What happened:** `spec/native-eh/tag on uu: no record (expected at least 6 passed)` although the suite itself reported `eh 98 (2 skipped)` — my `expect` used the script names as keys, but a record's key is the runner's `key` (the committed spec runners key by the suite word: `v1`, `v2`), and "a key with no record fails" (config-api §3).
- **What I expected:** per-script expectations; the doc says "by runner key", which is unambiguous once you know what a runner key is — but neither doc shows the records' shape next to it (it is in apps/wasm/src/spec/main.ts's comment: "GATED_RESULTS gets one line per script, keyed by its suite").
- **Cost:** two requests (r971, r985) — r971 also caught the default-suites regression (`main.ts` ran `eh` in every spec suite). Fixed: expect `{ eh: at(98) }`, and the default spec suites stay v1 and v2.
- **Severity:** slowed
