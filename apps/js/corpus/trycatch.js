// trycatch.js — exceptions without arrays (CTK-JS-003): throw and catch across functions, rethrow, the finally shapes
// (after a normal completion, a return inside try, a break out of a loop, a caught throw, an uncaught throw, a finally
// that returns), catch bindings captured by closures, and errors the runtime throws, printed by String(e) and e.message.
function thrower(kind) {
  if (kind === 1) throw 'a string';
  if (kind === 2) throw 42;
  if (kind === 3) throw new Error('an error');
  if (kind === 4) throw new TypeError('a type error');
  if (kind === 5) throw new RangeError('a range error');
  return 'no throw';
}
function across(depth, kind) {
  if (depth === 0) return thrower(kind);
  return across(depth - 1, kind) + '!';
}
for (let kind = 0; kind <= 5; kind++) {
  try {
    console.log('result', across(3, kind));
  } catch (e) {
    console.log('caught', typeof e, String(e));
  }
}
function rethrow(kind) {
  try {
    thrower(kind);
  } catch (e) {
    if (typeof e === 'number') return 'kept ' + e;
    throw e;
  }
  return 'none';
}
for (let kind = 0; kind <= 3; kind++) {
  try {
    console.log('rethrow', rethrow(kind));
  } catch (e) {
    console.log('outer', String(e));
  }
}
let log = '';
function normal() {
  try {
    log += 't';
  } finally {
    log += 'f';
  }
  return log;
}
function returning() {
  try {
    return 'from try';
  } finally {
    log += 'R';
  }
}
function breaking() {
  let n = 0;
  for (let i = 0; i < 10; i++) {
    try {
      if (i === 3) break;
      n += i;
    } finally {
      n += 100;
    }
  }
  return n;
}
function caughtThenFinally() {
  let s = '';
  try {
    s += 'a';
    thrower(2);
    s += 'b';
  } catch (e) {
    s += 'c' + e;
  } finally {
    s += 'd';
  }
  return s;
}
function uncaughtThroughFinally() {
  try {
    thrower(1);
  } finally {
    log += 'U';
  }
  return 'not here';
}
function finallyReturns() {
  try {
    throw 'lost';
  } finally {
    return 'finally wins';
  }
}
console.log(normal(), returning(), breaking(), caughtThenFinally());
try {
  uncaughtThroughFinally();
} catch (e) {
  console.log('through finally:', e, log);
}
console.log(finallyReturns());
function catchers() {
  let first = null;
  let second = null;
  try {
    thrower(1);
  } catch (e) {
    first = function () {
      return 'first saw ' + e;
    };
  }
  try {
    thrower(2);
  } catch (e) {
    second = function () {
      return 'second saw ' + e;
    };
  }
  return first() + ', ' + second();
}
console.log(catchers());
function runtimeErrors(which) {
  try {
    if (which === 0) {
      const o = null;
      return o.x;
    }
    if (which === 1) return undefinedGlobal + 1;
    if (which === 2) {
      const r = early + 1;
      let early = 2;
      return r;
    }
    if (which === 3) return 'ab'.repeat(2 ** 40);
    if (which === 4) return 'ab'.repeat(-1);
    return 'fine';
  } catch (e) {
    return e.name + ' | ' + e.message + ' | ' + String(e) + ' | ' + typeof e;
  }
}
for (let i = 0; i <= 5; i++) console.log(runtimeErrors(i));
let kinds = '';
for (let i = 0; i < 6; i++) {
  try {
    thrower(i);
    kinds += 'n';
  } catch (e) {
    kinds += typeof e === 'object' ? 'o' : typeof e === 'string' ? 's' : 'x';
  }
}
console.log(kinds);
const err = new Error('custom');
err.name = 'CustomError';
console.log(String(err), err.message, Object.prototype.toString.call(err));
console.log('last line before the uncaught throw');
across(2, 4);
console.log('not reached');
