# Tasks

## TODO

- [x] An IR for SQLite's bytecode, with a checker and a model in JavaScript
- [x] Datalog rules to loops over cursors, and those to bytecode that SQLite prepares
- [x] SQLite's own plans read back into the IR, and improved
- [x] Compile while the statement runs, with storage chosen from the IR and the number of values
- [x] Random rules and random SQL, compared in every way that works; break the code on purpose
- [x] Gate suite, fetch, workflow step, catalog entries, handout
- [ ] Run `npm run -s sqlite:fetch -w apps/sqlite` where sqlite.org can be reached: here the pinned archive could not be downloaded (see the diary, step 2)
- [ ] The narrowed checkpoint on uu and bling, with the suites that the plan names

## Later

- [ ] Read `Count`, `Last`, `IfNot` and the sorter's operations
- [ ] Decide when compiling is worth it. Today the caller decides
- [ ] Comparisons and negation in rules
- [ ] Sets and lists that start again inside a loop, in compiled code
