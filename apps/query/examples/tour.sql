-- A tour of Q1: run it with `npm run q1 -- examples/tour.sql --data examples/tour.json --stage results`.
CREATE TABLE people (id INT NOT NULL, name STRING NOT NULL, city STRING, age INT, PRIMARY KEY (id));
CREATE TABLE visits (person INT NOT NULL, place STRING NOT NULL, spent FLOAT, PRIMARY KEY (person, place));
STATS people ROWS 1000 NDV (city 20) NULLS (city 0.1, age 0.05) RANGE (age 0 100);
STATS visits ROWS 5000 NDV (person 900, place 50);

-- NOT (NULL = 'Oslo') is unknown, not true: a person without a city is in neither query.
QUERY in_oslo AS SELECT name FROM people WHERE city = 'Oslo' ORDER BY name;
QUERY not_in_oslo AS SELECT name FROM people WHERE NOT (city = 'Oslo') ORDER BY name;
QUERY no_city AS SELECT name FROM people WHERE city IS NULL;

-- NULL is a group of its own and sorts first; COUNT(age) skips NULLs, COUNT(*) does not.
QUERY by_city AS
SELECT city, COUNT(*) AS n, COUNT(age) AS aged, AVG(age) AS mean_age
FROM people GROUP BY city ORDER BY city;

QUERY top_spenders AS
SELECT p.name, SUM(v.spent) AS total
FROM people p JOIN visits v ON v.person = p.id
GROUP BY p.name HAVING COUNT(*) > 1
ORDER BY total DESC LIMIT 2;

QUERY places AS SELECT DISTINCT place FROM visits ORDER BY place;

-- INT is the safe integers of a double: a product outside them is an error, on every plan.
QUERY too_big AS SELECT id * 9007199254740991 AS big FROM people;
