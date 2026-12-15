;; The common registrar reads its own pathname from argv[2] via this driver.
;; Mode "review" retains the existing per-case bound and reference comparator.
(declaim (optimize (safety 3)))
(load (third sb-ext:*posix-argv*))
(assert (equal cl-test::*import-package-test-name* "ITP-1"))
