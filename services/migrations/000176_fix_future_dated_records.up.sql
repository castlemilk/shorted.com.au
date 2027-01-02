-- 000176: Repair legacy future-dated rows in director_trades and
-- industry_intelligence_records caused by upstream OCR/CSV century typos
-- (e.g. 2205-04-10 in Appendix 3Y idsId=02937860 and 2106-04-14 / 2106-05-25
-- in AEC FY2015-16 CSV exports). Future ingests are guarded in code by
-- _plausible_trade_date (director_direct.py) and parseAECDateAt (aec_shared.go).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. director_trades: fall back to the verified ASX announcement lodgement date
--    (or created_at::date if absent) whenever trade_date is more than 7 days
--    in the future, matching director_direct.py's fallback contract.
UPDATE public.director_trades dt
SET trade_date = COALESCE(
    (SELECT min(a.announcement_date)::date
     FROM public.asx_announcements a
     WHERE a.pdf_url = dt.announcement_url
       AND a.announcement_date::date <= CURRENT_DATE + 7),
    dt.created_at::date
)
WHERE dt.trade_date > CURRENT_DATE + 7;

-- 2. industry_intelligence_records: fall back to period_end (the financial-year
--    period end) and remove the bogus metadata.transaction_date whenever as_of
--    is more than 7 days in the future, matching aec.go / aec_shared.go.
UPDATE public.industry_intelligence_records
SET as_of = period_end,
    metadata = CASE
        WHEN metadata ? 'transaction_date' THEN metadata - 'transaction_date'
        ELSE metadata
    END
WHERE as_of > CURRENT_DATE + 7
  AND period_end IS NOT NULL
  AND period_end <= CURRENT_DATE + 7;

COMMIT;
