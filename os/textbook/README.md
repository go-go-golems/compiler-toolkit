# Programmable Operating Systems

From the repository root, run `npm ci` and `npm run build -w os/textbook` with Node 24. Open `os/textbook/dist/index.html`. The same build emits `dist/book.json` and regenerates `lib/ctk.bundle.js` from [the compiler entry](tools/ctk-entry.ts). Rebuild after changes to the compiler or book before using any authoring tool.

## Editing the draft

Work from `os/textbook`. Read [STYLE.md](STYLE.md) and [plan.js](plan.js). Each published slug needs a chapter and an entry in [work/status.json](work/status.json). Keep its runnable code in lib and sketches, figure generators in figs, and executable claims in checks. The gate runs the plan and editorial checks and exercises chapter claims with toolkit checks off and on. Chapters 3 and 10 also read the sibling PatchOS implementation.

For print, install Playwright Chromium (`npx playwright install chromium`), Python packages `pypdf` and `reportlab`, and `pdfinfo` from Poppler. Run `npm run print` to create `dist/print/book.pdf`. The historical publication URL in work/original-pdf.json was local to the previous host. Only add work/pdf.json if a new PDF has a usable URL.

The original programmable-os-workspace.zip contributed book sources and the [authoring handbook](hb/text.md). The review and prompt files are historical records. Generated pages, compiler output, temporary experiments and downloaded sources under work are excluded.
