# Tasks

## TODO
- [x] 1. B1: a branch's own fetch runs: needsOf returns only data entries; drop the data:spec exception; submit note names the fetch; config-api §8.5 (design-doc/01 §4.1) <!-- t:y8p0 -->
- [x] 2. C1: npm run gate -- log ID [SUITE[@ARCH]] [--tail N] [--item ITEM] through an executor tail op; ledger lists failures first with job ids; failing wait points at log; user guide §5.3/§11 (§5.1) <!-- t:68ao -->
- [x] 3. C2: supersession note at submit; --no-supersede; note on the requester's other active requests of the event; docs in cli.md and user guide §7.3 (§5.2) <!-- t:d0wi -->
- [x] 4. D1: config-api §8 "A suite of your own" with a tested 95-numbered example; config.ts:279 and load.ts import errors that name the cause (§6.1) <!-- t:qrwo -->
- [x] 5. R1: AGENTS.md:76-77 example to 95-name.ts; 90-events.ts header line; interim 02-data.ts note until B1 (§7.1) <!-- t:5pl1 -->
- [x] 6. B2: JobEnd kind 'setup' for a failing fetch: demand error, no retry, no drain streak; fetch contract in config-api §8.5 (§4.2) <!-- t:njjs -->
- [x] 7. B3: records return the submitted suite; wait/status/ledger judge by it; wait --as-configured (§4.3) <!-- t:f00a -->
- [x] 8. C3: status marks allowed failures as known failures; explain on an ended request points at status (§5.3) <!-- t:w9op -->
- [x] 9. C4: --also SUITE adds suites to the event's plan without filtering; refused at pr/integrate (§5.4) <!-- t:3zca -->
- [x] 10. C5: wait/status/explain/ledger/cancel/hosts/log reject unknown options with exit 2 (§5.5) <!-- t:w4gg -->
- [x] 11. C6: no record names the key and the keys the records have (§5.6) <!-- t:samp -->
- [x] 12. C7: status of an active request and explain point at wait (§5.7) <!-- t:d4gi -->
- [x] 13. D2: user guide "Which event, when" and the quick-unit-test boundary (§6.2) <!-- t:tic2 -->
- [x] 14. B4: serverCode on every request; warn on mismatch at test/checkpoint, refuse at pr/integrate when tools/gate changed; server up copies nothing under a running server; user guide §7.2 (§4.4) <!-- t:bkd7 -->
- [x] 15. B5: RequestSpec.source (head, dirty, branch, worktree) in the server log and status (§4.5) <!-- t:gql1 -->
- [x] 16. C8: status without ids shows the caller's requester; status --all (§5.8) <!-- t:rqg1 -->
- [x] 17. C9: explain's cores estimate names headroom and jobs past their estimates (§5.9) <!-- t:n64l -->
- [x] 18. C10: link DIR skips links that already point to the same file (§5.10) <!-- t:rz8t -->
- [ ] Design questions §8.1-8.2 (job directories, visibility of others' work): not decided; the round runs without (recommendations in §8.1, §8.2) <!-- t:a1lk -->
- [x] 0. D0: how a configuration is composed: #gate/* subpath imports; g.join(event, take) applied after the last file; numbers only order same-name definitions; config/plan show a join's file; docs (config-api, README); this repo's .gate.d on #gate/* (design-doc/01 §6.0) <!-- t:26ka -->
- [x] §8.3 decided by the user (the cancel guard, in CTK-033): cancel sends who asks; another requester's request from another worktree needs --force; every cancel logged (§8.3 As built) <!-- t:ic6c -->
