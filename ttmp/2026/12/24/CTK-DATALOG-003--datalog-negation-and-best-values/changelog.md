# Changelog

## 2026-12-24

- The database builds one text key for a new row, not seven. Programs without the new features had become 6 to 17% slower than in phase 1, and are now 9 to 33% faster than there. All distances between 400 nodes: 13.1 s before, 4.8 s now.
- Random graphs that improve for hundreds of rounds, beside Bellman and Ford's algorithm. 75 tests.
- All times in the README and the guide come from uu.
- The 21 mistakes that concern the changed files, origins and pauses planted again: all are noticed. The report for the vault is written.
- D3 and D4 are built (commits 1587ecc to 5c7ed6f): `not`, `min(…)` and `max(…)` in the database, in linear memory, in updates and with questions. README, an example, 74 tests, 70 planted mistakes that all are noticed. `apps/sqlite` refuses both.
- A mistake of the design is fixed: a best value that is improved in place takes the origin of the better one. Before, linear memory refused some programs that end.

- Design guide for D3 and D4, with a prototype of both and 13 experiment scripts. Decisions: a group starts again behind its old rows (a fifth mark `base`), one word per row for its heir, integers as odd words, a check of the origins for programs that never end, dead rows left behind above 65,536, and whole relations in questions.
- Two mistakes in the prototype that random programs had not found, and a generator that finds planted ones (45 of 45).
- Initial workspace created

## 2026-12-24

Merged into main with the pull requests of CTK-LOGIC-002 (#141, #144, #146)
