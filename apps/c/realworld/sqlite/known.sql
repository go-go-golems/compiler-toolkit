-- known.sql — SQL with results known independently of SQLite (arithmetic, by hand), for sqltest.c (CTK-011, rung 5).
-- A `-- expect:` line right after a statement is its result: rows joined by `;`, values by `|`.

CREATE TABLE nums(i INTEGER PRIMARY KEY);
-- expect:
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000) INSERT INTO nums SELECT i FROM n;
-- expect:
SELECT count(*), sum(i), sum(i * i), min(i), max(i) FROM nums;
-- expect: 1000|500500|333833500|1|1000
-- the primes below 1000, by trial division up to 31 (31 * 31 = 961 < 1000 < 37 * 37)
SELECT count(*) FROM nums AS x WHERE x.i > 1
  AND NOT EXISTS (SELECT 1 FROM nums AS y WHERE y.i BETWEEN 2 AND 31 AND y.i < x.i AND x.i % y.i = 0);
-- expect: 168
SELECT sum(i) FROM nums WHERE i % 3 = 0 OR i % 5 = 0;
-- expect: 234168
-- 64-bit integers: F(90), 2^62, and overflow of an integer sum to a real
WITH RECURSIVE f(n, a, b) AS (SELECT 0, 0, 1 UNION ALL SELECT n + 1, b, a + b FROM f WHERE n < 90) SELECT a FROM f WHERE n = 90;
-- expect: 2880067194370816120
SELECT 1 << 62, (1 << 62) / 3, -9223372036854775807 - 1, 9223372036854775807 % 1000;
-- expect: 4611686018427387904|1537228672809129301|-9223372036854775808|807
SELECT typeof(9223372036854775807 + 1);
-- expect: real
SELECT 7 / 2, -7 / 2, 7 % -3, -7 % 3, 7.0 / 2, CAST(7.9 AS INTEGER), CAST(-7.9 AS INTEGER);
-- expect: 3|-3|1|-1|3.5|7|-7

-- a table with an index, aggregates, joins, windows
CREATE TABLE emp(id INTEGER PRIMARY KEY, name TEXT NOT NULL, dept TEXT, salary INT);
-- expect:
INSERT INTO emp VALUES (1, 'ann', 'eng', 120), (2, 'bob', 'eng', 100), (3, 'cid', 'ops', 90), (4, 'dan', 'ops', 95), (5, 'eve', 'hr', 70);
-- expect:
SELECT dept, count(*), sum(salary), max(salary), min(name) FROM emp GROUP BY dept ORDER BY dept;
-- expect: eng|2|220|120|ann;hr|1|70|70|eve;ops|2|185|95|cid
SELECT dept FROM emp GROUP BY dept HAVING avg(salary) > 90 ORDER BY 1;
-- expect: eng;ops
CREATE INDEX emp_dept ON emp(dept, salary);
-- expect:
SELECT name FROM emp WHERE dept = 'ops' AND salary > 91;
-- expect: dan
SELECT name, rank() OVER (ORDER BY salary DESC) FROM emp ORDER BY id;
-- expect: ann|1;bob|2;cid|4;dan|3;eve|5
SELECT name, sum(salary) OVER (PARTITION BY dept ORDER BY id) FROM emp ORDER BY id;
-- expect: ann|120;bob|220;cid|90;dan|185;eve|70
SELECT name, lag(name) OVER (ORDER BY id), lead(salary, 2, -1) OVER (ORDER BY id) FROM emp ORDER BY id;
-- expect: ann|NULL|90;bob|ann|95;cid|bob|70;dan|cid|-1;eve|dan|-1
SELECT e.name, d.floor FROM emp AS e JOIN (SELECT 'eng' AS dept, 3 AS floor UNION ALL SELECT 'ops', 1) AS d USING (dept) ORDER BY e.name;
-- expect: ann|3;bob|3;cid|1;dan|1
SELECT e.name, d.floor FROM emp AS e LEFT JOIN (SELECT 'eng' AS dept, 3 AS floor) AS d USING (dept) WHERE d.floor IS NULL ORDER BY e.name;
-- expect: cid|NULL;dan|NULL;eve|NULL
SELECT group_concat(name, ',') FROM (SELECT name FROM emp ORDER BY salary);
-- expect: eve,cid,dan,bob,ann
SELECT count(*) FROM emp AS a, emp AS b WHERE a.salary < b.salary;
-- expect: 10

-- transactions and savepoints
BEGIN;
-- expect:
UPDATE emp SET salary = salary + 10;
-- expect:
SELECT sum(salary) FROM emp;
-- expect: 525
ROLLBACK;
-- expect:
SELECT sum(salary) FROM emp;
-- expect: 475
SAVEPOINT a;
-- expect:
DELETE FROM emp WHERE dept = 'eng';
-- expect:
SELECT count(*) FROM emp;
-- expect: 3
ROLLBACK TO a;
-- expect:
RELEASE a;
-- expect:
SELECT count(*) FROM emp;
-- expect: 5
INSERT INTO emp VALUES (1, 'dup', 'x', 0);
-- error: UNIQUE constraint failed: emp.id
INSERT INTO emp(id, dept) VALUES (6, 'x');
-- error: NOT NULL constraint failed: emp.name
UPDATE emp SET salary = salary * 2 WHERE id IN (SELECT id FROM emp WHERE dept = 'hr') RETURNING name, salary;
-- expect: eve|140

-- text
SELECT upper('abc'), lower('ÀBC'), length('héllo'), octet_length('héllo'), substr('hello world', 7), substr('hello', -3, 2);
-- expect: ABC|Àbc|5|6|world|ll
SELECT replace('aaa', 'a', 'bc'), instr('hello', 'll'), trim('  x  '), ltrim('xxay', 'x'), rtrim('ayxx', 'x'), hex('abc');
-- expect: bcbcbc|3|x|ay|ay|616263
SELECT quote('it''s'), 'a' || NULL || 'b', coalesce(NULL, NULL, 'c'), nullif(3, 3), ifnull(NULL, 4), iif(1 < 2, 'y', 'n');
-- expect: 'it''s'|NULL|c|NULL|4|y
SELECT printf('%5d|%-5s|%05.1f|%x|%c|%%', 42, 'ab', 3.14159, 255, 'z');
-- expect:    42|ab   |003.1|ff|z|%
SELECT 'abc' < 'abd', 'B' < 'a', 'B' < 'a' COLLATE NOCASE, 'x' LIKE 'X', 'x' GLOB 'X', 'hello' LIKE 'h_l%';
-- expect: 1|1|0|1|0|1
SELECT unicode('é'), hex(char(128512)), length(char(128512)), unhex('41424344');
-- expect: 233|F09F9880|1|x'41424344'

-- reals (values that print exactly)
SELECT 0.5 + 0.25, 1e3, 2.5e-3 * 4, round(2.5), round(-2.5), round(3.14159, 2), abs(-1.5), 1.0 * 3;
-- expect: 0.75|1000.0|0.01|3.0|-3.0|3.14|1.5|3.0
SELECT sum(i * 0.5), avg(i), total(i) FROM nums WHERE i <= 10;
-- expect: 27.5|5.5|55.0
SELECT max(1.5, 2, -3), min(1.5, 2, -3), CAST('12.5e1xyz' AS REAL), CAST('0x10' AS INTEGER);
-- expect: 2|-3|125.0|0

-- blobs
SELECT x'00ff10', zeroblob(3), length(randomblob(16)), typeof(x''), hex(zeroblob(2));
-- expect: x'00ff10'|x'000000'|16|blob|0000

-- dates (SQLite's own calendar code)
SELECT date('2024-02-28', '+1 day'), date('2023-02-28', '+1 day'), julianday('2000-01-01 12:00:00'), strftime('%Y-%j', '2024-12-31');
-- expect: 2024-02-29|2023-03-01|2451545.0|2024-366
SELECT datetime(0, 'unixepoch'), datetime(1700000000, 'unixepoch'), date('2024-01-31', '+1 month'), strftime('%w', '2026-12-06');
-- expect: 1970-01-01 00:00:00|2023-11-14 22:13:20|2024-03-02|0

-- JSON
SELECT json_extract('{"a":[1,2,{"b":"x"}]}', '$.a[2].b'), json_array_length('[1,2,3,4]'), json_object('k', 1, 'l', 'v');
-- expect: x|4|{"k":1,"l":"v"}
SELECT sum(value), count(*) FROM json_each('[1,2,3,4.5]');
-- expect: 10.5|4
SELECT json_set('{"a":1}', '$.b', json('[true,null]')), json_valid('{"a":'), json_type('{"a":1.5}', '$.a');
-- expect: {"a":1,"b":[true,null]}|0|real

-- a larger table: inserts, an index, deletes, an update, a sort
CREATE TABLE big(k INTEGER PRIMARY KEY, v INT, s TEXT);
-- expect:
INSERT INTO big SELECT i, i * i, printf('%04d', 1000 - i) FROM nums;
-- expect:
CREATE INDEX big_s ON big(s);
-- expect:
SELECT count(*), sum(v), min(s), max(s) FROM big;
-- expect: 1000|333833500|0000|0999
SELECT k FROM big ORDER BY s LIMIT 3;
-- expect: 1000;999;998
DELETE FROM big WHERE k % 2 = 0;
-- expect:
UPDATE big SET v = -v WHERE k > 990;
-- expect:
SELECT count(*), sum(k), sum(v > 0) FROM big;
-- expect: 500|250000|495
SELECT s FROM big WHERE s BETWEEN '0005' AND '0012' ORDER BY s;
-- expect: 0005;0007;0009;0011
VACUUM;
-- expect:
SELECT count(*) FROM big;
-- expect: 500

-- a second database file, written, closed and opened again
ATTACH 'aux1.db' AS aux1;
-- expect:
CREATE TABLE aux1.kv(k TEXT PRIMARY KEY, v);
-- expect:
INSERT INTO aux1.kv SELECT 'key' || i, i FROM nums WHERE i <= 300;
-- expect:
DETACH aux1;
-- expect:
ATTACH 'aux1.db' AS aux2;
-- expect:
SELECT count(*), sum(v), (SELECT v FROM aux2.kv WHERE k = 'key77') FROM aux2.kv;
-- expect: 300|45150|77
PRAGMA aux2.integrity_check;
-- expect: ok
DETACH aux2;
-- expect:
