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
    app.load(mode === 'flexi' ? 'flexi-streams' : 'trivial-gray-streams');
    assert.deepEqual(show(`(let ((s (make-instance 'trivial-gray-streams:fundamental-binary-input-stream)))
      (values (typep s 'stream) (input-stream-p s) (stream-element-type s) (open-stream-p s)))`),
      ['T','T','(UNSIGNED-BYTE 8)','T']);
    console.log('ASDF',mode,'loaded');
  });
});
