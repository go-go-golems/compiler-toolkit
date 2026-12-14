// Diagnostic families are exclusive. The syntactic features of the registered
// form are independent, overlapping clues about what a full implementation needs.
const families = {
  conditions: 'HANDLER-CASE HANDLER-BIND IGNORE-ERRORS ERROR SIGNAL WARN ASSERT RESTART-CASE RESTART-BIND INVOKE-RESTART MAKE-CONDITION FIND-RESTART',
  iteration: 'LOOP DO DO* DOLIST DOTIMES MAP MAPCAR MAPLIST MAPC MAPCAN MAPCON MAPL EVERY SOME NOTANY NOTEVERY',
  procedures: 'FUNCTION LAMBDA APPLY FUNCALL FLET LABELS COMPLEMENT CONSTANTLY',
  macro: 'MACROLET SYMBOL-MACROLET DEFMACRO MACROEXPAND MACROEXPAND-1 EVAL COMPILE LOAD-TIME-VALUE',
  declarations: 'DECLARE THE LOCALLY',
  control: 'GO TAGBODY PROG PROG* CASE ECASE CCASE TYPECASE ETYPECASE CTYPECASE CATCH THROW',
  multiple: 'NTH-VALUE MULTIPLE-VALUE-CALL MULTIPLE-VALUE-SETQ MULTIPLE-VALUE-LIST VALUES-LIST',
  lists: '@list CONS LIST LIST* CAR CDR CADR CAAR CDDR CDDDR FIRST REST SECOND THIRD APPEND NCONC CONSP LISTP ATOM MEMBER PUSH POP RPLACA RPLACD COPY-LIST ASSOC PAIRLIS',
  arrays: '@array ARRAYP MAKE-ARRAY VECTOR VECTORP AREF ROW-MAJOR-AREF SVREF ARRAY-DIMENSIONS ARRAY-TOTAL-SIZE ADJUST-ARRAY VECTOR-PUSH',
  strings: '@string @char STRING STRINGP STRING= MAKE-STRING CHAR CHARACTERP CODE-CHAR CHAR-CODE CHAR= SYMBOL-NAME',
  numeric: '@number * / < > <= >= /= MOD REM EXPT LOG ASH ABS MAX MIN ZEROP PLUSP MINUSP EVENP ODDP FLOOR CEILING ROUND TRUNCATE RANDOM',
  types: 'TYPEP SUBTYPEP TYPE-OF COERCE FIND-CLASS CLASS-OF MAKE-INSTANCE SLOT-VALUE INTEGERP NUMBERP SYMBOLP',
  symbols: 'INTERN FIND-SYMBOL MAKE-SYMBOL GENSYM FBOUNDP BOUNDP SYMBOL-VALUE SYMBOL-FUNCTION FIND-PACKAGE MAKE-PACKAGE',
  equality: 'EQ EQUAL EQUALP',
  sequences: 'LENGTH ELT SUBSEQ REVERSE NREVERSE COPY-SEQ SEARCH MISMATCH SORT REMOVE MAKE-SEQUENCE CONCATENATE REDUCE',
  io: 'READ PRINT FORMAT WRITE WITH-OPEN-FILE OPEN CLOSE READ-FROM-STRING MAKE-STRING-OUTPUT-STREAM MAKE-PATHNAME',
  harness: '@helper',
};
const tags = new Map(Object.entries(families).flatMap(([tag, ops]) => ops.split(' ').map(op => [op, tag])));
export function features(heads) {
  return [...new Set(heads.split(' ').map(op => tags.get(op)).filter(Boolean))].sort();
}

export function blocker(error) {
  const msg = error.message.replace(/^<input>:\d+:\d+: /, '').replace(/^#ENTRY: /, '');
  if (msg.startsWith('unsupported token ')) {
    const token = msg.slice('unsupported token '.length);
    if (token.startsWith('"')) return 'reader:string';
    if (token === '#') return 'reader:dispatch-or-function';
    if (token.startsWith('#\\')) return 'reader:character';
    if (/^#(?:[bBoOxX]|[0-9]+[rR])/.test(token)) return 'reader:radix';
    if (token.startsWith('#')) return 'reader:dispatch';
    if (/^[+\-]?\d/.test(token)) return 'reader:number-or-symbol';
    if (/^[`,]/.test(token)) return 'reader:backquote';
    if (token.includes(':')) return 'reader:package';
    return 'reader:other';
  }
  const match = /^(unknown function|unbound variable) ([A-Z0-9%*._+\-<>=!?/:&~$^@]+)$/.exec(msg);
  if (match) {
    const kind = match[1] === 'unknown function' ? 'call' : 'variable';
    // Report the operator family, omitting data-bearing symbol spellings.
    const family = tags.get(match[2]) ?? (['FOR', 'WITH', 'NAMED', 'REPEAT', 'WHILE'].includes(match[2]) ? 'iteration' : 'other');
    return kind + ':' + family;
  }
  if (msg === 'expected a literal atom') return 'literal:atom-required';
  if (msg === 'expected a symbol') return 'syntax:symbol-required';
  if (msg.startsWith('no lexical block')) return 'control:missing-block';
  if (msg.startsWith('expected a signed')) return 'integer:range';
  if (/^wrong argument count| expects \d+ arguments$/.test(msg)) return 'syntax:arity';
  if (/^(expected |duplicate |unknown function |unbound variable )/.test(msg)) return 'syntax:other';
  // Unexpected exceptions, including toolkit verification failures, are inventory failures.
  throw error;
}
