// projects: built-in projects with an overlay of the user's edits, the user's own projects, kept in a KV.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPath, emptySpec, memoryKV, ProjectStore } from '@go-go-golems/ctk-workbench';
import type { BuiltinProject } from '@go-go-golems/ctk-workbench';

const builtin = (id: string, files: Record<string, string>): BuiltinProject => {
  const spec = { ...emptySpec(id), title: `The ${id}`, group: 'Examples', compile: { ...emptySpec(id).compile, sources: Object.keys(files) } };
  let loads = 0;
  return { spec, size: { files: Object.keys(files).length, bytes: 0 }, files: async () => (loads++, { ...files }), get loads() { return loads; } } as BuiltinProject;
};

test('a built-in project opens with its files; edits are an overlay that reset drops', async () => {
  const kv = memoryKV();
  const store = new ProjectStore([builtin('hello', { 'hello.c': 'int main(void) { return 0; }\n', 'util.h': '#define X 1\n' })], kv);
  let p = await store.open('hello');
  assert.deepEqual(p.paths(), ['hello.c', 'util.h']);
  assert.equal(p.builtin, true);
  assert.equal(p.edited('hello.c'), false);
  await p.write('hello.c', 'int main(void) { return 1; }\n');
  await p.remove('util.h');
  await p.write('dir/new.c', 'int f;\n');
  await p.update({ title: 'Mine' });
  // a fresh store over the same KV sees the overlay
  const again = new ProjectStore([builtin('hello', { 'hello.c': 'int main(void) { return 0; }\n', 'util.h': '#define X 1\n' })], kv);
  p = await again.open('hello');
  assert.deepEqual(p.paths(), ['dir/new.c', 'hello.c']);
  assert.equal(p.read('hello.c'), 'int main(void) { return 1; }\n');
  assert.equal(p.edited('hello.c'), true);
  assert.equal(p.spec.title, 'Mine');
  const info = (await again.list()).find(x => x.id === 'hello')!;
  assert.equal(info.edited, true);
  assert.equal(info.title, 'Mine');
  await again.reset('hello');
  p = await again.open('hello');
  assert.deepEqual(p.paths(), ['hello.c', 'util.h']);
  assert.equal(p.spec.title, 'The hello');
  assert.equal((await again.list()).find(x => x.id === 'hello')!.edited, false);
});

test("the user's projects: new, a duplicate of a built-in one with its edits, deleted", async () => {
  const store = new ProjectStore([builtin('hello', { 'hello.c': 'A' })], memoryKV());
  const h = await store.open('hello');
  await h.write('hello.c', 'B');
  await store.create('copy', { from: 'hello' });
  await store.create('empty', { title: 'Empty' });
  const c = await store.open('copy');
  assert.equal(c.read('hello.c'), 'B');
  assert.equal(c.builtin, false);
  assert.equal(c.spec.title, 'The hello (copy)');
  // the copy's edits do not reach the original
  await c.write('hello.c', 'C');
  assert.equal((await store.open('hello')).read('hello.c'), 'B');
  const e = await store.open('empty');
  assert.deepEqual(e.paths(), []);
  assert.equal(e.spec.title, 'Empty');
  const list = await store.list();
  assert.deepEqual(list.map(x => [x.id, x.mine]), [['hello', false], ['copy', true], ['empty', true]]);
  await assert.rejects(store.create('hello'), /exists/);
  await assert.rejects(store.create('Bad Id'), /lowercase/);
  await store.reset('copy');
  assert.deepEqual((await store.list()).map(x => x.id), ['hello', 'empty']);
  await assert.rejects(store.open('copy'), /no project/);
});

test('project paths are relative, without . or ..', () => {
  assert.equal(cleanPath('./a//b.c'), 'a/b.c');
  assert.throws(() => cleanPath('../x'), /not a project path/);
  assert.throws(() => cleanPath(''), /not a project path/);
});
