import assert from 'node:assert/strict';
import test from 'node:test';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { memoryFiles, Session } from '../src/index.ts';
import { bytes, SystemFacts } from '../src/system-facts.ts';
import { systems } from '../src/systems.ts';
import { fileRuntime } from '../src/world/unit-wire.ts';

const action = {
  operation: 'compile-op', component: 'consumer', input: '/source', output: '/cache/consumer.ctkfasl',
  dependencies: ['/system.asd', '/macro', '/cache/macro.ctkfasl', '/source'], features: ['CTK'],
};

function setup() {
  const fs = memFS({ 'system.asd': 'definition', macro: 'macro bytes', 'cache/macro.ctkfasl': 'provider',
    source: 'user', 'cache/consumer.ctkfasl': 'object', extra: 'undeclared' });
  const files = memoryFiles(fs);
  const fresh = (revision = 'compiler-1') => new SystemFacts(files, '/cache/', revision, true);
  const app = fresh();
  const complete = (compileOnly = false) => {
    app.begin(action);
    app.compiled(action.input, compileOnly);
    return app.end(true);
  };
  return { fs, app, files, fresh, complete };
}

test('a record binds the translated object, compiler policy, features and ordered producer bytes', () => {
  const { app, fs, complete, fresh, files } = setup();
  try {
    assert.equal(app.check(action).current, false);
    const built = complete();
    assert.deepEqual(built.inputs!.map(([p]) => p), action.dependencies);
    assert.equal(fresh().check(action).current, true);
    assert.equal(fresh('compiler-2').check(action).current, false);
    const path = action.output + '.inputs';
    const manifest = new TextDecoder().decode(bytes(files, path));
    assert.equal(JSON.parse(manifest).fileRuntime, fileRuntime);
    fs.write(path, manifest.replace(fileRuntime, 'previous-runtime'));
    assert.equal(fresh().check(action).current, false);
    fs.write(path, manifest);
    assert.equal(app.check({ ...action, features: ['CTK', 'DEBUG'] }).current, false);
    assert.equal(app.check({ ...action, dependencies: action.dependencies.slice().reverse() }).current, false);
    for (const path of [...action.dependencies, action.output, action.output + '.inputs']) {
      const saved = fs.read(path)!;
      fs.write(path, 'edited');
      assert.equal(app.check(action).current, false, path);
      fs.write(path, saved);
      assert.equal(app.check(action).current, true, path);
    }
  } finally { files.close(); }
});

test('a compile-only effect belongs to its world and an undeclared read prevents reuse', () => {
  const { app, fresh, complete, files } = setup();
  try {
    complete(true);
    assert.equal(app.check(action).current, true);
    assert.equal(fresh().check(action).cause, 'compile-only effects');
    app.begin(action);
    bytes(app.files, '/extra');
    app.compiled(action.input, false);
    assert.equal(app.end(true).cause, 'undeclared reads /extra');
    assert.equal(app.check(action).current, false);
    app.begin(action);
    app.compiled(action.input, false);
    app.end(false);
    assert.equal(app.check(action).current, false);
  } finally { files.close(); }
});

test('an undeclared existence query under the artifact root also prevents reuse', () => {
  const { app, files } = setup();
  try {
    app.begin(action);
    app.files.stat(['cache', 'build-flag']);
    app.compiled(action.input, false);
    assert.equal(app.end(true).cause, 'undeclared reads /cache/build-flag');
    assert.equal(app.check(action).current, false);
  } finally { files.close(); }
});

test('system configuration and action inspection perform no bootstrap or file I/O', () => {
  const files = memoryFiles(memFS()), session = new Session();
  try {
    const app = systems(session, files).sources('/one', '/two/').artifacts('/out', 'v1')
      .observe(() => assert.fail('unexpected event')).doc(({ params }) => ({ summary: params.sources[0] }));
    app.describe().sources.pop();
    assert.equal(app.help().summary, '/one/');
    assert.deepEqual(app.describe().sources, ['/one/', '/two/']);
    assert.deepEqual(app.actions().describe(), []);
    assert.throws(() => app.sources('/../outside'), /invalid file path component/);
    assert.throws(() => app.boot(), /missing ASDF source/);
    assert.equal(session.world.findPackage('ASDF'), undefined);
  } finally { session.close(); files.close(); }
});

test('a competing publisher cannot replace an accepted ASDF object between planning and LOAD', () => {
  const { app, complete, fs, files } = setup();
  const load = { ...action, operation: 'load-op', input: action.output, output: undefined, dependencies: [action.output] };
  try {
    complete();
    assert.equal(app.check(action).current, true);
    fs.write(action.output, 'other object');
    assert.throws(() => app.begin(load), /planned system object changed/);
    fs.write(action.output, 'object');
    app.begin(load);
    fs.write(action.output, 'other object');
    assert.throws(() => bytes(app.files, action.output), /system input changed before use/);
    app.end(false);
  } finally { files.close(); }
});

test('publication refuses to attest a different compiler output or a changed input', () => {
  const { app, fs, files } = setup();
  try {
    app.begin(action);
    app.compiled(action.input, false);
    fs.write(action.output, 'other object');
    assert.throws(() => app.end(true), /system output changed during compilation/);
    app.begin(action);
    app.compiled(action.input, false);
    fs.write(action.input, 'edited source');
    assert.throws(() => app.end(true), /system input changed during compilation/);
    assert.equal(fs.read(action.output + '.inputs'), null);
  } finally { files.close(); }
});
