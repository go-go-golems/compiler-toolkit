// Text has a UTF-8 backing store. Scheme indexes scalars, including when a
// replacement changes the number of bytes. Use a temporary vector for edits
// so overlapping copies and variable-width replacements have one policy.
export const stringLibrary = new Map<string, string>([
  ['%decode-text', `(lambda (bytes)
    (define (byte i) (bytevector-u8-ref bytes i))
    (define (extend n i)
      (let ((c (byte i)))
        (if (and (>= c 128) (< c 192)) (+ (* n 64) (- c 128)) (error "bad continuation"))))
    (let ((end (bytevector-length bytes)))
      (let loop ((i 0) (xs '()))
        (if (= i end) (reverse xs)
            (let* ((c (byte i))
                   (k (cond ((< c 128) 1) ((< c 194) (error "bad UTF-8"))
                            ((< c 224) 2) ((< c 240) 3) ((< c 245) 4)
                            (else (error "bad UTF-8"))))
                   (a (if (< k 2) c (extend (remainder c (if (= k 2) 32 (if (= k 3) 16 8))) (+ i 1))))
                   (b (if (< k 3) a (extend a (+ i 2))))
                   (cp (if (< k 4) b (extend b (+ i 3)))))
              (if (or (and (= k 3) (< cp 2048)) (and (= k 4) (< cp 65536)))
                  (error "overlong UTF-8")
                  (loop (+ i k) (cons (integer->char cp) xs))))))))`],
  ['%encode-text', `(lambda (chars)
    (define (tail cp) (+ 128 (remainder cp 64)))
    (let loop ((rest chars) (out '()))
      (if (null? rest) (list->bytevector (reverse out))
          (let* ((cp (char->integer (car rest))) (q (quotient cp 64)) (r (quotient q 64)))
            (loop (cdr rest)
              (cond ((< cp 128) (cons cp out))
                    ((< cp 2048) (cons (tail cp) (cons (+ 192 q) out)))
                    ((< cp 65536) (cons (tail cp) (cons (tail q) (cons (+ 224 r) out))))
                    (else (cons (tail cp) (cons (tail q) (cons (tail r)
                           (cons (+ 240 (quotient r 64)) out)))))))))))`],
  ['string->list', `(lambda (s . range)
    (let ((xs (%decode-text (%string-bytes s))))
      (if (null? range) xs (apply vector->list (list->vector xs) range))))`],
  ['list->string', '(lambda (xs) (%string-from-bytes (%encode-text xs)))'],
  ['string', '(lambda xs (list->string xs))'],
  ['make-string', `(lambda (n . fill)
    (list->string (make-list n (if (null? fill) (integer->char 0) (car fill)))))`],
  ['string-length', '(lambda (s) (length (string->list s)))'],
  ['string-ref', '(lambda (s i) (list-ref (string->list s) i))'],
  ['string->vector', '(lambda (s . range) (list->vector (apply string->list s range)))'],
  ['vector->string', '(lambda (v . range) (list->string (apply vector->list v range)))'],
  ['string->utf8', `(lambda (s . range)
    (if (null? range) (%string-bytes s) (%encode-text (apply string->list s range))))`],
  ['utf8->string', `(lambda (v . range)
    (list->string (%decode-text (if (null? range) v (apply bytevector-copy v range)))))`],
  ['string-copy', '(lambda (s . range) (list->string (apply string->list s range)))'],
  ['substring', '(lambda (s start end) (string-copy s start end))'],
  ['string-set!', `(lambda (s i c)
    (let ((v (string->vector s))) (vector-set! v i c) (%string-assign! s (vector->string v))))`],
  ['string-fill!', `(lambda (s c . range)
    (let ((v (string->vector s))) (apply vector-fill! v c range) (%string-assign! s (vector->string v))))`],
  ['string-copy!', `(lambda (out i s . range)
    (let ((v (string->vector out)))
      (apply vector-copy! v i (string->vector s) range)
      (%string-assign! out (vector->string v))))`],
  ['string-map', '(lambda (f . ss) (list->string (apply map f (map string->list ss))))'],
  ['string-for-each', '(lambda (f . ss) (apply for-each f (map string->list ss)))'],
  ['%string-compare', `(lambda (s t)
    (let loop ((xs (string->list s)) (ys (string->list t)))
      (cond ((null? xs) (if (null? ys) 0 -1))
            ((null? ys) 1)
            ((char=? (car xs) (car ys)) (loop (cdr xs) (cdr ys)))
            ((char<? (car xs) (car ys)) -1)
            (else 1))))`],
]);

for (const name of ['upcase', 'downcase', 'foldcase']) {
  stringLibrary.set('string-' + name, `(lambda (s)
    (let loop ((xs (string->list s)) (out '()))
      (if (null? xs) (list->string (reverse out))
          (let* ((c (car xs)) (a (%full-${name} c 0)))
            (if a
                (let ((tail (cons (%full-${name} c 1) (cons a out))) (z (%full-${name} c 2)))
                  (loop (cdr xs) (if z (cons z tail) tail)))
                (loop (cdr xs) (cons (char-${name} c) out)))))))`);
}

for (const fold of [false, true]) {
  const convert = (x: string) => fold ? `(string-foldcase ${x})` : x;
  for (const op of ['=', '<', '>', '<=', '>=']) {
    const check = op === '=' ? '(%string=? a b)' : `(${op} (%string-compare a b) 0)`;
    stringLibrary.set('string' + (fold ? '-ci' : '') + op + '?', `(lambda (x y . rest)
      (let loop ((a ${convert('x')}) (b ${convert('y')}) (more rest))
        (and ${check} (or (null? more) (loop b ${convert('(car more)')} (cdr more))))))`);
  }
}
