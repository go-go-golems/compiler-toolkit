# Tasks

## TODO
- [x] Analysis, design and implementation guide written (design-doc/01), evidence scripts 01-02 in scripts/, delivered to reMarkable <!-- t:8c2s -->
- [ ] Phase 1 (tools/bench): build --jobs N worker pool with per-unit build times; launch manifests; run --no-build builds nothing; --work respected everywhere (guide §10.5-10.6, §22) <!-- t:z6z3 -->
- [ ] Phase 2 (tools/bench): --compare NAME=DIR, workload-outer AB/BA interleaving, pairs[] in results, sign-test interval + decide(), --min-rounds/--max-rounds/--band/--first/--stop-if-slower, cells.jsonl, not-runnable cell kinds and exit status, run --list-items, estimate (guide §11-14, §17) <!-- t:nxiw -->
- [ ] Phase 3 (tools/gate): itemized timing (runner items, list), ItemRecord.measure through parse/storage/wait/dashboard, results fetched on wait, RequestView.items.running and the status line (guide §13, §18) <!-- t:nyqj -->
- [ ] Phase 4 (tools/gate): g.timing build field, build demands with at:timing needs and after, Demand.tree, gate timing --against REF (temp worktree, two uploads, {work}/{side}/{against} placeholders), new family in .gate.d/50-campaigns.ts, sim scenario timing-split (guide §10, §11.6) <!-- t:m4ae -->
- [ ] Phase 5 (tools/gate): estimate and timeout from the arguments (family estimate command), Demand.historyKey in perItem and the history update (guide §14) <!-- t:qa99 -->
- [ ] Phase 6 (uu, with the user's agreement): redeploy the server, run the memory-heavy recalibration as a timing request, set memoryHeavyBesideTiming, then a real --against comparison of the EH change; record numbers in the diary (guide §15, §22) <!-- t:elrb -->
- [ ] Phase 7: documentation (tools/bench/README, tools/uu/README, gate docs config-api §7, cli timing/status, scheduler.md, user guide §7.5/§10.5, AGENTS.md timed-run line) <!-- t:h96m -->
