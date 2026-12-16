;;; Compute the reference names for exactly the alphabetic-trait generator
;;; inputs in reader/set-syntax-from-char.lsp. No archived program executes.
(loop for c across "\\|!\"#$%&'()*,;<=>?@[]^_`~{}+-/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
      do (let ((name (char-name c)))
           (assert (eql c (name-char name)))
           (format t "NAME~C~D~C~A~%" #\Tab (char-code c) #\Tab name)))
