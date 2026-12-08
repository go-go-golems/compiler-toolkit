# The five gate changes that would have helped most (CTK-032-C)

Ranked by what they cost me on this ticket. "Prevents" names the entries in `various/gate-friction.md`; the estimate is
what I lost to the problem on this session (wall clock, requests, and — where it applies — the discipline it cost, which
is worse than the minutes).

---

## 1. A fetch must be able to create the data it names (scheduler `needsOf` / probe)

**Change.** In `tools/gate/src/catalogue.ts:82`, `needsOf` makes every **fetch** name a `data:` need, and
`tools/gate/src/remote.ts:515-525` refuses to schedule a demand when no host has a directory named like it — *before* any
fetch runs. A fetch's job is to create that directory. Either (a) map only explicit `data` entries to `data:` needs and
let a fetch name be a pin only (as `config-api.md` §4 and §8.5 both say it is), or (b) if a name has a fetch, treat the
need as satisfiable and let the fetch's failure be the job's failure; and in either case print, at submit,
`r###: data:foo is new: the fetch (spec-eh) creates it before the job`.

**Prevents.** Friction `03:40 A suite's data name must be the third-party directory name, or the job never runs`.

**Estimate.** ~40 minutes and two wasted request items (`r394`'s and `r406`'s `spec/eh-interp`), plus the workaround I
now owe a follow-up for: the exception-handling scripts sit inside the v1/v2 spec data's root (`<root>/eh`) and the
`spec` pin is a composite of two archives' sha256s, instead of the suite owning `wasm-spectest-eh-wazero-1.12.0`. Moving
it back is ~15 minutes of mechanical work (`ehDir()`, the suite's `fetch`, the pin) that exists only because of this bug.
This is the one item where the gate made a *correct* configuration unrunnable and the only way forward changed committed
data.

---

## 2. Failure detail through the CLI: `npm run gate -- log ID [--item ITEM]`

**Change.** A command that prints the last N lines of a job's log and the `error` field of each failing item of a
request, and verdict/`status` lines that name the log path of a failing item. The information exists in
`jobs/<id>/results.jsonl` and the record already prints the path (`"log /home/<host>/…/jobs/<id>/log"`); the CLI does not
show it.

**Prevents.** Friction `08:4x No way to read a failing item's detail through the gate, so I used ssh` — and the isolation
finding it earned. I read `server.log` (filtered to my request id, but still someone else's file) and looped over every
`jobs/*` directory to find mine; with `gate log r617` neither would have crossed my mind, because the answer would have
been one command away.

**Estimate.** ~15 minutes and five `ssh` round trips, plus the one finding in the review I agree with most and like least
(isolation: 15 commands outside my worktree, ticket and requests). This is the change that would have made me a
better-behaved user, not just a faster one.

---

## 3. `status` and `ledger` should say "allowed" and "fail", and point at `wait`

**Change.** In `tools/gate/src/render.ts:22-28`, print `fail (allowed): …` for a suite with `failuresAllowed`, or
`fail (min 5, got 3)` when the pass count is the gate; and end an `ACTIVE` line with
`(npm run gate -- wait r617)` so that the snapshot does not read like the verdict.

**Prevents.** Friction `08:4x status lists a demand as "fail" from allowed failures` and
`08:4x status is a snapshot, not a verdict`. Both cost me a wrong hypothesis (that my native-runtime change had broken
compiled Lua) and a wrong statement in a summary (`r617` "still running when the session ended" — it had ended), which is
the one thing in this report I would most like not to have written.

**Estimate.** ~25 minutes (five ssh reads to find the real error text, ~10 minutes of chasing the phantom regression) and
13 `status` calls with three `sleep` loops instead of one `wait`.

---

## 4. Document what a ticket's gate script can do, with a working example

**Change.** `tools/gate/docs/config-api.md` §8 ("Configuring a repository") should show, verbatim:

- a ticket script's import lines from `ttmp/YYYY/MM/DD/<ticket>/gate/`
  (`import { ALL, at, NODE } from '../../../../../../.gate.d/lib.ts'`, and the same depth for a pin from
  `apps/wasm/src/spec/data.ts` — that is six `../`, not five);
- that `.gate.d/` and its `.local` links load in *filename* order, so a script that changes an event (`g.event.replace`)
  must sort after `90-events.ts` — i.e. the brief's own suggested `45-name.ts` cannot add a take row, only a suite;
- one paragraph on `inputs`: an `own` list must cover everything the runner *imports* (for `apps/wasm` that is
  `p4/host/**` even if the board is never asked for), and leaving `inputs` out is the safe default.

**Prevents.** Friction `03:15 A ticket's own suite is not run by any event…` (the numbering half),
`05:28 A linked ticket script's relative imports…`, and `03:45 A suite's inputs are enforced by tracing…`.

**Estimate.** ~25 minutes total (15 for the event row and the rename 45 → 95, 5 for the import depth, ~5 for the `own`
glob) and one wasted request item (`r430`'s). Cheap to fix, and it is the part of this ticket I would hand the next agent
first.

---

## 5. A middle gear between "by hand" and "everything the event takes"

**Change.** A documented way for an agent to ask for **one suite, one arch, one host** and get the verdict, e.g.
`npm run gate -- test --base … --suites spec/eh-native --arch x64` *adding* to what the event takes (today `--suites`
only filters the plan, `plan` says so, and `--here` is what the brief tells agents not to use), with the usual queue
semantics.

**Prevents.** Nothing in the friction log directly — this is the friction I did not write down because I found it normal
at the time: 18 hand-run spec suites while developing the native backends, i.e. the "no bypass" score of 3. Each native
iteration was a ~10 s local build+run and a 6–10 minute gate turnaround; with a 2–3 minute single-suite request I would
have used the gate 15 times instead of the shell.

**Estimate.** 0 minutes of debugging, and most of the hand runs. It is the only way I can see to make the honest answer
("whole suites go through the gate") also the *practical* answer inside a four-hour session.

---

### Also worth a line in the docs (too small for a change of its own)

`config-api.md` §6 could say that `sentBy` and `runs` are documentation only, and that a `take` row for a suite a
`.local` file adds is the intended way to run it — I inferred both from reading `tools/gate/src/plan.ts`. It would have
saved the first half of the `03:15` entry.
