; The CTK-CL-004 register driver loads the second argument as its coverage loader.
; Keep that position. Ask for the same safety level as SIGNALS-ERROR's default.
(declaim (optimize (safety 3)))
(let ((sb-ext:*invoke-debugger-hook*
        (unless (equal (fourth sb-ext:*posix-argv*) "hook")
          sb-ext:*invoke-debugger-hook*)))
  (load (third sb-ext:*posix-argv*)))
