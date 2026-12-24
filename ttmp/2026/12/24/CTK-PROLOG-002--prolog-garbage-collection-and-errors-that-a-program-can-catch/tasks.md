# Tasks

The steps are described in Section 20 of the design guide.

## Design

- [x] Why native `tak` is slower since CTK-PROLOG-001
- [x] Defects of the trial and of the reference
- [x] Prototype of P7 and P4, with experiments in `scripts/`
- [x] Design guide
- [ ] Review by the coordinator

## P7: garbage collection

- [ ] 1 The heap test at returns: a defect of `main`
- [ ] 2 Room for errors: the side area, full memory as `resource_error(memory)`
- [ ] 3 The table of live words
- [ ] 4 Marking alone, compared with the host's collector
- [ ] 5 Moving, early reset, stress mode
- [ ] 6 Limits, `want`, `$body` asks for room
- [ ] 7 Size and speed, README, diary

## P4: errors that a program can catch

- [ ] 8 `$copy`, `$fetch`, `throw/1` on the side area
- [ ] 9 `catch/3`
- [ ] 10 Errors of arithmetic
- [ ] 11 `findall/3`
- [ ] 12 Random generator, conformance table
- [ ] 13 Size and speed, planted mistakes on the finished code, README, number of tests in `.gate.d`, the parent ticket

## Decisions that the review has to make

- [ ] A ticket for the backends: frames and saved registers for cold blocks (guide, Section 22)
- [ ] The three mistakes of `logic/textbook/lib/05.js` (guide, Section 17.2)
- [ ] Whether step 1 goes into the pull request of phase 1
