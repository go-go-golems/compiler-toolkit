# Tasks

The steps are described in Section 20 of the design guide.

## Design

- [x] Why native `tak` is slower since CTK-PROLOG-001
- [x] Defects of the trial and of the reference
- [x] Prototype of P7 and P4, with experiments in `scripts/`
- [x] Design guide
- [x] Review by the coordinator

## P7: garbage collection

- [x] 1 The heap test at returns: a defect of `main`
- [x] 2 Room for errors: the side area, full memory as `resource_error(memory)`
- [x] 3 The table of live words
- [x] 4 Marking alone, compared with the host's collector
- [x] 5 Moving, early reset, stress mode
- [x] 6 Limits, `want`, `$body` asks for room
- [ ] 7 Size and speed, README, diary

## P4: errors that a program can catch

- [ ] 8 `$copy`, `$fetch`, `throw/1` on the side area
- [ ] 9 `catch/3`
- [ ] 10 Errors of arithmetic
- [ ] 11 `findall/3`
- [ ] 12 Random generator, conformance table
- [ ] 13 Size and speed, planted mistakes on the finished code, README, number of tests in `.gate.d`, the parent ticket

## Decisions of the review, 2026-12-24

- [x] The frames of cold blocks: no special code in the app; the coordinator proposes a ticket for the backends. Why the present shrink-wrapping does not help is in the diary, step 6
- [x] The three mistakes of `logic/textbook/lib/05.js` are corrected here, in a commit of their own, with tests
- [x] Step 1 is a commit of this ticket; pull request 141 stays as it was verified
