# Tasks

- [x] Split the toolkit's history out of compiler-workbench (`git subtree split --prefix=toolkit`, 16 commits)
- [x] Design doc and scripts moved in; README and guide stand alone
- [x] package.json as `@go-go-golems/compiler-toolkit` 0.1.0, MIT, `files`, `exports`, node >= 22
- [x] CI (node 22, 24) and the publish-npm workflow (trusted publishing)
- [x] `go-go-golems/compiler-toolkit` on GitHub, environment `npm-production`
- [x] Tag v0.1.0
- [x] Publish 0.1.0 to npm by hand (the user, 2026-12-05)
- [ ] Set the trusted publisher on npmjs (the user)
- [ ] gb-riscv32 (new repository) depends on the package
- [ ] compiler-workbench's `toolkit/`: depend on the package or remove it (the workbench's decision)
