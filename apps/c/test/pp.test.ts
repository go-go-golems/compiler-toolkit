// The preprocessor against the C standard's own examples (C11 6.10.3.5, examples 3, 4, 5 and 7), compared token by
// token, and a few directives.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preprocess } from '../src/front/pp.ts';
import { lex } from '../src/front/lex.ts';
import { CError } from '../src/diag.ts';

const toks = (src: string, opts = {}) =>
  preprocess(src, 't.c', opts)
    .tokens.filter(t => t.kind !== 'eof')
    .map(t => t.text)
    .join(' ');
const ref = (src: string) =>
  lex(src, 'r.c')
    .filter(t => t.kind !== 'eof')
    .map(t => t.text)
    .join(' ');

test('6.10.3.5 example 3: rescanning, nested and recursive macros', () => {
  const src = `#define x 3
#define f(a) f(x * (a))
#undef x
#define x 2
#define g f
#define z z[0]
#define h g(~
#define m(a) a(w)
#define w 0,1
#define t(a) a
#define p() int
#define q(x) x
#define r(x,y) x ## y
#define str(x) # x
f(y+1) + f(f(z)) % t(t(g)(0) + t)(1);
g(x+(3,4)-w) | h 5) & m
(f)^m(m);
p() i[q()] = { q(1), r(2,3), r(4,), r(,5), r(,) };
char c[2][6] = { str(hello), str() };
`;
  assert.equal(
    toks(src),
    ref(`f(2 * (y+1)) + f(2 * (f(2 * (z[0])))) % f(2 * (0)) + t(1);
f(2 * (2+(3,4)-0,1)) | f(2 * (~ 5)) & f(2 * (0,1))^m(0,1);
int i[] = { 1, 23, 4, 5, };
char c[2][6] = { "hello", "" };`),
  );
});

test('6.10.3.5 example 4: # and ##', () => {
  const src = `#define str(s) # s
#define xstr(s) str(s)
#define debug(s, t) printf("x" # s "= %d, x" # t "= %s", \\
 x ## s, x ## t)
#define INCFILE(n) vers ## n
#define glue(a, b) a ## b
#define xglue(a, b) glue(a, b)
#define HIGHLOW "hello"
#define LOW LOW ", world"
debug(1, 2);
fputs(str(strncmp("abc\\0d", "abc", '\\4') // this goes away
 == 0) str(: @\\n), s);
xstr(INCFILE(2).h)
glue(HIGH, LOW);
xglue(HIGH, LOW)
`;
  assert.equal(
    toks(src),
    ref(`printf("x" "1" "= %d, x" "2" "= %s", x1, x2);
fputs("strncmp(\\"abc\\\\0d\\", \\"abc\\", '\\\\4') == 0" ": @\\n", s);
"vers2.h"
"hello";
"hello" ", world"`),
  );
});

test('6.10.3.5 example 5: placemarkers', () => {
  const src = `#define t(x,y,z) x ## y ## z
int j[] = { t(1,2,3), t(,4,5), t(6,,7), t(8,9,),
 t(10,,), t(,11,), t(,,12), t(,,) };`;
  assert.equal(toks(src), ref('int j[] = { 123, 45, 67, 89, 10, 11, 12, };'));
});

test('6.10.3.5 example 7: __VA_ARGS__', () => {
  const src = `#define debug(...) fprintf(stderr, __VA_ARGS__)
#define showlist(...) puts(#__VA_ARGS__)
#define report(test, ...) ((test)?puts(#test):\\
 printf(__VA_ARGS__))
debug("Flag");
debug("X = %d\\n", x);
showlist(The first, second, and third items.);
report(x>y, "x is %d but y is %d", x, y);`;
  assert.equal(
    toks(src),
    ref(`fprintf(stderr, "Flag");
fprintf(stderr, "X = %d\\n", x);
puts("The first, second, and third items.");
((x>y)?puts("x>y"): printf("x is %d but y is %d", x, y));`),
  );
});

test('GNU , ## __VA_ARGS__', () => {
  const src = `#define e(fmt, ...) f(fmt, ## __VA_ARGS__)
e(1) e(1, 2) e(1, 2, 3)`;
  assert.equal(toks(src), ref('f(1) f(1, 2) f(1, 2, 3)'));
});

test('#if arithmetic, defined, #elif chains, -D', () => {
  const src = `#if (1 << 40) > 0 && -1 < 0u == 0 && defined X && !defined(Y)
a
#elif 1
b
#else
c
#endif
#ifdef Y
d
#elif X == 3
e
#endif
#if 0
#error not reached
#endif`;
  assert.equal(toks(src, { defines: { X: '3' } }), 'a e');
});

test('a -D definition with parameters is a function-like macro, as gcc and clang make -D\'f(a)=…\'', () => {
  // zstd's programs/util.c calls chown, which WASI does not have: the manifest defines chown(f,u,g) as 0 (CTK-023)
  assert.equal(toks('chown(p, 1, 2) + f(3)(4) + g()', { defines: { 'chown(f,u,g)': '0', 'f(a)': '(a + 1)', 'g()': '7' } }), '0 + ( 3 + 1 ) ( 4 ) + 7');
  assert.equal(toks('h', { defines: { 'h(x)': 'x' } }), 'h');
});

test('#error stops with a position', () => {
  assert.throws(() => toks('\n#error stop here'), (e: unknown) => e instanceof CError && /t\.c:2:\d+: error: #error stop here/.test(e.message));
});

test('__LINE__ and __FILE__', () => {
  assert.equal(toks('__LINE__\n__FILE__ __LINE__'), '1 "t.c" 2');
});
