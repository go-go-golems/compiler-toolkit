# Tasks

- [x] Survey the workbench's Typed compiler and the toolkit; write the port plan
- [ ] Front end (tape writer) ported to TypeScript; tape and lifter onto the `typed` toolkit IR
- [ ] Projects (multi-file, project.json, file map, positioned errors)
- [ ] Evaluator (module.run with eval lambdas), memory images, case generation, `agrees`
- [ ] Evaluator agrees with the workbench's evaluator on the corpus (reference fixtures)
- [ ] `rv32` machine IR, selection (tk.lower with SSA), register allocation, emission, encoding, image
- [ ] Emulator (rv32-interp port), ilp32f host calls
- [ ] r0 end to end on small projects: emulator equals evaluator
- [ ] Analyses: liveness, reaching, ranges, SSA view
- [ ] Passes of O2 and speed; pipelines
- [ ] sccp, pe, specialize, promote, webs, dfe, bcm by name
- [ ] Whole corpus, every pipeline, chess-search and Candela
- [ ] CLI: compile, print stages, listing, write the image, run
- [ ] README
