# SICP chapter source

[Structure and Interpretation of Computer Programs, second edition](https://mitp-content-server.mit.edu/books/content/sectbyfn/books_pres_0/6515/sicp.zip/index.html), Harold Abelson and Gerald Jay Sussman with Julie Sussman, MIT Press. The publisher identifies the book as [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). These five unmodified [chapter files](https://mitp-content-server.mit.edu/books/content/sectbyfn/books_pres_0/6515/sicp.zip/code/index.html) and extracted Scheme excerpts retain that attribution and license. The publisher serves plain Scheme with an .html suffix. SHA256SUMS records the downloaded bytes on 2026-12-13.

Reproduce from this directory.

```sh
for chapter in 1 2 3 4 5; do
  curl -fsSLO "https://mitp-content-server.mit.edu/books/content/sectbyfn/books_pres_0/6515/sicp.zip/code/ch$chapter.scm.html"
done
sha256sum -c SHA256SUMS
```

The test driver supplies its own invocation and, where necessary, the textbook convention for nil. The chapter files remain unchanged.
