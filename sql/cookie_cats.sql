-- Run on validated player rows. Each retention flag is 0/1, one row per userid.
-- Count all assigned players, including those with no game rounds.
WITH retention AS (
    SELECT version, COUNT(*) AS assigned,
           SUM(retention_1) AS returned_d1, SUM(retention_7) AS returned_d7,
           SUM(CASE WHEN sum_gamerounds = 0 THEN 1 ELSE 0 END) AS zero_rounds
    FROM cookie_cats
    GROUP BY version
)
SELECT version, assigned,
       1.0 * assigned / SUM(assigned) OVER () AS allocation,
       returned_d1, 1.0 * returned_d1 / assigned AS d1,
       returned_d7, 1.0 * returned_d7 / assigned AS d7,
       zero_rounds
FROM retention
ORDER BY version;
