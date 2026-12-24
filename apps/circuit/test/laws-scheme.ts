// laws-scheme.ts — the four devices of src/laws/devices.ts, written
// by hand in the other syntax.
export const SCHEME = `
; Ebers and Moll
(device Q "transistor" (collector emitter base)
  (param Is "saturation current")
  (param bf "current gain")
  (param br "current gain, turned around")
  (param va "Early voltage")

  (define f (* Is (exp (/ (V base emitter) VT))))
  (define r (* Is (exp (/ (V base collector) VT))))

  (current collector emitter (* (- f r) (- 1 (/ (V base collector) va))))
  (current base emitter (/ (- f Is) bf))
  (current base collector (/ (- r Is) br))

  (trials (0 0) (0.62 -4) (0.65 -1) (0.6 -8) (0.68 0.5) (0.7 0.66)
          (0.3 -9) (-0.5 -9) (-3 -12) (0.2 -4) (0.55 0.1) (0.64 -20)))

(device J "JFET" (drain source gate)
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
  (current gate drain (junction (V gate drain)))

  (trials (0 0) (-0.7 -5) (-0.4 -8) (-1.2 -6) (0 -0.1) (-0.5 -0.6)
          (-4 -9) (-2 -2) (0.4 -3) (-0.9 -12) (-0.2 0.3) (-0.6 -20)))

(device T "triode" (plate cathode grid)
  (param mu "amplification")
  (param ex "exponent")
  (param kg "size of the current")
  (param kp "softness of the cutoff")
  (param kvb "knee of the plate")
  (param rgi "resistance of the grid")

  (define vp (pos (V plate cathode)))
  (define e
    (* (/ vp kp)
       (softplus (* kp (+ (/ 1 mu)
                          (/ (V grid cathode)
                             (sqrt (+ kvb (expt vp 2)))))))))
  (define on (* VT (log (/ VT (* 1e-9 rgi)))))

  (current plate cathode (* (/ 2 kg) (expt e ex)))
  (current grid cathode
    (* (/ VT rgi) (softplus (/ (- (V grid cathode) on) VT))))

  (trials (0 0) (-1.5 -200) (-1 -150) (-2 -260) (-0.5 -90) (0.3 -60)
          (-4 -300) (-20 -310) (1 -40) (-1.2 -180) (-3 -240) (0 -120))
  (steps plate))

(device P "pentode" (plate cathode grid)
  (param mu "amplification of the screen")
  (param ex "exponent")
  (param kg "size of the current")
  (param kp "softness of the cutoff")
  (param kvb "knee of the plate")
  (param rgi "resistance of the grid")
  (param vs "voltage of the screen")

  (define e
    (* (/ vs kp) (softplus (* kp (+ (/ 1 mu) (/ (V grid cathode) vs))))))
  (define knee
    (* (/ pi 2) (level (* (/ 2 pi kvb) (pos (V plate cathode))))))
  (define on (* VT (log (/ VT (* 1e-9 rgi)))))

  (current plate cathode (* (/ 2 kg) (expt e ex) knee))
  (current grid cathode
    (* (/ VT rgi) (softplus (/ (- (V grid cathode) on) VT))))

  (trials (0 0) (-40 -400) (-30 -200) (-50 -450) (-20 -100) (-10 -40)
          (-70 -700) (-90 -500) (0.4 -60) (-35 -330) (-60 -420) (-5 -300))
  (steps plate))
`;
