# Changelog

## 2026-12-24

- D3 and D4 are built (commits 1587ecc to 5c7ed6f): `not`, `min(…)` and `max(…)` in the database, in linear memory, in updates and with questions. README, an example, 74 tests, 70 planted mistakes that all are noticed. `apps/sqlite` refuses both.
- A mistake of the design is fixed: a best value that is improved in place takes the origin of the better one. Before, linear memory refused some programs that end.

- Design guide for D3 and D4, with a prototype of both and 13 experiment scripts. Decisions: a group starts again behind its old rows (a fifth mark `base`), one word per row for its heir, integers as odd words, a check of the origins for programs that never end, dead rows left behind above 65,536, and whole relations in questions.
- Two mistakes in the prototype that random programs had not found, and a generator that finds planted ones (45 of 45).
- Initial workspace created
