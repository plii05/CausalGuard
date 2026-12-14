-- Synthetic event log. Integer timestamps are seconds since a common origin.
-- Include only assignments with seven complete days at :as_of.
WITH cohort AS (
    SELECT user_id, arm, assigned_at, assigned_at + 604800 AS end_at
    FROM assignments
    WHERE assigned_at + 604800 <= :as_of
), events_in_window AS (
    SELECT c.user_id, e.event_name, e.ts
    FROM cohort c JOIN events e ON c.user_id = e.user_id
    WHERE e.ts >= c.assigned_at AND e.ts < c.end_at
), first_view AS (
    SELECT user_id, MIN(ts) AS viewed
    FROM events_in_window WHERE event_name = 'view' GROUP BY user_id
), first_click AS (
    SELECT e.user_id, MIN(e.ts) AS clicked
    FROM events_in_window e JOIN first_view v ON e.user_id = v.user_id
    WHERE e.event_name = 'click' AND e.ts > v.viewed
    GROUP BY e.user_id
), first_purchase AS (
    SELECT e.user_id, MIN(e.ts) AS purchased
    FROM events_in_window e JOIN first_click k ON e.user_id = k.user_id
    WHERE e.event_name = 'purchase' AND e.ts > k.clicked
    GROUP BY e.user_id
)
SELECT c.arm, COUNT(*) AS assigned, COUNT(v.viewed) AS viewed,
       COUNT(k.clicked) AS clicked, COUNT(p.purchased) AS purchased,
       1.0 * COUNT(p.purchased) / COUNT(*) AS purchase_per_assigned,
       1.0 * COUNT(p.purchased) / NULLIF(COUNT(k.clicked), 0) AS purchase_per_clicker
FROM cohort c
LEFT JOIN first_view v ON c.user_id = v.user_id
LEFT JOIN first_click k ON c.user_id = k.user_id
LEFT JOIN first_purchase p ON c.user_id = p.user_id
GROUP BY c.arm ORDER BY c.arm;
