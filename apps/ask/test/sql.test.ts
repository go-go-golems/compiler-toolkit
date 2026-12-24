// The dialect: what it means, checked against SQLite, and what it refuses.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bind } from '../src/bind.ts';
import { SqlError } from '../src/model.ts';
import type { Value } from '../src/model.ts';
import { parse } from '../src/parser.ts';
import { runPlan } from '../src/plan.ts';
import { numberText } from '../src/scalar.ts';
import { check } from './check.ts';
import { asking, random, sqlite, tables } from './support.ts';

const facts = tables(random(7), 30), theirs = sqlite(facts);
const ours = (sql: string) => runPlan(bind(parse(sql), facts.catalog, sql), { data: facts.data, ...asking() });
const plain = (rows: readonly (readonly Value[])[]) => rows.map(r => r.map(v => (typeof v === 'boolean' ? Number(v) : v)));

test('written queries mean what they mean in SQLite', () => {
  for (const sql of [
    `SELECT 7 / 2, -7 / 2, 7 % -3, -7 % 3, 7 / 0, 7 % 0, 7.0 / 2, 1 + NULL`,
    `SELECT 'a' || 1 || 2.50, 'a' || NULL, CAST(3.99 AS INTEGER), CAST('12abc' AS INTEGER), CAST('x' AS REAL), CAST(2.5e20 AS REAL), (1.0 / 8) || ''`,
    `SELECT substr('héllo', 2, 3), substr('hello', -3), substr('hello', 0, 3), substr('hello', 3, -2), length('日本🙂'), instr('日本🙂', '🙂')`,
    `SELECT round(2.5), round(-2.5), round(2.345, 2), abs(-3), upper('aé'), trim('  x '), replace('aaa', 'a', 'bb')`,
    `SELECT NULL AND 1 = 0, NULL OR 1 = 1, NOT NULL, NULL = NULL, NULL IS NULL, 2 BETWEEN 1 AND NULL, 3 NOT IN (1, NULL), 'ab' LIKE 'A_', 'ab' NOT LIKE '%b'`,
    `SELECT 'ÜB' LIKE 'Üb', 'Ü' LIKE 'ü', 'a+b' LIKE 'A+_', '[x]' LIKE '[X]', 'a\nb' LIKE 'a_b', '🙂' LIKE '_', '' LIKE '%'`,
    `SELECT id FROM reviews ORDER BY 2.0, id DESC LIMIT 3`,
    `SELECT CASE WHEN NULL THEN 1 END, CASE 3 WHEN 1 THEN 'a' WHEN 3 THEN 'c' END, coalesce(NULL, NULL, 3), nullif(3, 3), ifnull(NULL, 'x')`,
    `SELECT count(*), count(note), count(DISTINCT note), sum(price), min(note), max(price), avg(stars) FROM reviews`,
    `SELECT count(*), sum(price), min(body), group_concat(body) FROM reviews WHERE id < 0`,
    `SELECT product, count(*) AS n FROM reviews GROUP BY product HAVING n > 1 ORDER BY n DESC, product`,
    `SELECT DISTINCT stars FROM reviews ORDER BY stars DESC LIMIT 3 OFFSET 1`,
    `SELECT p.name, r.id FROM products p LEFT JOIN reviews r ON r.product = p.id AND r.stars > 3 ORDER BY p.id, r.id`,
    `WITH t AS (SELECT product, max(day) AS d FROM reviews GROUP BY product) SELECT r.id FROM reviews r JOIN t ON t.product = r.product AND t.d = r.day ORDER BY 1`,
    `SELECT a.id, b.id AS other FROM reviews a, reviews b WHERE a.product = b.product AND a.id < b.id ORDER BY 1, 2`,
    `SELECT id FROM reviews WHERE angry(body) AND urgency(body) > 1 ORDER BY topic(body), id`,
    `SELECT "id", [stars] FROM reviews -- a comment\nWHERE /* another */ id == 3`,
  ]) assert.deepEqual(plain(ours(sql)), theirs(sql).map(r => [...r]), sql);
});

test('a REAL as text', () => {
  const texts: [number, string][] = [
    [0.1, '0.1'], [1 / 3, '0.3333333333333333'], [-2.5, '-2.5'], [100, '100.0'], [1e16, '10000000000000000.0'], [1e17, '1.0e+17'], [0.0001, '0.0001'],
    [1.5e-5, '1.5e-05'], [1.7976931348623157e308, '1.7976931348623157e+308'], [0, '0.0'], [-0, '0.0'], [Infinity, 'Inf'],
  ];
  for (const [x, text] of texts) assert.equal(numberText(x, 'real'), text);
});

test('random queries mean what they mean in SQLite', () => {
  let compared = 0;
  for (let seed = 1; seed <= 1000; seed++) compared += Number(check(seed, 'plans')?.sqlite ?? 0);
  assert.ok(compared > 350, `${compared} of 1000 could be compared`);
});

test('what cannot be compiled is refused, with the place', () => {
  const refused: [string, string, RegExp][] = [
    ['SELECT nme FROM products', 'nme', /there is no column nme/],
    ['SELECT id FROM reviews, products', 'id', /more than one table/],
    ['SELECT id FROM review', 'review', /there is no table review/],
    ['SELECT angr(body) FROM reviews', 'angr(body)', /there is no function angr/],
    ['SELECT angry(id, body) FROM reviews', 'angry(id, body)', /takes 1 argument, not 2/],
    ['SELECT id FROM reviews WHERE stars', 'stars', /expected a condition, not INTEGER/],
    ['SELECT stars + body FROM reviews', 'stars + body', /needs numbers, not INTEGER, TEXT/],
    ['SELECT id FROM reviews WHERE body = 3', 'body = 3', /cannot compare TEXT with INTEGER/],
    ['SELECT body, count(*) FROM reviews', 'body', /neither in GROUP BY nor inside an aggregate/],
    ['SELECT id FROM reviews WHERE count(*) > 1', 'count(*)', /an aggregate cannot stand here/],
    ['SELECT id FROM reviews ORDER BY 4', '4', /there is no output column 4/],
    ['SELECT r.id FROM reviews r LEFT JOIN products p ON angry(r.body)', 'angry(r.body)', /ON of a LEFT JOIN is not supported/],
    ["SELECT 'x", "'", /no closing quote/],
    ['SELECT id FROM reviews WHERE', '', /expected|did not expect/],
    ['SELECT id FROM reviews WHERE id IN (SELECT 1)', 'SELECT', /not supported|expected/],
  ];
  for (const [sql, place, message] of refused) assert.throws(() => ours(sql), (e: unknown) => {
    assert.ok(e instanceof SqlError, `${sql}: ${e}`);
    assert.match(e.message, message, sql);
    assert.equal(sql.slice(e.at.start, e.at.end), place, `${sql}: the place`);
    return true;
  });
});
