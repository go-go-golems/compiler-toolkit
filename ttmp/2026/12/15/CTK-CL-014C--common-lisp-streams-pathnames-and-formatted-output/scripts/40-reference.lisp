;; The shared registrar binds the upstream sandbox inside ctk-observe.
(declaim (optimize (safety 3)))
(assert (equal (fifth sb-ext:*posix-argv*) "sandbox"))
(load (third sb-ext:*posix-argv*))
