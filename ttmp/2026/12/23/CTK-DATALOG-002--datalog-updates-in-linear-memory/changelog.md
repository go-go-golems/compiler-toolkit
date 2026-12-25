# Changelog

## 2026-12-24

- Draft of the project report for the vault, with new runs on the merged code (`sources/22` to `27`) and the times from uu in the guide's Section 18. An update costs its matches, which can be many without a new row; the guide said "what it adds".
- D1 and D2 are built. `strategies.delta` is the default. `withMid` and `open` give a database in linear memory that takes batches and grows. The host's `evaluate` is gone.
- The guide's Section 18 lists what the build changed, with times before and after.
- Design guide for D1 and D2 with a prototype and 12 experiment scripts. Decisions: the delta first in insert and round variants, four marks for each relation, indexes filled when rows become visible, the first evaluation as an update of empty relations, growth by copying the last version, and the words of `datalog.open` for the linear database.

## 2026-12-23

- Initial workspace created

## 2026-12-24

Merged into main with the pull requests of CTK-LOGIC-002 (#141, #144, #146)
