-- Stream the latest notice per holder in the view's exact tie-break order.
-- Ceased positions still participate in selecting the latest notice.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_substantial_notices_latest_cover
    ON public.substantial_holder_notices (
        stock_code, holder_key, COALESCE(event_date, announced_on) DESC,
        announced_on DESC, announcement_url DESC
    )
    INCLUDE (institution_slug, holder_name, form, event_date, present_pct,
             previous_pct, present_votes, ceased);
