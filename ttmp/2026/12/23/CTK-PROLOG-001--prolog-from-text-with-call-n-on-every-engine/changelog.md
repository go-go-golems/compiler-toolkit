# Changelog

## 2026-12-23

- Initial workspace created

## 2026-12-24

- Design guide, prototype of P3 and twelve experiments
- The shared start for both parts, tested as a patch
- The design was corrected after a random program: `call/1`, `once/1` and `\+/1` convert their argument when they run (diary, Step 5)
- Part A: the RV32 engine (`ca775f4`), the reader (`a7ba096`), the writer (`00c9f08`), `prolog.open` with the terminal command (`d15a58e`), answers of machine code without a copy of all memory (`264b357`), and the conformance table with 90 of 210 rows before part B
- Part B: linking (`23e218d`), cuts in every position (`96de5f1`), `throw/1` (`68fdfef`), goals that are terms (`ab22f78`), the trace and random programs with goals (`8c6df7e`), measurements (`53902d1`)
- Both parts together (`20edba2`): the new reader reads the library, `prolog.library`, 114 of 210 rows of the conformance table
- Goals as terms on RV32: the arguments of a predicate behind the seventh go through memory (diary, Step 14)
- The timing run on uu: the seven programs are as fast as before within 1.2 percent, except tak in machine code (3.6 percent slower, cause unknown). Draft of the project report, with a study of what the random generator shows (diary, Step 15)

## 2026-12-24

Merged into main with the pull requests of CTK-LOGIC-002 (#141, #144, #146)
