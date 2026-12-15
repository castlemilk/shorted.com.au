package shorts

import (
	"context"
	"fmt"

	"github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

// RecordFunnelEventsBatch forwards batched funnel event persistence to the
// underlying store when supported.
func (s *StoreAdapter) RecordFunnelEventsBatch(ctx context.Context, rows []shorts.FunnelEventRow) error {
	w, ok := s.store.(FunnelEventStore)
	if !ok {
		return fmt.Errorf("the store backend (%T) does not record funnel events", s.store)
	}
	return w.RecordFunnelEventsBatch(ctx, rows)
}
