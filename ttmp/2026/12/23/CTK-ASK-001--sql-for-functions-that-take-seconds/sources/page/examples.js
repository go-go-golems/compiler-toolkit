// examples.js — the queries of the page. scripts/01-compare.ts measures the same ones.
const FIRST = `SELECT id, posted, summary(body) AS short
FROM reviews
WHERE angry(body)
ORDER BY posted DESC
LIMIT 5`;

export const EXAMPLES = [
  {
    name: 'Newest angry ones', sql: FIRST,
    note: 'Sorted first, because that is free. Then five rows ask at a time, and only the five that pass are summed up.',
    title: 'The five newest angry reviews, each in six words', why: 'Sort first, then ask from the top, with five seats.',
  },
  {
    name: 'Products that annoy', sql: `SELECT DISTINCT p.name
FROM reviews r
JOIN products p ON p.id = r.product
WHERE angry(r.body)`,
    note: 'One seat for each product. As soon as a product has an angry review, its other reviews are not asked about.',
    title: 'Products that make people angry', why: 'One seat for each product.',
  },
  {
    name: 'Worst, then urgent', sql: `SELECT id, stars, urgency(body) AS urgency
FROM reviews
ORDER BY stars, urgency(body) DESC, posted DESC
LIMIT 5`,
    note: 'Stars are free, so urgency is asked only for rows that can still be among the five: those with one star.',
    title: 'The five worst reviews, the most urgent first', why: 'Stars are free. Only ties are asked about.',
  },
  {
    name: 'Latest per product', sql: `SELECT p.name, max(r.posted) AS latest
FROM reviews r
JOIN products p ON p.id = r.product
WHERE angry(r.body)
GROUP BY p.name`,
    note: 'The latest is the first that passes when the newest come first. So max() needs no more questions than DISTINCT.',
    title: 'The latest angry review of each product', why: 'Newest first: the first one that passes is the latest.',
  },
  {
    name: 'Kitchen only', sql: `SELECT r.id, summary(r.body) AS short
FROM reviews r
JOIN products p ON p.id = r.product
WHERE angry(r.body) AND p.category = 'kitchen'
ORDER BY r.posted DESC
LIMIT 3`,
    note: 'The join comes before the question, although the question is written first.',
    title: 'Angry reviews of kitchen things', why: 'The join and its free condition come before the question.',
  },
  {
    name: 'About delivery', sql: `SELECT id, reply(body) AS answer
FROM reviews
WHERE angry(body) AND topic(body) = 'delivery'
  AND stars < 3
LIMIT 3`,
    note: 'The free condition first, then two questions one after the other. Few rows pass, so asking ahead saves time here.',
    title: 'Three angry ones about delivery, with an answer', why: 'Few rows pass, so three seats are slow. Asking ahead when it is likely takes 4.4 seconds, for 27 questions more.',
  },
  {
    name: 'Topics of bad ones', sql: `SELECT topic(body) AS topic, count(*) AS n
FROM reviews
WHERE stars <= 2
GROUP BY topic(body)
ORDER BY n DESC`,
    note: 'A count needs every answer. Nothing can be saved, but eight questions are out at once.',
    title: 'What bad reviews are about', why: 'A count needs every answer. Here Squirreling is faster, because it has more out at once.',
  },
];
