CREATE TABLE people (id INT NOT NULL, name STRING NOT NULL, city STRING, age INT, PRIMARY KEY (id));

QUERY by_city AS
SELECT city, name, COUNT(*) AS n
FROM people GROUP BY city;
