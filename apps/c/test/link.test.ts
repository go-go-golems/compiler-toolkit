// Several translation units as one program (src/link/link.ts): external names across units, `static` names per unit,
// extern variables, tentative definitions, a user definition overriding the library's, and the linker's errors.
// The sources are inline; hosted programs run as WASI commands on the interpreter.

import { outputText } from '@go-go-golems/ctk-run/wasi';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileProgram, CError } from '../src/index.ts';
import { hosted as withLibc } from '../libc/library.ts';
import type { SourceFile } from '../src/index.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { run } from '../src/run/test-host.ts';

const files = (srcs: Record<string, string>): SourceFile[] => Object.entries(srcs).map(([path, text]) => ({ path, text }));
const hosted = (srcs: Record<string, string>) =>
  compileProgram(files(srcs), { ...withLibc([]) });
const runHosted = (srcs: Record<string, string>) => outputText(runWasi(hosted(srcs).program), 'latin1');

test('functions, extern variables and statics across three units', () => {
  const r = runHosted({
    'main.c': `#include <stdio.h>
      extern int counter;            /* defined in count.c */
      extern const char *greeting;   /* defined in text.c, initialized */
      int bump(int by);
      static int helper(void) { return 1; }   /* a static of the same name in count.c */
      int main(void) {
        bump(2); bump(3);
        printf("%s %d %d\\n", greeting, counter, helper());
        return counter;
      }`,
    'count.c': `int counter;
      static int helper(void) { return 100; }
      int bump(int by) { counter += by * helper() / 100; return counter; }`,
    'text.c': `const char *greeting = "hello from text.c";`,
  });
  assert.deepEqual(r, { code: 5, stdout: 'hello from text.c 5 1\n', stderr: '' });
});

test('tentative definitions merge (the largest wins), and with one initialized definition', () => {
  const r = runHosted({
    'a.c': `#include <stdio.h>
      int shared;
      int table[4];
      int init_here;
      void fill(void);
      int main(void) { fill(); printf("%d %d %d\\n", shared, table[3], init_here); return 0; }`,
    'b.c': `int shared;
      extern int table[];
      int init_here = 77;
      void fill(void) { shared = 9; table[3] = 33; }`,
  });
  assert.equal(r.stdout, '9 33 77\n');
});

test('a user definition overrides the library (rand), the rest of the library is still linked', () => {
  const r = runHosted({
    'a.c': `#include <stdio.h>
      #include <stdlib.h>
      int rand(void) { return 4; }   /* chosen by fair dice roll */
      int main(void) { printf("%d %d\\n", rand(), abs(-3)); return 0; }`,
  });
  assert.equal(r.stdout, '4 3\n');
});

test('main(void), main(int, char **), void-returning callers: _start calls main whatever it takes', () => {
  assert.equal(runHosted({ 'a.c': 'int main(int argc, char **argv) { return argc * 10 + (argv[1] == 0); }' }).code, 11);
  assert.equal(runHosted({ 'a.c': 'int main(void) { return 3; }' }).code, 3);
});

test('freestanding (-nostdlib) programs of several units still export main and need no _start', () => {
  const r = compileProgram(
    files({ 'a.c': 'int twice(int); int main(void) { return twice(21); }', 'b.c': 'int twice(int x) { return 2 * x; }' }),
    { resolve: fileResolver([]) },
  );
  assert.equal(run(r.program).code, 42);
});

test('the linker reports duplicate definitions, kind and type conflicts, and undefined references', () => {
  const bad: [Record<string, string>, RegExp][] = [
    [{ 'a.c': 'int f(void) { return 1; } int main(void) { return f(); }', 'b.c': 'int f(void) { return 2; }' },
      /^b\.c:1:5: error: duplicate definition of 'f' \(first defined at a\.c:1:5\)/],
    [{ 'a.c': 'int v = 1; int main(void) { return v; }', 'b.c': 'int v = 2;' },
      /^b\.c:1:5: error: duplicate definition of 'v' \(first defined at a\.c:1:5\)/],
    [{ 'a.c': 'int g(void); int main(void) { return g(); }', 'b.c': 'int g;' },
      /error: 'g' redeclared as a different kind of symbol/],
    [{ 'a.c': 'int h(int); int main(void) { return h(1); }', 'b.c': 'double h(double x) { return x; }' },
      /error: conflicting types for 'h'/],
    [{ 'a.c': 'int missing(void); int main(void) { return missing(); }' }, /^a\.c:1:5: error: undefined reference to 'missing'/],
    [{ 'a.c': 'extern int nowhere; int main(void) { return nowhere; }' }, /error: undefined reference to 'nowhere'/],
  ];
  for (const [srcs, re] of bad) {
    assert.throws(() => hosted(srcs), (e: unknown) => e instanceof CError && re.test(e.message), JSON.stringify(srcs));
  }
});


test("a program's own definition of a library function replaces it, even with another type", () => {
  // gcc torture 20090711-1: `long long div(long long)`, while the library's div is `div_t div(int, int)`
  const r = runHosted({ 'main.c': 'long long div(long long v) { return v / 32768; }\nint main(void) { return div(-990000000) == -30212 ? 7 : 1; }' });
  assert.equal(r.code, 7);
});

test('GNU features of hosted programs: alloca without a declaration, mempcpy, va_start with one argument (C23)', () => {
  const r = runHosted({
    'main.c': `#define _GNU_SOURCE
      #include <stdarg.h>
      #include <stdio.h>
      #include <string.h>
      static int sum(int n, ...) { va_list ap; va_start(ap); int s = 0; while (n--) s += va_arg(ap, int); va_end(ap); return s; }
      int main(void) {
        char *p = alloca(16), *q = mempcpy(p, "abc", 3);
        *q = 0;
        printf("%s %d %d\\n", p, (int)(q - p), sum(3, 1, 2, 3));
        return 0;
      }`,
  });
  assert.equal(r.stdout, 'abc 3 6\n');
});

test("a program's variable named like a library function (Embench statemate's `time`) is its own symbol", () => {
  // the library's time() is still there for the library (and for a unit of the program that does not see the
  // variable: none here); within the program, a function and a variable of one name are still an error (above)
  const r = runHosted({
    'main.c': `#include <stdio.h>
      unsigned long time;
      void tick(void);
      int main(void) { tick(); tick(); printf("%lu\\n", time); return 0; }`,
    'tick.c': 'extern unsigned long time; void tick(void) { time += 21; }',
  });
  assert.deepEqual(r, { code: 0, stdout: '42\n', stderr: '' });
  assert.throws(
    () => hosted({ 'a.c': '#include <time.h>\nint main(void) { return (int)time(0); }', 'b.c': 'unsigned long time;' }),
    (e: unknown) => e instanceof CError && /'time' redeclared as a different kind of symbol/.test(e.message),
  );
});
