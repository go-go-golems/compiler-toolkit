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

## 03:40 A suite's data name must be the third-party *directory* name, or the job never runs

- **Command:** `npm run gate -- test --base 203187b76a1b` (request `r394`)
- **What happened:** the item ended `spec/eh-interp @x64: error (no x64 host has data:spec-eh)`.
  `tools/gate/docs/config-api.md` §4 says `fetch`: "each name is also a data pin of its fingerprint" and `data`: "paths
  under the host's third-party directory it reads". Nothing says a *fetch* name becomes a `data:` **need** the server
  asks the host for as a directory name (`tools/gate/src/catalogue.ts:82` `needsOf`, `remote.ts:519`), nor that
  `data:spec` is special-cased (`remote.ts:517`), so a new name has to be spelled exactly like the directory the fetch
  extracts into.
- **What I expected:** a fetch name is a pin name; the directory it extracts into is the fetch command's business.
- **Cost:** one wasted item of one request (r394's `spec/eh-interp`), and a resubmission (r406). I renamed the fetch
  and the pin to `wasm-spectest-eh-wazero-1.12.0`, the directory the extraction makes.
- **Severity:** slowed
