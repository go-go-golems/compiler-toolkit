# Gate friction summary — CTK-032-D

The changes to the gate (its behaviour, CLI, docs) or this repository's `.gate.d/` that would have helped most, each
with the friction-log entries it would have prevented and the time it would have saved. Ordered by what they would
have saved me.

## 1. Make a declared fetch runnable, or say exactly how to make it so

A fetch declared in `.gate.d/` is documented as data "jobs fetch into their tree themselves … every host has it"
(`tools/gate/src/hostd.ts`, `deploy.ts`), but the scheduler only schedules a demand when `$CTK_THIRD_PARTY/<fetch
name>` already exists on a host of the right architecture (`remote.ts`'s `has` probe; `data:spec` is exempt, which is
why the existing suites never hit it). Neither the user guide, the config API nor the CLI says a new fetch must be
seeded on the hosts first, or that the directory must be named after the fetch.

The cheapest fix that would have changed my session: make the error message carry the remedy —

```
gate: no x64 host has data:eh-spec: the fetch's data must exist at $CTK_THIRD_PARTY/eh-spec on uu
      (fetch it there once: node apps/wasm/src/spec/ehdata.ts, with the host's env; or declare it `data:`-only)
```

The right fix: a `npm run gate -- fetch NAME [--hosts …]` that runs the fetch's argv on each host the suites naming
it need, through the gate's own ssh machinery — or the executor running an unmet fetch once at job start, as its own
comment claims it may.

- **Prevents:** friction 04:20 (r929's error, ~20 minutes), and removes the incentive for 04:20b (the ssh seeding,
  ~15 minutes) that then caused 04:50 (r941's failing fetch draining both hosts, 2 minutes of shared host time plus
  ~10 minutes of my diagnosis). Total ~45 minutes and two shared-host incidents.

## 2. A failing fetch is a job error, not host infrastructure

r941's fetch failed (my bug: a wrong file count). `job.ts` counted it as an infrastructure failure; three attempts
per host tripped the "3 failures in a row" policy and paused uu and bling for two minutes each — for every requester
— over a failure that was deterministic, mine, and never going to succeed by retry. A fetch whose exit is 1 with a
message naming my script is a *job* error (the demand fails, the item is `error`, the host is healthy).

- **Prevents:** the host drain inside friction 04:50 (2 minutes × 2 hosts of other people's jobs, and the risk of
  the pattern repeating for the next agent whose fetch has a bug).

## 3. One documentation page: "Adding a suite with its own data"

Everything I got wrong in configuring the suite traces to three facts that live in code and not in docs:

- a ticket's gate script that wants to join an event's `take` must be numbered *after* the file declaring the event
  (`90-events.ts`), so a suite script lands in the 90s, not beside the other suite scripts in the 20s–40s (friction
  03:50);
- a linked ticket script cannot import `.gate.d/lib.ts` relatively (the link is loaded from a rewritten path), so
  its constants must be inlined (friction 03:40);
- `expect` is keyed by the runner's `key` — one records line per script, keyed by the suite word — and "a key with
  no record fails" names nothing about the key it looked for (friction 05:35, two requests).

A section in `tools/gate/docs/config-api.md` (§3 "A suite", or a new "A suite of your own: fetches, keys, event
takes") with a worked ticket-script example would have covered all three.

- **Prevents:** ~35 minutes (03:40 ~5, 03:50 ~1, 05:35's diagnosis ~25, plus one of the two requests r971/r985 ~4).
- **Also prevents, at the source:** the `no record (expected at least N passed)` message should print the key it
  looked for and the keys the records had (`no record with key "eh" for item eh/tag; records had keys: tag, throw,
  …`). That one line would have collapsed the r971+r985 diagnosis to a single request.

## 4. `ledger` (and a real `--verbose`) should carry what the job files hold

`ledger ID` gave me the item lines and nothing else; `--verbose` did nothing; the `outside`/`infra` details I
actually needed (r959's `read outside its inputs`, r941's `infra:` string) were in `end.json`/`state/lines` on the
server, reachable only over ssh. A `ledger ID --items` (every item line, including per-item `outside` reasons) and
an error for unknown flags would have kept the whole diagnosis inside the CLI, and would have removed the reason I
touched server state at all (friction 05:05b, ~10 minutes; 05:40 ~10).

- **Prevents:** ~20 minutes and two out-of-band reads.

## 5. This repository's `.gate.d/` should warn about the data a new suite needs

`02-data.ts` pins the spec fetch and `20-suites-wasm.ts` declares the suites; neither says that the data must exist
on the gate hosts under the fetch's name before the first request, or how it got there for `spec` (someone ran the
fetch on uu and bling before CTK-029 landed the suite). A two-line comment in `02-data.ts` ("a new fetch's data must
be present at `$CTK_THIRD_PARTY/<name>` on every host that runs a suite naming it; bring it there with the fetch's
script and the host's env") — or, better, the §1 fix — would have saved the next agent the discovery I paid for.

- **Prevents:** the discovery part of friction 04:20 (~10 of its 20 minutes).

## What none of these would have fixed

Three hours of gate-eligible runs done by hand, no checkpoints, and the unsupported "every existing suite" claim are
mine: the gate offered the right events and I did not use them. The summary file records them here so the next
implementer's brief can point at this ticket as the counter-example.
