# Changelog

## 2026-12-24

- D1 and D2 are built. `strategies.delta` is the default. `withMid` and `open` give a database in linear memory that takes batches and grows. The host's `evaluate` is gone.
- The guide's Section 18 lists what the build changed, with times before and after.
- Design guide for D1 and D2 with a prototype and 12 experiment scripts. Decisions: the delta first in insert and round variants, four marks for each relation, indexes filled when rows become visible, the first evaluation as an update of empty relations, growth by copying the last version, and the words of `datalog.open` for the linear database.

## 2026-12-23

- Initial workspace created
