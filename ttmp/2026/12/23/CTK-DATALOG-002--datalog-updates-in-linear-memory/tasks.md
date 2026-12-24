# Tasks

## Step 1: design

- [x] Baseline of the app's tests
- [x] Measure the strategies for D1, in the database and in linear memory
- [x] Prototype of D2: marks, functions, random batches, planted mistakes
- [x] Measure growth, and compare it with evaluating again
- [x] Measure when rows should enter the indexes
- [x] Type-check the interface and its callers
- [x] Write the guide, the diary and the index
- [x] Review by the coordinator, with an answer to the four questions in the guide's Section 15

## Step 2: implementation (after the review)

The numbers are those of the guide's Section 11, the tests those of Section 12.

- [x] 1. D1: `strategies.delta` as the default (T1, T2, T3), with a check of `apps/sqlite` and `apps/hm`
- [x] 2. One batch recorder in `batch.ts`
- [x] 3. The comparison in `test/linear.test.ts`, seen failing (T4)
- [x] 4. The module: marks, `advance`, `restore`, `update`, constants, room for each relation
- [x] 5. `open` and `LinearDatabase` (T5, T7, T8, T9)
- [x] 6. Growth and recovery (T6, T10)
- [x] 7. README, `examples/speed.ts` with new measurements, gate counts and fixtures (the fixtures did not change)
- [x] "Done when" of D1 and D2 checked, with the output in the diary (10 ms for 30 insertions: 44 of 45 runs on uu)

## Step 3: report

- [x] Draft of the project report in the vault, not committed there
- [ ] Review of the report by the coordinator, commit and push of the vault
