-- Expand alert_monitors.condition CHECK constraint to admit smart-money filing alerts:
--   - director_trade      (ASX Appendix 3Y director trades)
--   - substantial_holder  (ASX Form 603 / 604 / 605 substantial holding notices)
--
-- IDEMPOTENCY & LOCK SAFETY
-- Prod replays the allowlisted migrations on every deploy. We therefore check
-- pg_get_constraintdef before altering the table, under a bounded lock_timeout,
-- so a replay that already admits both conditions acquires no write lock and
-- changes nothing.

BEGIN;

SET LOCAL lock_timeout = '15s';

DO $m165_alert_conditions$
DECLARE
    def TEXT;
BEGIN
    SELECT pg_get_constraintdef(c.oid)
      INTO def
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
       AND t.relname = 'alert_monitors'
       AND c.conname = 'alert_monitors_condition_check';

    IF def IS NULL
       OR position('director_trade' in def) = 0
       OR position('substantial_holder' in def) = 0 THEN
        IF def IS NOT NULL THEN
            ALTER TABLE public.alert_monitors
                DROP CONSTRAINT alert_monitors_condition_check;
        END IF;

        ALTER TABLE public.alert_monitors
            ADD CONSTRAINT alert_monitors_condition_check
            CHECK (condition IN (
                'short_interest_above',
                'short_interest_rises',
                'new_top_ten_entry',
                'director_trade',
                'substantial_holder'
            ));
    END IF;
END
$m165_alert_conditions$;

COMMIT;
