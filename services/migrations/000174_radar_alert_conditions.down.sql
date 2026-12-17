BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.alert_monitors
    DROP CONSTRAINT IF EXISTS alert_monitors_condition_check;

ALTER TABLE public.alert_monitors
    ADD CONSTRAINT alert_monitors_condition_check
    CHECK (condition IN (
        'short_interest_above',
        'short_interest_rises',
        'new_top_ten_entry',
        'director_trade',
        'substantial_holder'
    ));

COMMIT;
