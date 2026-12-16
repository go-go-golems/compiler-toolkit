# Coordinator notes (keep current)
Artifact: slug 3819631f-65bf-4648-93ff-f163e41da3c9, url https://claude.ai/artifact/7vnewsyX3gXfurt4bXheNt
Published versions: 1797386231-b9a5 (P+1 draft), 1797387326-ee5a (P+1 reviewed)
Agents:
- R1 newcomer Preface+Ch1: a166aa417780b88fb -> review/01-newcomer.md
- W0 Ch3: a968ea8fceeb0b3e2
- W1 Ch4-5: ab70d30c3e1136167
- W2 Ch6-7: a8413435e686ad2ec
- W3 Ch8-10: a1818c6d53ce1f68a
- W4 Ch11-13: a77dda2f6a4539321
- W5 Ch14-15: a4d137be560554020
- W6 Ch16-18: a83b99d8ff4874159
- W7 Ch19-20: a36c06f7d4b4a52ae
- W8 Ch21-23: a9f59c82e510d52c2
Plan: Ch2 by coordinator. Part reviews: I (P,1 done-ish; 2,3 next), II (4-10), III (11-15), IV (16-20), V (21-23).
After each writer lands: node harness/check.js; node checks/*.js; node build.js; node harness/shoot.mjs <chs>; publish.
- 1797387598-6534: + Ch2 draft (coordinator). checks/02-bench.js ok; shoot 0 problems.
- build now publishes only chapters in work/status.json (draft | reviewed).
- 1797389413-8ffe: + Ch3, 4, 8, 11, 14, 16, 19, 21 drafts. 1797389516-d322: + Ch15 draft.
- W0 (Ch3) done; W5 (Ch14-15) done — W5 expects the Part III review report to revise (resume via SendMessage).
- R2 newcomer Part I Ch2-3: ab41e046db2e15d64 -> review/02-03-newcomer.md
- Early-chapter forward pointers added for bounds checks, SFI, guard pages, scheduling policies, time slice, extensions; preface reworded (extension, channels).
- W1 (4-5), W7 (19-20), W8 (21-23) done. 1797390251-88e3: + Ch5, 20, 22, 23 drafts.
- eBPF moved to Ch2 glossary (bold in §2.2); W4 told to drop it and narrow 'join'. Ch3 revocation pointer added.
- harness/review-prep.js renders figs + sketch frames per chapter; review/make-brief.py PART "slugs" "earlier" -> review/partX-brief.txt
- R5 newcomer Part V: aba339551251826b1 -> review/partV-newcomer.md
- Waiting: W2 (6-7), W3 (8-10), W4 (11-13), W6 (16-18). Reviews pending: II, III, IV.
- After a part review: resume the part's writer(s) with SendMessage (report path), they write notes + revise; recheck; status reviewed; publish.
- ALL WRITERS DONE (W2 6-7, W3 8-10, W4 11-13, W6 16-18 landed). 1797390922-ed05: +6,7,9,10. 1797391246-13cf: all 24 chapters; Ch2 reviewed (review/02-notes.md).
- checks/23-frontiers.js fails by design now that lib/os7.js exists: W8 must add the OS-7 adapter during its Part V revision.
- W0 resumed to revise Ch3 from review/02-03-newcomer.md.
- Reviewers running: IIa a8bf48e1ebfa2409c (4-7), IIb a0b64db3d1c6339c7 (8-10), IIIa aefdcf4910ec78304 (11-13), IIIb a935721f5f66c49cb (14-15), IVa a846272476bad8d3a (16-18), IVb a2dd76bd440426a0d (19-20), V aba339551251826b1 (21-23).
- Writer -> chapters for revisions: W0 3; W1 4-5; W2 6-7; W3 8-10; W4 11-13; W5 14-15; W6 16-18; W7 19-20; W8 21-23.
- 1797391859-40a9: Part I fully reviewed (Ch3 revised by W0, review/03-notes.md). W8 resumed with Part V report + OS-7 adapter task.
- All 7 part reviews in. Writers W1..W7 resumed with their reports (W8 already revising Part V).
- 1797393687-4efd: WHOLE BOOK reviewed and revised (all 24 chapters 'reviewed'). All checks ok, whole-book check 0/0, shoot 0 problems.
- Integration edits by coordinator: fuel bold in §1.7 + glossary; skipped-end rule in §1.6; data segment bold in §2.6; Ch7 states page-fault copies extend Ch3's bytes copied; jitterbug card merged into jitterbug20.
- Open: Ipanema author list (Ch6 card) from memory, unconfirmed; several chapters ~41-44k chars incl. tables (Ch1, 4, 6, 7, 16, 21).
- PDF export: exporter/ (print-css.mjs, print-html.mjs, book-print.mjs, pdf.mjs, stamp.py, export-button.js, make-pdf.sh),
  adapted from the user's "PDF exporter for a web book". 410 pages, 7.3 MB, Letter. Asset /_blob/6ad4e965576195a8e4d743e21fa73274
  (work/pdf.json). Capabilities declared: downloads, assets. 1797419053-b002: reader with PDF button.
