# Changelog

## 2026-12-24

- Initial workspace created
- Prototype, measurements and design guide of D5. The implementation begins while the guide is reviewed.
- The design is accepted, with 0.6 as the default limit. D5 is built in `apps/datalog` (082bb91): repairs, the option `repair`, the report, and negated relations that lose rows as insertions.
- Final round: 83 tests in both modes, a minute of random programs without a difference, 18 of 18 planted mistakes noticed, times before and after on uu. Batches that remove half of all facts or more got slower.

## 2026-12-24

Merged into main with the pull requests of CTK-LOGIC-002 (#141, #144, #146)
