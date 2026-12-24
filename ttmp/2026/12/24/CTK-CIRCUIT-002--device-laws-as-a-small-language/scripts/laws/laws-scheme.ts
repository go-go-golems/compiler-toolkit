export default `
(device J (drain source gate)
  (param Idss "current at 0 V")
  (param Vp "pinch-off voltage")
  (param la "slope with the drain voltage")
  (param Is "gate leakage")

  (define (half v) (expt (pos (- v Vp)) 2))      ; zero below pinch-off
  (define (junction v) (* Is (- (exp (/ v VT)) 1)))

  (current drain source
    (* (/ Idss (expt Vp 2))
       (- (half (V gate source)) (half (V gate drain)))
       (+ 1 (* la (abs (V drain source))))))
  (current gate source (junction (V gate source)))
  (current gate drain (junction (V gate drain))))
`;
