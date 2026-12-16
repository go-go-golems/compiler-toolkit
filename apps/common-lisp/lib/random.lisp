(in-package #:ctk.library)

;; The counter is the entire state. Ordinary #S I/O, checked fields, the
;; structure copier and file relocation all work on this one definition.
(defstruct (random-state (:constructor fresh-state)
                         (:copier duplicate-state)
                         (:predicate random-state-p)
                         (:conc-name rng-))
  (counter 0 :type (unsigned-byte 64)))

(defparameter *random-state* (fresh-state :counter (ctk::random-seed)))

(defun make-random-state (&optional state)
  (check-type state (or (member nil t) random-state))
  (if (eq state t)
      (fresh-state :counter (ctk::random-seed))
      (duplicate-state (or state *random-state*))))

;; Fixed-increment SplitMix64. The shifts, multipliers and increment are
;; those of Sebastiano Vigna's reference code, https://prng.di.unimi.it/splitmix.c
(defun next-word (state)
  (let* ((z (logand #xffffffffffffffff (+ (rng-counter state) #x9e3779b97f4a7c15))))
    (setf (rng-counter state) z)
    (setq z (logand #xffffffffffffffff
                    (* (logxor z (ash z -30)) #xbf58476d1ce4e5b9)))
    (setq z (logand #xffffffffffffffff
                    (* (logxor z (ash z -27)) #x94d049bb133111eb)))
    (logxor z (ash z -31))))

;; Rejection leaves the same number of bit patterns for each possible
;; result. Consume at least one word, including when LIMIT is one.
(defun draw-below (limit state)
  (let* ((width (integer-length (1- limit)))
         (mask (1- (ash 1 width))))
    (loop
      (let ((candidate (next-word state)))
        (do ((bits 64 (+ bits 64))) ((>= bits width))
          (setq candidate (logior (ash candidate 64) (next-word state))))
        (setq candidate (logand mask candidate))
        (when (< candidate limit) (return candidate))))))

(defun random (limit &optional (state *random-state*))
  (check-type state random-state)
  (check-type limit (or (integer 1 *) (float (0.0))))
  (if (integerp limit)
      (draw-below limit state)
      ;; Each sample is exactly representable in the format of LIMIT,
      ;; including the case of a subnormal upper bound.
      (multiple-value-bind (m e) (integer-decode-float limit)
        (scale-float (float (draw-below m state) limit) e))))
