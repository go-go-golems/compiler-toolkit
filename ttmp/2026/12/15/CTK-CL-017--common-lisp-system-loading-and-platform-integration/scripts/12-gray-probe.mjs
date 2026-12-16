import { fixture } from './20-fixture.mjs';

fixture(['trivial-gray-streams'], (world) => world(({ app, show }) => {
  for (const code of [
    "(values (find-package :ctk.gray) (find-package :trivial-gray-streams) (typep #'close 'generic-function))",
    "(defclass gray-test (standard-object stream) ((open :initform t))) (let ((x (make-instance 'gray-test))) (values (typep x 'stream) (streamp x)))",
    "(defmethod close ((s gray-test) &key abort) (declare (ignore abort)) t)",
  ]) {
    try { console.log(code, '=>', show(code)); } catch (e) { console.log(String(e)); }
  }
  // Probe upstream support before applying any implementation-specific port.
  try { app.load('trivial-gray-streams'); console.log('unmodified Trivial Gray Streams loaded'); }
  catch (e) { console.log('unmodified Trivial Gray Streams:', String(e)); }
}));
