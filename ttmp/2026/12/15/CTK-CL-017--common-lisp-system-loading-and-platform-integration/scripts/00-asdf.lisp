(require :asdf)
(format t "~&Implementation ~A ASDF ~A~%" (lisp-implementation-version) (asdf:asdf-version))
(let ((here (uiop:getcwd)))
  (asdf:initialize-source-registry
   `(:source-registry (:directory ,here) :ignore-inherited-configuration))
  (asdf:initialize-output-translations
   `(:output-translations (t ,(merge-pathnames #P"cache/" here)) :ignore-inherited-configuration)))
(asdf:load-system "sample")
(format t "~&SAMPLE ~D ~D~%" (sample:next) (sample:next))
