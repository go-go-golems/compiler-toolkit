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
