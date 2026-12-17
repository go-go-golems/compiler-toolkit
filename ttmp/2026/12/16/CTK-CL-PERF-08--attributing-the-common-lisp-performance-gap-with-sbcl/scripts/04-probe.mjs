// Only used in Gate on the target version. No duration or sample estimate here.
import { Session } from 'node:inspector';
import assert from 'node:assert/strict';

export function capture() {
  const session = new Session();
  session.connect();
  const post = name => {
    let complete = false, problem, reply;
    session.post('Profiler.'+name,(error,result) => {
      complete = true;
      problem = error;
      reply = result;
    });
    assert(complete,'the ticket STATS callback requires synchronous completion on this host');
    assert.ifError(problem);
    return reply;
  };
  post('enable');
  post('start');
  return () => {
    try {
      const {profile} = post('stop');
      assert(Array.isArray(profile.nodes) && Array.isArray(profile.samples));
      assert.equal(profile.samples.length,profile.timeDeltas.length);
      return profile;
    } finally {
      session.disconnect();
    }
  };
}

if (import.meta.main) {
  const stop = capture();
  const {nodes} = stop();
  assert(nodes.every(n => typeof n.callFrame.functionName === 'string'));
  console.log('Local synchronous inspector callbacks and sample vectors supported',process.version);
}
