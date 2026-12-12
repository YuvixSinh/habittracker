UPDATE habits
SET starts_on = MIN(
  starts_on,
  COALESCE(
    (SELECT MIN(date) FROM habit_entries WHERE habit_id = habits.id),
    starts_on
  )
)
WHERE starts_on IS NOT NULL;
