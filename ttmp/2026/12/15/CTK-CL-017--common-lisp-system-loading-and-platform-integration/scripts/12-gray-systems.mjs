import assert from 'node:assert/strict';
import { fixture } from './20-fixture.mjs';
import { grayPort } from './12-gray-port.mjs';

const mode = process.argv[3] ?? 'flexi';
fixture(['trivial-gray-streams','flexi-streams'], (world, dir) => {
  grayPort(dir);
  world(({ app, session, show }) => {
    let last;
    if (process.argv.includes('--trace')) session.observe(({operator, file, start}) => { last = [operator, file, start]; });
    app.observe(e => {
      if (e.outcome === 'failed') console.log('last expansion', last);
      if (['done','failed'].includes(e.outcome)) console.log(e.operation, e.input, e.output, e.outcome);
    });
    app.load(mode === 'tgs' ? 'trivial-gray-streams-test' : 'flexi-streams-test');
    assert.deepEqual(show(`(let ((s (make-instance 'trivial-gray-streams:fundamental-binary-input-stream)))
      (values (typep s 'stream) (input-stream-p s) (stream-element-type s) (open-stream-p s)))`),
      ['T','T','(UNSIGNED-BYTE 8)','T']);
    console.log('ASDF',mode,'loaded');
    if (mode === 'tgs') {
      let log = '';
      session.output(chunk => { log += chunk; });
      const results = show(`(let ((r (trivial-gray-streams-test::run-tests)))
        (values (length r) (trivial-gray-streams-test::failed-test-names r)))`);
      console.log(log, 'TGS', results);
      // RUN-TESTS groups both sequence cases into one list element.
      // Count their printed outcomes independently as well.
      assert.equal(log.match(/\.\.\. OK/g)?.length, 23);
      assert.doesNotMatch(log, /FAIL/);
      assert.deepEqual(results, ['22', 'NIL']);
    } else {
      const result = show(`(let* ((output (flex:make-in-memory-output-stream))
                         (stream (flex:make-flexi-stream output :external-format :utf-8)))
        (write-string "Aλ𝄞" stream)
        (write-byte 33 stream)
        (finish-output stream)
        (let* ((octets (flex:get-output-stream-sequence output))
               (input (flex:make-flexi-stream (flex:make-in-memory-input-stream octets)
                                             :external-format :utf-8)))
          (values (coerce octets 'list) (read-line input) (read-char input nil :eof))))`);
      console.log('UTF-8', result);
      assert.deepEqual(result, ['(65 206 187 240 157 132 158 33)', '"Aλ𝄞!"', ':EOF']);
      const borrowed = show(`(with-open-file (out "/cache/borrowed.lisp" :direction :output :if-exists :supersede)
          (write-line "(defparameter *from-bytes* (list *load-pathname* *load-truename* 42))" out))
        (let* ((file (compile-file "/cache/borrowed.lisp"))
               (data (flexi-streams-test::file-as-octet-vector file))
               (stream (flex:make-in-memory-input-stream data)))
          (values (load stream) *from-bytes* (open-stream-p stream) (read-byte stream nil :eof)))`);
      console.log('COMPILE-FILE -> Flexi octets -> LOAD', borrowed);
      assert.deepEqual(borrowed, ['T', '(NIL NIL 42)', 'T', ':EOF']);
      // Use the upstream copy functions and byte-for-byte comparison on
      // different text encodings, newline conventions and I/O directions.
      for (const [source, from, target, to, copy, input, output] of [
        ['russian_koi8r_cr', '(:koi8-r :eol-style :cr)', 'russian_utf8_lf', '(:utf-8)', 'copy-stream', ':input', ':output'],
        ['mac_chars_utf8_lf', '(:utf-8)', 'mac_chars_mac_crlf', '(:mac-roman :eol-style :crlf)', 'copy-stream*', ':io', ':io'],
      ]) {
        const compared = show(`(let ((flexi-streams-test::*copy-function* #'flexi-streams-test::${copy}))
          (flexi-streams-test::copy-file #P"/flexi-streams/test/${source}.txt"
            '${from} #P"/cache/test-copy.bin" '${to} ${output} ${input})
          (flexi-streams-test::file-equal #P"/cache/test-copy.bin" #P"/flexi-streams/test/${target}.txt"))`);
        console.log('transcode', source, target, compared);
        assert.deepEqual(compared, ['T']);
      }
      for (const suite of ['in-memory-stream', 'column', 'peek-byte', 'make-external-format', 'error-handling']) {
        const results = show('(flexi-streams-test::' + suite + '-tests)');
        console.log(suite, results);
        assert.deepEqual(results, ['T']);
      }
      if (mode === 'flexi-corpus' || mode === 'flexi-files') {
        const suites = mode === 'flexi-corpus' ? ['sequence-tests', 'unread-char-tests', 'string-tests'] : ['compare-files'];
        for (const suite of suites) {
          const results = show('(flexi-streams-test::' + suite + ')');
          console.log(suite, results);
          assert.deepEqual(results, ['T']);
        }
      }
    }
  });
});
