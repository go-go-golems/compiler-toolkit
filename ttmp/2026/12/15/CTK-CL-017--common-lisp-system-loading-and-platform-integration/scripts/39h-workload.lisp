(in-package :cl-user)
;; The repeated work is entirely in Lisp in each engine. The short query
;; exercises one open, one callback and one close. The transaction program
;; commits the complete octet domain, then cancels and rolls back a sentinel.
(defun sqlite-work (transactions repetitions audit)
  (let ((rows 0) (nested 0) (commits 0) (aborts 0) (nulls 0) (empties 0)
        (characters 0) (octets 0) (digest 0))
    (dotimes (i repetitions)
      (ctk-sqlite:with-database (db)
        (when audit (sample-leases))
        (if transactions
            (progn
              (ctk-sqlite:exec db
                "begin;
                 create table items(id integer primary key, label text);
                 with recursive codes(n) as
                   (values(0) union all select n+1 from codes where n<255)
                 insert into items select n, case n when 0 then null when 1 then ''
                    else printf('%02x', n)||'水🙂' end from codes;
                 commit;")
              (incf commits)
              (assert
               (eq :stopped
                   (ctk-sqlite:exec db
                     "begin; insert into items values(256, 'temporary');
                      select id from items where id=256; commit;"
                     (lambda (row columns)
                       (incf rows)
                       (assert (equalp columns #("id")))
                       (assert (equal (aref row 0) "256"))
                       (ctk-sqlite:exec db
                         "select count(*) as n, sum(id) as total from items"
                         (lambda (totals labels)
                           (when audit (sample-leases))
                           (assert (equalp labels #("n" "total")))
                           (assert (equalp totals #("257" "32896")))
                           (incf rows)
                           (incf nested)
                           nil))
                       t))))
              (ctk-sqlite:exec db "rollback")
              (incf aborts)
              (ctk-sqlite:exec db
                "select id, label, length(cast(label as blob)) as size from items order by id"
                (lambda (row columns)
                  (let ((id (parse-integer (aref row 0))) (text (aref row 1)))
                    (when (zerop id) (assert (equalp columns #("id" "label" "size"))))
                    (incf rows)
                    (incf digest id)
                    (cond
                      ((zerop id) (assert (null text)) (incf nulls))
                      ((= id 1) (assert (equal text "")) (incf empties))
                      (t
                        (assert (= id (parse-integer text :end 2 :radix 16)))
                        (assert (equal (subseq text 2) "水🙂"))
                        (incf characters (length text))
                        (incf octets (parse-integer (aref row 2)))))
                    nil))))
            (ctk-sqlite:exec db "select 42 as answer, sqlite_version() as version"
              (lambda (row columns)
                (when audit (sample-leases))
                (assert (equalp columns #("answer" "version")))
                (assert (equal (aref row 1) "3.54.1"))
                (incf rows)
                (incf digest (parse-integer (aref row 0)))
                nil)))
        (when audit (sample-leases)))
      (when audit (sample-leases)))
    (values rows nested commits aborts nulls empties characters octets digest)))
