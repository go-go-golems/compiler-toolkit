/* js-names.c — identifiers that are names of JavaScript's Object.prototype. ctk-c is written in TypeScript, and a
 * table kept in a plain object answers `constructor`, `toString`, `__proto__` … from the prototype unless it asks for
 * own properties only. QuickJS's quickjs.h has a union member `constructor`, which the parser took for a GNU keyword
 * spelling (ALIASES['constructor'] is Object) and refused: "expected an identifier or '(' before 'function Object()
 * { [native code] }'" (CTK-011 rung 8). Every name below is used as a member, a variable, a function, a typedef, a
 * tag, a label, an enum constant, a macro and a parameter. */
#include "io.h"

#define hasOwnProperty(x) ((x) + 1000)
#define valueOf 7

typedef int toLocaleString;
typedef int (*F)(int);
enum isPrototypeOf { propertyIsEnumerable = 3, __defineGetter__ = 4 };
struct constructor { int constructor, toString; toLocaleString __proto__; };
union U { F constructor; int valueOf_; int hasOwnProperty_; };

static int constructor(int x) { return x + 1; }
static int toString(int __proto__) { return __proto__ * 2; }
static int __lookupGetter__(struct constructor *constructor) { return constructor->constructor + constructor->toString; }

int main(void) {
  struct constructor s = { .constructor = 3, .toString = 4, .__proto__ = 5 };
  union U u;
  u.constructor = constructor;
  toLocaleString isPrototypeOf = propertyIsEnumerable + __defineGetter__;
  int __proto__ = 0;
  int n = 0;
constructor:
  __proto__ += u.constructor(n);
  if (++n < 3) goto constructor;
  print_int(s.constructor); NL();
  print_int(s.toString); NL();
  print_int(s.__proto__); NL();
  print_int(isPrototypeOf); NL();
  print_int(__proto__); NL();
  print_int(toString(21)); NL();
  print_int(__lookupGetter__(&s)); NL();
  print_int(hasOwnProperty(valueOf)); NL();
  print_int(__builtin_constant_p(valueOf)); NL();
  return 0;
}
