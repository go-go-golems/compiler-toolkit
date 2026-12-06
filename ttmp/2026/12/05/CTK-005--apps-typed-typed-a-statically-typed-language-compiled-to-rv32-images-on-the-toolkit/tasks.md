# Tasks

- [x] Survey the workbench's Typed compiler and the toolkit; write the port plan
- [x] Front end (tape writer) ported to TypeScript; tape and lifter onto the `typed` toolkit IR
- [x] Projects (multi-file, project.json, file map, positioned errors)
- [x] Evaluator (module.run with eval lambdas), memory images, case generation, `agrees`
- [x] Evaluator agrees with the workbench's evaluator on the corpus (reference fixtures)
- [x] `rv32` machine IR, selection (tk.lower; locals not SSA, as the workbench), register allocation, emission, encoding, image
- [x] Emulator (rv32-interp port), ilp32f host calls
- [x] r0 end to end on small projects: emulator equals evaluator
- [ ] Analyses: liveness, reaching, ranges, SSA view
- [ ] Passes of O2 and speed; pipelines
- [ ] sccp, pe, specialize, promote, webs, dfe, bcm by name
- [ ] Whole corpus, every pipeline, chess-search and Candela
- [ ] CLI: compile, print stages, listing, write the image, run
- [ ] README
