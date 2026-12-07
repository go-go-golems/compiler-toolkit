# Tasks

## TODO
- [ ] 1: tk.instrument (before/after/skip, scoped), hooked into pass, rules, lowering and module application; guide section; types tests; QuickJS check
- [ ] 2: built-in instruments: trace, time, verify, skip, only, fuel
- [ ] 3: optimizeMid as toolkit passes (same order and output); a provenance test that names inline/gvn/licm (fails today: all "user")
- [ ] 4: ctk-c's lowering under its name; CTK_OPT_SKIP/CTK_OPT_FUNCS through instruments; --time-passes, --verify-each
- [ ] 5: the backends' stages under their names
- [ ] 6: the workbench's tracing on tk.instruments.trace; delete the observe options and OptOptions.skip/functions
- [ ] 7: check Typed, Q1, Tix: do their passes run as toolkit passes?
- [ ] 8: gate (one run; it selects nearly everything), output identical on the spec suites and C corpora, kernel timing reported
