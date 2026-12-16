// A triangular sum with equivalent counted-loop spellings, plus control cases.
export const loops = [
  ['triangle','(let ((s 0)) (dotimes (i n s) (incf s i)))', 45],
  ['dot','(let ((s 0)) (dotimes (i n s) (setq s (+ s i))))',45],
  ['tag','(let ((s 0) (i 0)) (tagbody top (if (>= i n) (go out)) (setq s (+ s i) i (1+ i)) (go top) out) s)',45],
  ['sumdo','(do ((i 0 (1+ i)) (s 0 (+ s i))) ((>= i n) s))',45],
  ['sumloop','(loop for i from 0 below n sum i)',45],
  ['early','(dotimes (i n -1) (when (> (* i i) 20) (return i)))',5],
  ['nested','(let ((s 0)) (dotimes (i n s) (dotimes (j i) (incf s j))))',120],
  ['piecewise','(let ((s 0)) (dotimes (i n s) (if (< i 5) (incf s i) (decf s i))))',-25],
  ['mix','(let ((s 1)) (dotimes (i n s) (setq s (+ i (* s 2)))))',2037],
  ['store','(let ((v (list 0))) (dotimes (i n (car v)) (incf (car v) i)))',45],
];
