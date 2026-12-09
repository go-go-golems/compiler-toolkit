// try, catch and finally: the handler table, the catch context, the pending message, ReThrow, and exceptions that
// come from callees and from the runtime.
function fail(x) {
  if (x > 1) throw new Error('big ' + x);
  return x;
}
function simple(x) {
  try {
    return fail(x);
  } catch (e) {
    return 'caught ' + e.message;
  }
}
function withFinally(x, log) {
  try {
    log.push('try ' + x);
    return fail(x);
  } finally {
    log.push('finally ' + x);
  }
}
function nested(x) {
  const log = [];
  try {
    try {
      fail(x);
      log.push('no throw');
    } catch (e) {
      log.push('inner ' + e.message);
      if (x > 2) throw new TypeError('rethrown ' + x);
    } finally {
      log.push('inner finally');
    }
  } catch (e) {
    log.push('outer ' + (e instanceof TypeError) + ' ' + e.message);
  }
  return log;
}
function closures(x) {
  const fns = [];
  try {
    fail(x);
  } catch (e) {
    fns.push(() => 'closed over ' + e.message);
  }
  return fns.map(f => f());
}
function loops() {
  const log = [];
  for (let i = 0; i < 5; i++) {
    try {
      if (i === 1) continue;
      if (i === 3) break;
      log.push('body ' + i);
    } finally {
      log.push('finally ' + i);
    }
  }
  return log;
}
function runtimeErrors() {
  const log = [];
  try {
    null.x;
  } catch (e) {
    log.push(e instanceof TypeError);
  }
  try {
    undefinedVariable;
  } catch (e) {
    log.push(e instanceof ReferenceError);
  }
  try {
    (void 0)();
  } catch {
    log.push('no binding');
  }
  return log;
}
function rethrowAll(x) {
  try {
    withFinally(x, []);
  } catch (e) {
    throw e;
  }
  return 'ok';
}
function overrides() {
  try {
    throw 1;
  } finally {
    return 'finally wins';
  }
}
const log = [];
console.log(simple(1), simple(5), withFinally(1, log), JSON.stringify(log));
try {
  withFinally(4, log);
} catch (e) {
  console.log('from withFinally:', e.message, JSON.stringify(log));
}
console.log(JSON.stringify(nested(1)), JSON.stringify(nested(2)), JSON.stringify(nested(3)));
console.log(JSON.stringify(closures(9)), JSON.stringify(loops()), JSON.stringify(runtimeErrors()));
console.log(rethrowAll(1), overrides());
rethrowAll(7);
