(in-package #:receipt-wire)
(eval-when (:compile-toplevel :load-toplevel) (note :codec))
(define-layout (invoice "16") (priority "3") (cents "24"))
