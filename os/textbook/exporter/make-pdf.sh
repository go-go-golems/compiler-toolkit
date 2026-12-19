#!/bin/sh
# Rebuild the printed edition: the web book, the print document, then the two-pass PDF.
#   sh exporter/make-pdf.sh      → dist/print/book.pdf
# Then upload it as an asset of the artifact, put the url in work/pdf.json, run build.js and republish.
set -e
cd "$(dirname "$0")/.."
npm run build
node exporter/book-print.mjs
node exporter/pdf.mjs dist/print/print.html dist/print/manifest.json dist/print/book.pdf
pdfinfo dist/print/book.pdf | grep -E '^(Pages|File size):'
