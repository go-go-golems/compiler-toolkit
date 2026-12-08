// hello.js — a first run of qjs (ours, not QuickJS's): numbers through QuickJS's dtoa and the C library's libm,
// NaN-boxed values (wasm32), BigInt, strings, regular expressions, JSON and dates at a fixed time. Its output must
// equal the reference build's (clang) on every engine.
print("hello", 1 + 2, 0.1 + 0.2, 2 ** 53 + 1, 1e21, (123.456).toFixed(2), Math.sin(1), typeof BigInt(3), 10n ** 20n);
print([Math.exp(1), Math.log(10), Math.pow(2, 0.5), Math.atan2(1, 2), Math.cbrt(27), Math.hypot(3, 4), Math.expm1(1e-10), Math.log1p(1e-10)].join(" "));
print([(255).toString(16), (0.5).toString(2), (1 / 3).toPrecision(17), (1e-7).toString(), (-0).toString(), 1 / -0, NaN, 5e-324, 1.7976931348623157e308].join(" "));
print(parseFloat("3.14159e2"), Number("0x1f"), Number.MAX_SAFE_INTEGER, Number.EPSILON, (25).toExponential(3), (0.000001234).toPrecision(2));
print(JSON.stringify({ a: [1, 2.5, "x", null, true], b: { c: -1e-7 } }), JSON.parse("[1e3, 0.1]")[1]);
print("Abc-Déf".toUpperCase(), "straße".normalize("NFD").length, "x".padStart(4, "ab"), "a,b,,c".split(","), [3, 1, 2].sort().reverse());
print(/(\d+)-(\d+)/.exec("tel 555-1234")[2], "aaa".replace(/a/g, "b"), /\p{L}+/u.test("éé"), "x".repeat(3));
print(new Date(Date.UTC(2026, 11, 6, 12, 34, 56, 789)).toISOString(), new Date(0).getTime(), Date.UTC(1970, 0, 2));
print((2n ** 127n - 1n).toString(16), -(3n ** 40n) / 7n, BigInt.asIntN(8, 255n), BigInt.asUintN(64, -1n));
const m = new Map([[1, "a"], [2, "b"]]);
let s = 0;
for (let i = 0; i < 100000; i++) s = (s + i * i) % 1000003;
print(m.get(2), [...new Set([1, 2, 2, 3])].length, s, Math.max(...[1, 5, 3]), [1, 2, 3].map(x => x * 2).reduce((a, b) => a + b));
