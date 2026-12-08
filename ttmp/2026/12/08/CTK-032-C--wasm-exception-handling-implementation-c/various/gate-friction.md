# Gate friction log — CTK-032-C

One entry per problem, written when it happened.

## 03:15 A ticket's own suite is not run by any event, and the docs do not say what to do about it

- **Command:** `npm run gate -- plan test --base 203187b76a1b` after
  `npm run gate -- link ttmp/2026/12/08/CTK-032-C--*/gate` with a suite `spec/eh-interp` in that file.
- **What happened:** the plan listed the 11 demands of the event and not my suite. `tools/gate/docs/config-api.md` §8
  ("Configuring a repository") says a ticket's gate files are for "a suite your branch adds", and §4 says nothing about
  how an added suite gets taken by an event; §6 (`g.event`) says a `.local` file may `replace` an event declared
  earlier. `45-…local.ts` loads *before* `90-events.ts`, so `event.replace` from a numbered 45 file fails
  (`not declared`), and the numbering that works (95) is not documented anywhere I found.
- **What I expected:** either the event table takes suites a `.local` file adds ("own" when their workspace changed),
  or the docs say to number the ticket file after `90-events.ts` and add a take row.
- **Cost:** ~15 minutes, two `plan` runs. I renamed the file to `95-eh-spec.ts` and added a take row for `test` and
  `checkpoint` with `g.event.replace`.
- **Severity:** slowed

## 03:45 A suite's inputs are enforced by tracing, and a trimmed `own` glob kills the job

- **Command:** `npm run gate -- test --base 203187b76a1b` (request `r430`, item `spec/eh-interp`)
- **What happened:** the job died with
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '…/enforce/apps/wasm/p4/host/serial.ts' imported from
  …/src/spec/rv32board.ts` and `#gate read outside its inputs: apps/wasm/p4/host/serial.ts`, because I copied
  `20-suites-wasm.ts`'s suite but shortened `inputs.own` to `['package.json', 'src/**']`. `config-api.md` §4 says
  "`inputs` absent means all of each workspace in `workspaces` and the defaults of §4" — so the *safe* thing is to
  leave `inputs` out, and the docs do not warn that trimming it means the enforced copy is missing files.
- **What I expected:** a hint in §4's table that a short `own` list must still cover what the runner imports, or that
  omitting `inputs` is the default worth copying.
- **Cost:** one request's item (r430, ~40 s from listing to the error) and its log-reading.
- **Severity:** slowed

## 03:40 A suite's data name must be the third-party *directory* name, or the job never runs

- **Command:** `npm run gate -- test --base 203187b76a1b` (request `r394`)
- **What happened:** the item ended `spec/eh-interp @x64: error (no x64 host has data:spec-eh)`.
  `tools/gate/docs/config-api.md` §4 says `fetch`: "each name is also a data pin of its fingerprint" and `data`: "paths
  under the host's third-party directory it reads". Nothing says a *fetch* name becomes a `data:` **need** the server
  asks the host for as a directory name (`tools/gate/src/catalogue.ts:82` `needsOf`, `remote.ts:519`), nor that
  `data:spec` is special-cased (`remote.ts:517`), so a new name has to be spelled exactly like the directory the fetch
  extracts into.
- **What I expected:** a fetch name is a pin name; the directory it extracts into is the fetch command's business.
- **Cost:** one wasted item of one request (r394's `spec/eh-interp`), and a resubmission (r406), which failed the same
  way for the same reason: the probe runs at submit and nothing in my request would ever fetch a name the host does not
  have yet, so a *new* data set can never start (r406's item, `error (no x64 host has data:…1.12.0)`). The workaround:
  extract the EH scripts under the spec data's root as `eh/`, fetched by the existing `spec` fetch, and pin `spec` as
  both archives' sha256s. That needs the pin naming a directory that is *already* on the hosts, which is not something
  a suite can arrange on its own.
- **Severity:** blocked (for a suite with data of its own; two requests)

## 08:4x `status` lists a demand as "fail" from allowed failures, with nothing that says so

- **Command:** `npm run gate -- status r617` (the checkpoint)
- **What happened:** three lines like `realworld/lua engine=native @x64: fail: lua/ref/lua/hello, … and 26 more` and
  `corpus/torture engine=native @x64: fail: … and 122 more`. The suites declare
  `failuresAllowed: "… the pass counts are the gate"` (`.gate.d/36-suites-realworld.ts:86`,
  `.gate.d/30-suites-c.ts:54`), and the failures are pre-existing known gaps (a clang reference build's tag section,
  ctk-c's unsupported nested functions). Nothing in the line says the failures are allowed or whether the demand failed
  for *min*; `status` and `ledger` read alike, and I went looking for a regression in the native runtime that was not
  there.
- **What I expected:** `status` to say `fail (allowed): …` or to print only the demands that fail the gate, or the pass
  count against its minimum.
- **Cost:** about 15 minutes of ssh into uu reading the job logs (`jobs/<id>/results.jsonl`) to see the error texts, at
  the end of the session, and a wrong first hypothesis (my native backend change) that I had to discard.
- **Severity:** slowed
