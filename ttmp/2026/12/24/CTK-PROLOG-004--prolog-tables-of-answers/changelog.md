# Changelog

## 2026-12-24

- Initial workspace created
- Design guide (a26e130), corrected after the review: a table can stop leading while it hands out rows (913fca8)
- `reset/3` and `shift/1` (c7231a3); numbers for variables and the hash of a term (398379e)
- Tables of answers: the directive, groups, errors, refusals, `abolish_all_tables/0` (b38e112). The evaluation runs on a copy of the question
- Merge of `ctk/logic-phase-2` (cff9fbd); README, test counts, planted mistakes (9d94516); the check of the store knows programs without names (dc721a5)
- Times on uu, r12481: programs without tables 0.970 to 1.029 of before; tables beside `apps/datalog` in Section 7.2 of the guide
- After the review: the rest of a goal keeps its cut as a row, in a question and in a waiting goal; `call/1` and `call/N` do not take the constant for a cut for a name (7e65759)

## 2026-12-24

Merged into main with the pull requests of CTK-LOGIC-002 (#141, #144, #146)
