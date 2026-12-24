# Tasks

## Step 1: design

- [x] Look for defects in the trials of D3 and D4
- [x] Prototype of both packages: database, linear memory, questions
- [x] Compare it with the textbook's evaluator, new databases and a naive evaluation, on random programs
- [x] Planted mistakes, and a generator that notices them
- [x] Measure restarts, best values, dead rows and the check for endless programs
- [x] Check programs without the new features, and the other two apps
- [x] Write the guide, the diary and the index
- [x] Review by the coordinator, with an answer to the four questions in the guide's Section 21

## Step 2: implementation (after the review)

The numbers are those of the guide's Section 18, the tests those of Section 19.

- [x] 1. The comparison: random programs and `test/reference.ts` (T2)
- [x] 2. D3, the compiler (T1)
- [x] 3. D3, the database
- [x] 4. D3, questions (T10)
- [x] 5. D3, linear memory (T4, T5)
- [x] 6. D4, the compiler and words (T1, T8, T12)
- [x] 7. D4, the database (T6, T7, T9)
- [x] 8. D4, linear memory (T3, T6, T7, T8, T11, T14 to T17)
- [x] 9. `apps/sqlite` refuses both features (T13)
- [x] 10. README, example, gate counts and fixtures
- [x] The mistakes planted again in the finished code
- [x] Everything that the README and the guide cite measured again, and the guide corrected
- [x] Review of the code by the coordinator
- [x] "Done when" of D3 and D4 checked, with the output in the diary

## Step 3: after the review

- [x] Programs without the new features are not slower than in phase 1, measured on uu
- [x] The times in the README and the guide come from uu
- [x] Random graphs with hundreds of rounds, in relations that take turns, in `npm test` and `npm run fuzz`
- [x] The affected mistakes planted again
- [x] The report for the vault written
- [ ] The report reviewed by the coordinator, committed and pushed in the vault
