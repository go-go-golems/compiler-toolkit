# Tasks

## Done

- [x] Read PR #140 and find what makes the laws hard to read
- [x] Prototype: two parsers, derived slopes, all four devices, the app's tests
- [x] Guide for implementers

## To decide

- [ ] Infix, Scheme or JavaScript syntax (guide, D2 and D3). Blocks phase 1
- [ ] Whether 2 to 12 % more operations per try are acceptable, perhaps after a timed run on uu
- [ ] Whether pages may bring devices of their own (phase 5)

## To build, after the decisions

- [ ] Phase 1: `src/laws.ts`, parser, checks and their tests
- [ ] Phase 2: `flowsOf`, tested against differences
- [ ] Phase 3: switch the four devices over and delete the hand-written laws
- [ ] Phase 4: fewer operations in the loop, if wanted
- [ ] Phase 5: devices from outside, if wanted
