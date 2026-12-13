# JavaScript examples

Open the [workbench](../../README.md#javascript) and choose a title from the project menu. The **Guide** tab renders each project's README. Use **Compile** to inspect the suggested function, then **Run** to check your prediction in Ign. The first four groups also support native assembly. For example, `:gcd` selects Euclid’s loop in the [capture command](../../README.md#open-a-node-capture).

## 1 · Expressions

| Guide | Entry | What to try |
| --- | --- | --- |
| [Twice](twice/README.md) | [`twice`](twice/main.js) | Follow a single addition into floating-point code. |
| [Clamp a value](clamp/README.md) | [`clamp`](clamp/main.js) | Compare early returns with a nested expression. |
| [One operator, two results](plus/README.md) | [`plus`](plus/main.js) | Call the same addition with numbers and strings. |
| [Zero is a reading](fallback/README.md) | [`fallback`](fallback/main.js) | Distinguish a missing value from a false one. |
| [Unpack a pixel](rgb/README.md) | [`rgb`](rgb/main.js) | Shift and mask a packed RGB value. |

## 2 · Loops and calls

| Guide | Entry | What to try |
| --- | --- | --- |
| [Euclid’s loop](gcd/README.md) | [`gcd`](gcd/main.js) | Follow values around a loop back edge. |
| [Dot product](dot/README.md) | [`dot`](dot/main.js) | Inspect indexed reads and a loop-carried sum. |
| [Recursive Fibonacci](fib/README.md) | [`fib`](fib/main.js) | Find two recursive calls that return to the same frame. |
| [Inline a hot call](hot-call/README.md) | [`sum`](hot-call/main.js) | Compare inlining budgets using the same recorded calls. |
| [A changing callee](dispatch/README.md) | [`dispatch`](dispatch/main.js) | Send two functions through one call site. |

## 3 · State and effects

| Guide | Entry | What to try |
| --- | --- | --- |
| [Two independent counters](counter/README.md) | [`counter`](counter/main.js) | Capture state across calls without sharing it between instances. |
| [Two shapes, one property](shapes/README.md) | [`shapes`](shapes/main.js) | Read the same named fields in different layouts. |
| [Recover a failed lookup](exceptions/README.md) | [`exceptions`](exceptions/main.js) | Follow a thrown value through catch and finally. |
| [Count a word](histogram/README.md) | [`histogram`](histogram/main.js) | Build a histogram with dynamic keys. |

## 4 · Algorithms

| Guide | Entry | What to try |
| --- | --- | --- |
| [Insertion sort](sort/README.md) | [`sort`](sort/main.js) | Watch one loop move values inside another. |
| [Lower bound](binary-search/README.md) | [`binary-search`](binary-search/main.js) | Shrink a half-open range without losing a duplicate. |
| [Scan decimal tokens](scanner/README.md) | [`scanner`](scanner/main.js) | Turn characters into numbers with a tiny state machine. |
| [A postfix calculator](stack/README.md) | [`stack`](stack/main.js) | Interpret a short stack program inside the JS interpreter. |
| [Mandelbrot escape times](mandelbrot/README.md) | [`mandelbrot`](mandelbrot/main.js) | Trace a floating-point recurrence with an early exit. |

## 5 · Modules

| Guide | Entry | What to try |
| --- | --- | --- |
| [Linked modules](modules/README.md) | [`modules`](modules/main.js) | Follow an imported call across two source files. |
| [A modular ledger](ledger/README.md) | [`ledger`](ledger/main.js) | Combine imports, captured state, guards and repeated calls. |
