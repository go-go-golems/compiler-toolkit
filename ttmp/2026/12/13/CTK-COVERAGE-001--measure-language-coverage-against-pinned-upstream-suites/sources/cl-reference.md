# Common Lisp source forms and their ANSI test IDs

Each link resolves through the local HyperSpec symbol index. See [reference setup](SPECS.md) to restore the distribution. The [per-name inventory](../../CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/sources/inventory.tsv) supplies verification status. [The compiler](../../../../../../apps/common-lisp/README.md) defines the supported subset.

This is a **syntactic index** of the bodies that passed the independent comparison. The registration walk collects distinct Common Lisp symbols at the heads of lists, stopping at quoted data. An expression can have many heads. A branch may never execute, and a binding list can resemble a call. The index excludes helper definitions outside the test body. A dash indicates a gap in this selection, even if a local workspace test exercises the operation. These counts cannot be added to estimate language conformance.

The [local list fixtures](../../../../../../apps/common-lisp/test/lists.test.ts) cover all 32 gaps in this snapshot. A four-level binary tree assigns a unique leaf to each of the 16 remaining composed selectors. A ten-element list checks `FIRST` through `TENTH`. The `delta` fixture uses `DEFPARAMETER`, `DEFUN`, `-`, `1-`, `INTEGERP` and `NUMBERP`. The fixtures run on Mid and Wasm and do not increase the upstream count.

Start with `VALUES` for the result convention, `LET` and `LET*` for binding visibility, then `CATCH`, `THROW` and `UNWIND-PROTECT` for nonlocal exits. Follow each test name to its source file in the inventory. Compare the complete sequence of values, including zero values. A helper-assisted case uses a specialized harness definition and stays in its own column.

Of 97 source forms, 65 have a head in the 249 matched bodies.

| Form | Verified original | Matched with specialized helper |
| --- | --- | --- |
| [`+`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_pl.htm) | `LET*.12`, `PLUS.1`, `PLUS.ORDER.1`, `PLUS.ORDER.2`, `PROG2.6` | — |
| [`-`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a__.htm) | — | — |
| [`1+`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_1pl_1_.htm) | `LET*.12`, `PROG2.6` | `EQL.2` |
| [`1-`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_1pl_1_.htm) | — | — |
| [`=`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_eq_sle.htm) | `=.ORDER.1`, `IF.ORDER.1` | — |
| [`AND`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_and.htm) | `AND.1`, `AND.2`, `AND.3`, `AND.4`, `AND.5`, `AND.6`, `AND.7`, `AND.8`, `AND.9`, `AND.ORDER.1`, `AND.ORDER.2` | `CONS-EQ-EQUAL` |
| [`APPEND`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_append.htm) | `APPEND.1`, `APPEND.2`, `APPEND.4`, `APPEND.5`, `APPEND.7`, `APPEND.ORDER.1`, `APPEND.ORDER.2` | — |
| [`ATOM`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_atom.htm) | `ATOM.ORDER.1` | — |
| [`BLOCK`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_block.htm) | `BLOCK.1`, `BLOCK.2`, `BLOCK.4`, `BLOCK.6`, `BLOCK.7`, `BLOCK.8`, `BLOCK.9`, `MULTIPLE-VALUE-PROG1.9`, `RETURN-FROM.1`, `RETURN-FROM.2`, `RETURN.1`, `RETURN.2`, `UNWIND-PROTECT.11` | — |
| [`CAAAAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CAAADR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CAAAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.29` | — |
| [`CAADAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CAADDR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CAADR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.33` | — |
| [`CAAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.25` | — |
| [`CADAAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CADADR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CADAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.31` | — |
| [`CADDAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CADDDR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CADDR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.34` | — |
| [`CADR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.27` | — |
| [`CAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CAR-NIL`, `CAR.1`, `CAR.ORDER.1`, `CONS.23`, `NIL.4` | — |
| [`CATCH`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_catch.htm) | `CATCH.1`, `CATCH.11`, `CATCH.2`, `CATCH.3`, `CATCH.4`, `CATCH.5`, `CATCH.7`, `CATCH.8` | — |
| [`CDAAAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CDAADR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CDAAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.30` | — |
| [`CDADAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CDADDR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CDADR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.36` | — |
| [`CDAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.26` | — |
| [`CDDAAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CDDADR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CDDAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.32` | — |
| [`CDDDAR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CDDDDR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | — | — |
| [`CDDDR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.37` | — |
| [`CDDR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CONS.28` | — |
| [`CDR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_car_c.htm) | `CDR-NIL`, `CDR.1`, `CDR.ORDER.1`, `CONS.24`, `NIL.5` | — |
| [`COND`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_cond.htm) | `COND.1`, `COND.10`, `COND.11`, `COND.12`, `COND.13`, `COND.14`, `COND.2`, `COND.3`, `COND.4`, `COND.5`, `COND.6`, `COND.7`, `COND.8`, `COND.9` | — |
| [`CONS`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_cons.htm) | `CONS-OF-SYMBOLS`, `CONS-WITH-NIL`, `CONS.31`, `CONS.32`, `CONS.33`, `CONS.34`, `CONS.36`, `CONS.37`, `CONS.ORDER.1`, `ENDP-CONS` | `CONS-EQ-EQUAL`, `CONS-EQUAL-LIST`, `CONSP-CONS`, `EQUAL.2`, `EQUAL.3` |
| [`CONSP`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_consp.htm) | `CONSP-EMPTY-LIST`, `CONSP-NIL`, `CONSP.ORDER.1` | `CONSP-CONS`, `CONSP-LIST`, `CONSP-SINGLE-ELEMENT-LIST` |
| [`COPY-LIST`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_cp_lis.htm) | `APPEND.ORDER.1`, `COPY-LIST.4` | — |
| [`DECF`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_incf_.htm) | `DECF.1` | — |
| [`DEFPARAMETER`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_defpar.htm) | — | — |
| [`DEFUN`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_defun.htm) | — | — |
| [`EIGHTH`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_firstc.htm) | — | — |
| [`ENDP`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_endp.htm) | `ENDP-CONS`, `ENDP-SINGLETON-LIST`, `ENDP.ORDER.1` | `ENDP-NIL` |
| [`EQ`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_eq.htm) | `APPEND.7` | — |
| [`EQL`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_eql.htm) | `EQL.10`, `EQL.ORDER.1` | — |
| [`EQUAL`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_equal.htm) | `EQUAL.ORDER.1` | — |
| [`EQUALP`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_equalp.htm) | `EQUALP.ORDER.1` | — |
| [`FIFTH`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_firstc.htm) | — | — |
| [`FIRST`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_firstc.htm) | — | — |
| [`FOURTH`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_firstc.htm) | — | — |
| [`IF`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_if.htm) | `IF.1`, `IF.2`, `IF.3`, `IF.4`, `IF.5`, `IF.6`, `IF.7`, `IF.ORDER.1` | — |
| [`INCF`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_incf_.htm) | `=.ORDER.1`, `AND.ORDER.1`, `AND.ORDER.2`, `APPEND.ORDER.1`, `APPEND.ORDER.2`, `ATOM.ORDER.1`, `CAR.ORDER.1`, `CDR.ORDER.1`, `COND.7`, `COND.8`, `CONS.ORDER.1`, `CONSP.ORDER.1`, `COPY-LIST.4`, `ENDP.ORDER.1`, `EQL.ORDER.1`, `EQUAL.ORDER.1`, `EQUALP.ORDER.1`, `IF.ORDER.1`, `INCF.1`, `LIST*.ORDER.1`, `LIST*.ORDER.2`, `LIST.ORDER.1`, `LIST.ORDER.2`, `LIST.ORDER.3`, `LISTP.ORDER.1`, `MULTIPLE-VALUE-LIST.ORDER.1`, `MULTIPLE-VALUE-PROG1.5`, `MULTIPLE-VALUE-PROG1.9`, `OR.8`, `PLUS.ORDER.1`, `PLUS.ORDER.2`, `PROG1.5`, `PROG2.5`, `PROG2.6`, `PROGN.4`, `REST.ORDER.1`, `REVERSE.ORDER.1`, `UNLESS.9`, `VALUES.ORDER.1`, `WHEN.7` | — |
| [`INTEGERP`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_inte_1.htm) | — | — |
| [`LENGTH`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_length.htm) | `LENGTH.LIST.1`, `LENGTH.LIST.2` | — |
| [`LET`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_let_l.htm) | `=.ORDER.1`, `AND.ORDER.1`, `AND.ORDER.2`, `APPEND.7`, `APPEND.ORDER.1`, `APPEND.ORDER.2`, `ATOM.ORDER.1`, `CAR.ORDER.1`, `CDR.ORDER.1`, `COND.7`, `COND.8`, `CONS.ORDER.1`, `CONSP.ORDER.1`, `COPY-LIST.4`, `DECF.1`, `ENDP.ORDER.1`, `EQL.ORDER.1`, `EQUAL.ORDER.1`, `EQUALP.ORDER.1`, `IF.ORDER.1`, `INCF.1`, `LET.1`, `LET.2`, `LET.4`, `LET.9`, `LIST*.ORDER.1`, `LIST*.ORDER.2`, `LIST.ORDER.1`, `LIST.ORDER.2`, `LIST.ORDER.3`, `LISTP.ORDER.1`, `MISC.246`, `MISC.271`, `MULTIPLE-VALUE-BIND.2`, `MULTIPLE-VALUE-LIST.ORDER.1`, `MULTIPLE-VALUE-PROG1.5`, `MULTIPLE-VALUE-PROG1.9`, `OR.8`, `PLUS.ORDER.1`, `PLUS.ORDER.2`, `POP.2`, `PROG1.5`, `PROG2.5`, `PROG2.6`, `PROGN.4`, `PUSH.1`, `PUSH.2`, `PUSH.ORDER.3`, `REST.ORDER.1`, `REVERSE-LIST.2`, `REVERSE.ORDER.1`, `SETF-VAR`, `SETF.2`, `SETF.3`, `SETF.4`, `SETQ.2`, `SETQ.3`, `SETQ.4`, `UNLESS.9`, `UNWIND-PROTECT.11`, `VALUES.ORDER.1`, `WHEN.7` | `CONS-EQ-EQUAL` |
| [`LET*`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_let_l.htm) | `LET*.1`, `LET*.10`, `LET*.12`, `LET*.2`, `LET*.4`, `LET*.8`, `LET*.9` | — |
| [`LIST`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_list.htm) | `APPEND.4`, `APPEND.7`, `CONSP-EMPTY-LIST`, `EQL.10`, `LIST-LIST*.1`, `LIST.1`, `LIST.2`, `LIST.ORDER.1`, `LIST.ORDER.2`, `LIST.ORDER.3`, `MULTIPLE-VALUE-BIND.2`, `MULTIPLE-VALUE-BIND.3`, `MULTIPLE-VALUE-BIND.4`, `MULTIPLE-VALUE-BIND.6`, `MULTIPLE-VALUE-BIND.9`, `POP.2`, `REST.1`, `REVERSE.ORDER.1` | `CONS-EQUAL-LIST`, `CONSP-SINGLE-ELEMENT-LIST`, `TREE-EQUAL.3` |
| [`LIST*`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_list_.htm) | `LIST*.1`, `LIST*.2`, `LIST*.3`, `LIST*.ORDER.1`, `LIST*.ORDER.2`, `LIST-LIST*.1` | — |
| [`LISTP`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_listp.htm) | `LISTP-SYMBOL`, `LISTP.ORDER.1` | `LISTP-LONGER-LIST`, `LISTP-NIL`, `LISTP-SINGLETON-LIST` |
| [`MULTIPLE-VALUE-BIND`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_multip.htm) | `MULTIPLE-VALUE-BIND.10`, `MULTIPLE-VALUE-BIND.11`, `MULTIPLE-VALUE-BIND.12`, `MULTIPLE-VALUE-BIND.13`, `MULTIPLE-VALUE-BIND.2`, `MULTIPLE-VALUE-BIND.3`, `MULTIPLE-VALUE-BIND.4`, `MULTIPLE-VALUE-BIND.5`, `MULTIPLE-VALUE-BIND.6`, `MULTIPLE-VALUE-BIND.9` | — |
| [`MULTIPLE-VALUE-LIST`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_mult_1.htm) | `MULTIPLE-VALUE-LIST.1`, `MULTIPLE-VALUE-LIST.2`, `MULTIPLE-VALUE-LIST.3`, `MULTIPLE-VALUE-LIST.4`, `MULTIPLE-VALUE-LIST.5`, `MULTIPLE-VALUE-LIST.6`, `MULTIPLE-VALUE-LIST.ORDER.1`, `VALUES.ORDER.1` | — |
| [`MULTIPLE-VALUE-PROG1`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_mult_1.htm) | `MULTIPLE-VALUE-PROG1.1`, `MULTIPLE-VALUE-PROG1.2`, `MULTIPLE-VALUE-PROG1.4`, `MULTIPLE-VALUE-PROG1.5`, `MULTIPLE-VALUE-PROG1.9` | — |
| [`NINTH`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_firstc.htm) | — | — |
| [`NOT`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_not.htm) | `NOT.1`, `NOT.2` | `CONS-EQ-EQUAL` |
| [`NULL`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_null.htm) | `NULL.1`, `NULL.2` | — |
| [`NUMBERP`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_nump.htm) | — | — |
| [`OR`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_or.htm) | `OR.1`, `OR.2`, `OR.3`, `OR.4`, `OR.5`, `OR.6`, `OR.7`, `OR.8`, `OR.9` | — |
| [`POP`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_pop.htm) | `POP.2` | — |
| [`PROG1`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_prog1c.htm) | `PROG1.1`, `PROG1.2`, `PROG1.3`, `PROG1.4`, `PROG1.5` | — |
| [`PROG2`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_prog1c.htm) | `PROG2.1`, `PROG2.2`, `PROG2.3`, `PROG2.4`, `PROG2.5`, `PROG2.6` | — |
| [`PROGN`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_progn.htm) | `=.ORDER.1`, `APPEND.ORDER.1`, `ATOM.ORDER.1`, `CAR.ORDER.1`, `CDR.ORDER.1`, `COND.7`, `COPY-LIST.4`, `ENDP.ORDER.1`, `PLUS.ORDER.1`, `PLUS.ORDER.2`, `PROGN.1`, `PROGN.2`, `PROGN.3`, `PROGN.4`, `PROGN.5`, `PROGN.6`, `PUSH.ORDER.3`, `REST.ORDER.1`, `REVERSE.ORDER.1` | — |
| [`PUSH`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_push.htm) | `PUSH.1`, `PUSH.2`, `PUSH.ORDER.3` | — |
| [`QUOTE`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_quote.htm) | `AND.3`, `AND.4`, `AND.6`, `AND.7`, `APPEND.2`, `APPEND.4`, `APPEND.5`, `APPEND.7`, `APPEND.ORDER.1`, `ATOM.ORDER.1`, `BLOCK.2`, `BLOCK.4`, `BLOCK.9`, `CAR.1`, `CAR.ORDER.1`, `CATCH.1`, `CATCH.11`, `CATCH.2`, `CATCH.3`, `CATCH.4`, `CATCH.5`, `CATCH.7`, `CATCH.8`, `CDR.1`, `CDR.ORDER.1`, `COND.10`, `COND.11`, `COND.13`, `COND.2`, `COND.4`, `COND.5`, `COND.6`, `COND.7`, `COND.8`, `COND.9`, `CONS-OF-SYMBOLS`, `CONS-WITH-NIL`, `CONS.23`, `CONS.24`, `CONS.25`, `CONS.26`, `CONS.27`, `CONS.28`, `CONS.29`, `CONS.30`, `CONS.31`, `CONS.32`, `CONS.33`, `CONS.34`, `CONS.36`, `CONS.37`, `COPY-LIST.4`, `ENDP-CONS`, `ENDP-SINGLETON-LIST`, `ENDP.ORDER.1`, `EQL.10`, `IF.3`, `IF.4`, `IF.5`, `IF.6`, `IF.7`, `IF.ORDER.1`, `LENGTH.LIST.2`, `LIST*.2`, `LIST-LIST*.1`, `LIST.1`, `LISTP-SYMBOL`, `MULTIPLE-VALUE-BIND.5`, `MULTIPLE-VALUE-LIST.1`, `MULTIPLE-VALUE-LIST.3`, `MULTIPLE-VALUE-LIST.4`, `MULTIPLE-VALUE-LIST.5`, `MULTIPLE-VALUE-LIST.6`, `MULTIPLE-VALUE-PROG1.2`, `MULTIPLE-VALUE-PROG1.9`, `OR.3`, `OR.4`, `OR.6`, `OR.7`, `PLUS.ORDER.1`, `PLUS.ORDER.2`, `PROG1.1`, `PROG1.2`, `PROG1.3`, `PROG1.4`, `PROG2.1`, `PROG2.2`, `PROG2.3`, `PROG2.4`, `PROGN.2`, `PROGN.3`, `PROGN.6`, `PUSH.1`, `PUSH.2`, `PUSH.ORDER.3`, `REST.1`, `REST.ORDER.1`, `REVERSE-LIST.2`, `REVERSE.ORDER.1`, `SETF-VAR`, `TREE-EQUAL.12`, `TREE-EQUAL.13`, `TREE-EQUAL.14`, `TREE-EQUAL.2`, `TREE-EQUAL.4`, `UNLESS.3`, `UNLESS.4`, `UNLESS.9`, `UNWIND-PROTECT.11`, `WHEN.2`, `WHEN.4`, `WHEN.6`, `WHEN.7` | `CONS-EQ-EQUAL`, `CONS-EQUAL-LIST`, `CONSP-LIST`, `CONSP-SINGLE-ELEMENT-LIST`, `EQUAL.2`, `EQUAL.3`, `LISTP-LONGER-LIST`, `LISTP-SINGLETON-LIST`, `NIL.8`, `T.3`, `TREE-EQUAL.1`, `TREE-EQUAL.3` |
| [`REST`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_rest.htm) | `REST.1`, `REST.ORDER.1` | — |
| [`RETURN`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_return.htm) | `BLOCK.2`, `RETURN.1`, `RETURN.2`, `UNWIND-PROTECT.11` | — |
| [`RETURN-FROM`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_ret_fr.htm) | `BLOCK.1`, `BLOCK.4`, `BLOCK.6`, `BLOCK.7`, `MULTIPLE-VALUE-PROG1.9`, `RETURN-FROM.1`, `RETURN-FROM.2` | — |
| [`REVERSE`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_revers.htm) | `REVERSE-LIST.1`, `REVERSE-LIST.2`, `REVERSE.ORDER.1` | — |
| [`SECOND`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_firstc.htm) | — | — |
| [`SETF`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_setf.htm) | `=.ORDER.1`, `AND.ORDER.2`, `APPEND.ORDER.1`, `EQL.ORDER.1`, `EQUAL.ORDER.1`, `EQUALP.ORDER.1`, `PLUS.ORDER.1`, `PLUS.ORDER.2`, `SETF-VAR`, `SETF.1`, `SETF.2`, `SETF.3`, `SETF.4`, `UNWIND-PROTECT.11`, `VALUES.ORDER.1` | — |
| [`SETQ`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_setq.htm) | `PUSH.ORDER.3`, `SETQ.1`, `SETQ.2`, `SETQ.3`, `SETQ.4` | — |
| [`SEVENTH`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_firstc.htm) | — | — |
| [`SIXTH`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_firstc.htm) | — | — |
| [`SYMBOLP`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_symbol.htm) | — | `SYMBOLP.1` |
| [`TENTH`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_firstc.htm) | — | — |
| [`THIRD`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_firstc.htm) | — | — |
| [`THROW`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_throw.htm) | `CATCH.5`, `CATCH.7`, `CATCH.8` | — |
| [`TREE-EQUAL`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/f_tree_e.htm) | `TREE-EQUAL.12`, `TREE-EQUAL.13`, `TREE-EQUAL.14`, `TREE-EQUAL.2`, `TREE-EQUAL.4` | `TREE-EQUAL.1`, `TREE-EQUAL.3` |
| [`UNLESS`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_when_.htm) | `UNLESS.1`, `UNLESS.2`, `UNLESS.3`, `UNLESS.4`, `UNLESS.5`, `UNLESS.6`, `UNLESS.7`, `UNLESS.9` | — |
| [`UNWIND-PROTECT`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/s_unwind.htm) | `MISC.246`, `MISC.271`, `UNWIND-PROTECT.11` | — |
| [`VALUES`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/a_values.htm) | `=.ORDER.1`, `AND.4`, `AND.5`, `AND.6`, `AND.7`, `AND.8`, `AND.9`, `AND.ORDER.1`, `AND.ORDER.2`, `APPEND.ORDER.1`, `APPEND.ORDER.2`, `ATOM.ORDER.1`, `BLOCK.6`, `BLOCK.7`, `BLOCK.9`, `CAR.ORDER.1`, `CATCH.3`, `CATCH.4`, `CATCH.7`, `CATCH.8`, `CDR.ORDER.1`, `COND.10`, `COND.11`, `COND.12`, `COND.13`, `COND.14`, `COND.7`, `COND.8`, `COND.9`, `CONS.ORDER.1`, `CONSP.ORDER.1`, `COPY-LIST.4`, `DECF.1`, `ENDP.ORDER.1`, `EQL.ORDER.1`, `EQUAL.ORDER.1`, `EQUALP.ORDER.1`, `IF.3`, `IF.5`, `IF.6`, `IF.7`, `IF.ORDER.1`, `INCF.1`, `LET*.12`, `LET*.2`, `LET*.9`, `LET.2`, `LET.9`, `LISTP.ORDER.1`, `MULTIPLE-VALUE-BIND.12`, `MULTIPLE-VALUE-BIND.13`, `MULTIPLE-VALUE-BIND.2`, `MULTIPLE-VALUE-BIND.3`, `MULTIPLE-VALUE-BIND.4`, `MULTIPLE-VALUE-BIND.5`, `MULTIPLE-VALUE-BIND.6`, `MULTIPLE-VALUE-LIST.2`, `MULTIPLE-VALUE-LIST.3`, `MULTIPLE-VALUE-LIST.4`, `MULTIPLE-VALUE-LIST.5`, `MULTIPLE-VALUE-LIST.6`, `MULTIPLE-VALUE-LIST.ORDER.1`, `MULTIPLE-VALUE-PROG1.4`, `MULTIPLE-VALUE-PROG1.5`, `MULTIPLE-VALUE-PROG1.9`, `OR.4`, `OR.5`, `OR.6`, `OR.7`, `OR.8`, `OR.9`, `PLUS.ORDER.1`, `PLUS.ORDER.2`, `PROG1.3`, `PROG1.4`, `PROG1.5`, `PROG2.3`, `PROG2.4`, `PROG2.5`, `PROG2.6`, `PROGN.4`, `PROGN.5`, `PROGN.6`, `PUSH.ORDER.3`, `REST.ORDER.1`, `REVERSE-LIST.2`, `REVERSE.ORDER.1`, `SETF.2`, `SETF.3`, `SETF.4`, `SETQ.2`, `SETQ.3`, `SETQ.4`, `UNLESS.5`, `UNLESS.6`, `UNLESS.7`, `UNLESS.9`, `UNWIND-PROTECT.11`, `VALUES.0`, `VALUES.1`, `VALUES.10`, `VALUES.15`, `VALUES.19`, `VALUES.2`, `VALUES.3`, `VALUES.4`, `VALUES.A`, `VALUES.ORDER.1`, `WHEN.3`, `WHEN.4`, `WHEN.5`, `WHEN.6`, `WHEN.7` | — |
| [`WHEN`](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec/Body/m_when_.htm) | `WHEN.1`, `WHEN.2`, `WHEN.3`, `WHEN.4`, `WHEN.5`, `WHEN.6`, `WHEN.7` | — |

Run `python3 scripts/cl-reference.py PATH_TO_CL_COVERAGE_JOB_LOG` from this ticket after a successful inventory checkpoint. An optional second argument selects a restored HyperSpec directory.
