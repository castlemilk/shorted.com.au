package shorts

import (
	"context"
	"log"
	"time"

	shortsv1alpha1 "github.com/castlemilk/shorted.com.au/services/gen/proto/go/shorts/v1alpha1"
	stocksv1alpha1 "github.com/castlemilk/shorted.com.au/services/gen/proto/go/stocks/v1alpha1"
	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/engine"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

// StoreAdapter adapts the concrete store implementation to the ShortsStore interface
type StoreAdapter struct {
	store shorts.Store
}

// NewStoreAdapter creates a new store adapter
func NewStoreAdapter(store shorts.Store) *StoreAdapter {
	return &StoreAdapter{store: store}
}

// unwrapStoreAdapter returns the underlying shorts.Store when s is a
// *StoreAdapter so optional store interfaces implemented directly on
// *postgresStore stay reachable in production without requiring every mock
// ShortsStore to implement them.
func unwrapStoreAdapter(s ShortsStore) any {
	if a, ok := s.(*StoreAdapter); ok && a != nil {
		return a.store
	}
	return s
}

func (s *StoreAdapter) GetTopShorts(period string, limit int32, offset int32, summaryOnly bool, productCodes ...string) ([]*stocksv1alpha1.TimeSeriesData, int, error) {
	return s.store.GetTopShorts(period, limit, offset, summaryOnly, productCodes...)
}

func (s *StoreAdapter) GetStock(productCode string) (*stocksv1alpha1.Stock, error) {
	return s.store.GetStock(productCode)
}

func (s *StoreAdapter) GetStockData(query shorts.StockDataQuery) (*stocksv1alpha1.TimeSeriesData, error) {
	return s.store.GetStockData(query)
}

func (s *StoreAdapter) GetStockPrices(query shorts.StockPricesQuery) (*shortsv1alpha1.GetStockPricesResponse, error) {
	return s.store.GetStockPrices(query)
}

func (s *StoreAdapter) ListIndices() ([]*shortsv1alpha1.IndexDefinition, error) {
	return s.store.ListIndices()
}

func (s *StoreAdapter) GetIndexSeries(query shorts.IndexSeriesQuery) (*shortsv1alpha1.GetIndexSeriesResponse, error) {
	return s.store.GetIndexSeries(query)
}

func (s *StoreAdapter) StreamPanel(ctx context.Context, query shorts.PanelQuery, fn func(shorts.PanelRow) error) error {
	return s.store.StreamPanel(ctx, query, fn)
}

func (s *StoreAdapter) GetStockDetails(productCode string) (*stocksv1alpha1.StockDetails, error) {
	return s.store.GetStockDetails(productCode)
}

func (s *StoreAdapter) GetIndustryTreeMap(limit int32, period, viewMode string) (*stocksv1alpha1.IndustryTreeMap, error) {
	return s.store.GetIndustryTreeMap(limit, period, viewMode)
}

func (s *StoreAdapter) SearchStocks(query string, limit int32) ([]*stocksv1alpha1.Stock, error) {
	return s.store.SearchStocks(query, limit)
}

func (s *StoreAdapter) GetMarketByDate(date string, limit, offset int32, includeZero, ordinaryOnly bool) ([]*stocksv1alpha1.Stock, int, error) {
	return s.store.GetMarketByDate(date, limit, offset, includeZero, ordinaryOnly)
}

func (s *StoreAdapter) GetAvailableDates(limit int, before string) ([]string, string, string, int, error) {
	return s.store.GetAvailableDates(limit, before)
}

func (s *StoreAdapter) GetNextAvailableDate(after string) (string, error) {
	return s.store.GetNextAvailableDate(after)
}

func (s *StoreAdapter) GetSyncStatus(filter shorts.SyncStatusFilter) ([]*shortsv1alpha1.SyncRun, error) {
	return s.store.GetSyncStatus(filter)
}

func (s *StoreAdapter) CleanupStuckSyncRuns() (int, error) {
	return s.store.CleanupStuckSyncRuns()
}

func (s *StoreAdapter) GetCrawlRunStatuses() ([]*shorts.CrawlRunStatus, error) {
	return s.store.GetCrawlRunStatuses()
}

// GetAllStockCodes wraps the store's GetAllStockCodes
func (s *StoreAdapter) GetAllStockCodes() ([]string, error) {
	return s.store.GetAllStockCodes()
}

// StockExists wraps the store's StockExists
func (s *StoreAdapter) StockExists(stockCode string) (bool, error) {
	return s.store.StockExists(stockCode)
}

// UpdateKeyMetrics wraps the store's UpdateKeyMetrics
func (s *StoreAdapter) UpdateKeyMetrics(stockCode string, metrics map[string]any) error {
	return s.store.UpdateKeyMetrics(stockCode, metrics)
}

func (s *StoreAdapter) GetTopStocksForEnrichment(limit int32, priority shortsv1alpha1.EnrichmentPriority) ([]*shortsv1alpha1.StockEnrichmentCandidate, error) {
	return s.store.GetTopStocksForEnrichment(limit, priority)
}

func (s *StoreAdapter) SavePendingEnrichment(enrichmentID, stockCode string, status shortsv1alpha1.EnrichmentStatus, data *shortsv1alpha1.EnrichmentData, quality *shortsv1alpha1.QualityScore) (string, error) {
	return s.store.SavePendingEnrichment(enrichmentID, stockCode, status, data, quality)
}

func (s *StoreAdapter) ListPendingEnrichments(limit int32, offset int32) ([]*shortsv1alpha1.PendingEnrichmentSummary, error) {
	return s.store.ListPendingEnrichments(limit, offset)
}

func (s *StoreAdapter) GetPendingEnrichment(enrichmentID string) (*shortsv1alpha1.PendingEnrichment, error) {
	return s.store.GetPendingEnrichment(enrichmentID)
}

func (s *StoreAdapter) GetPendingEnrichmentByStockCode(stockCode string) (*shortsv1alpha1.PendingEnrichmentSummary, error) {
	return s.store.GetPendingEnrichmentByStockCode(stockCode)
}

func (s *StoreAdapter) ReviewEnrichment(enrichmentID string, approve bool, reviewedBy, reviewNotes string) error {
	return s.store.ReviewEnrichment(enrichmentID, approve, reviewedBy, reviewNotes)
}

func (s *StoreAdapter) ApplyEnrichment(stockCode string, data *shortsv1alpha1.EnrichmentData) error {
	return s.store.ApplyEnrichment(stockCode, data)
}

func (s *StoreAdapter) CreateEnrichmentJob(stockCode string, force bool) (string, error) {
	return s.store.CreateEnrichmentJob(stockCode, force)
}

func (s *StoreAdapter) GetEnrichmentJob(jobID string) (*shortsv1alpha1.EnrichmentJob, error) {
	return s.store.GetEnrichmentJob(jobID)
}

func (s *StoreAdapter) GetActiveEnrichmentJobByStockCode(stockCode string) (*shortsv1alpha1.EnrichmentJob, error) {
	return s.store.GetActiveEnrichmentJobByStockCode(stockCode)
}

func (s *StoreAdapter) UpdateEnrichmentJobStatus(jobID string, status shortsv1alpha1.EnrichmentJobStatus, enrichmentID *string, errorMsg *string) error {
	return s.store.UpdateEnrichmentJobStatus(jobID, status, enrichmentID, errorMsg)
}

func (s *StoreAdapter) ListEnrichmentJobs(limit, offset int32, status *shortsv1alpha1.EnrichmentJobStatus) ([]*shortsv1alpha1.EnrichmentJob, int32, error) {
	return s.store.ListEnrichmentJobs(limit, offset, status)
}

func (s *StoreAdapter) UpdateLogoURLs(stockCode, logoGCSURL, logoIconGCSURL string) error {
	return s.store.UpdateLogoURLs(stockCode, logoGCSURL, logoIconGCSURL)
}

func (s *StoreAdapter) UpdateLogoURLsWithSVG(stockCode, logoGCSURL, logoIconGCSURL, logoSVGGCSURL, logoSourceURL, logoFormat string) error {
	return s.store.UpdateLogoURLsWithSVG(stockCode, logoGCSURL, logoIconGCSURL, logoSVGGCSURL, logoSourceURL, logoFormat)
}

func (s *StoreAdapter) GetAPISubscription(userID string) (*shorts.APISubscription, error) {
	return s.store.GetAPISubscription(userID)
}

func (s *StoreAdapter) GetAPISubscriptionByCustomer(stripeCustomerID string) (*shorts.APISubscription, error) {
	return s.store.GetAPISubscriptionByCustomer(stripeCustomerID)
}

func (s *StoreAdapter) UpsertAPISubscription(sub *shorts.APISubscription) error {
	return s.store.UpsertAPISubscription(sub)
}

func (s *StoreAdapter) UpdateAPISubscriptionByCustomer(stripeCustomerID string, update *shorts.APISubscriptionUpdate) error {
	return s.store.UpdateAPISubscriptionByCustomer(stripeCustomerID, update)
}

func (s *StoreAdapter) CreateAlertMonitor(input shorts.CreateAlertMonitorInput) (*shorts.AlertMonitor, error) {
	return s.store.CreateAlertMonitor(input)
}

func (s *StoreAdapter) ListAlertMonitors(userID string, limit, offset int32) ([]*shorts.AlertMonitor, int32, error) {
	return s.store.ListAlertMonitors(userID, limit, offset)
}

func (s *StoreAdapter) UpdateAlertMonitorStatus(userID, monitorID, status, userEmail string) (*shorts.AlertMonitor, error) {
	return s.store.UpdateAlertMonitorStatus(userID, monitorID, status, userEmail)
}

func (s *StoreAdapter) UpdateAlertMonitorThreshold(userID, monitorID string, threshold float64, userEmail string) (*shorts.AlertMonitor, error) {
	return s.store.UpdateAlertMonitorThreshold(userID, monitorID, threshold, userEmail)
}

func (s *StoreAdapter) RefreshAlertMonitorEmail(userID, userEmail string) error {
	return s.store.RefreshAlertMonitorEmail(userID, userEmail)
}

func (s *StoreAdapter) DeleteAlertMonitor(userID, monitorID string) error {
	return s.store.DeleteAlertMonitor(userID, monitorID)
}

func (s *StoreAdapter) PauseAlertMonitorByID(monitorID string) (*shorts.AlertMonitor, bool, error) {
	return s.store.PauseAlertMonitorByID(monitorID)
}

func (s *StoreAdapter) ListAlertEvents(userID, monitorID string, limit, offset int32) ([]*shorts.AlertEvent, int32, error) {
	return s.store.ListAlertEvents(userID, monitorID, limit, offset)
}

func (s *StoreAdapter) CanonicalIndustry(target string) (string, bool, error) {
	return s.store.CanonicalIndustry(target)
}

func (s *StoreAdapter) StockCodeKnown(code string) (bool, error) {
	return s.store.StockCodeKnown(code)
}

func (s *StoreAdapter) AlertCheckedThrough() (string, error) {
	return s.store.AlertCheckedThrough()
}

func (s *StoreAdapter) GetWeeklyReport(weekSlug string) (*shorts.WeeklyReport, error) {
	return s.store.GetWeeklyReport(weekSlug)
}

func (s *StoreAdapter) ListReports(reportType string, limit int) ([]*shorts.ReportListRow, error) {
	return s.store.ListReports(reportType, limit)
}

func (s *StoreAdapter) GetCompanyBranding(codes []string) (map[string]shorts.CompanyBranding, error) {
	return s.store.GetCompanyBranding(codes)
}

func (s *StoreAdapter) GetStockFinancialHighlights(stockCodes []string, maxPerStock int) (map[string][]shorts.FinancialReportHighlight, error) {
	return s.store.GetStockFinancialHighlights(stockCodes, maxPerStock)
}

func (s *StoreAdapter) GetStockNews(stockCode string, limit int32, source, sentiment string) ([]*shorts.NewsArticle, int, error) {
	return s.store.GetStockNews(stockCode, limit, source, sentiment)
}

func (s *StoreAdapter) GetMarketNews(limit int32, source string, priceSensitiveOnly bool) ([]*shorts.NewsArticle, int, error) {
	return s.store.GetMarketNews(limit, source, priceSensitiveOnly)
}

func (s *StoreAdapter) GetRelatedNews(stockCode, articleID string, limit int32) ([]*shorts.NewsArticle, error) {
	return s.store.GetRelatedNews(stockCode, articleID, limit)
}

func (s *StoreAdapter) GetEditorialTake(slug string) (*shorts.EditorialTake, error) {
	return s.store.GetEditorialTake(slug)
}

func (s *StoreAdapter) ListEditorialTakes(limit, offset int32, stockCode string) ([]*shorts.EditorialTake, int, error) {
	return s.store.ListEditorialTakes(limit, offset, stockCode)
}

func (s *StoreAdapter) ListEditorialTakesAdmin(limit, offset int32, statusFilter string) ([]*shorts.EditorialTake, int, error) {
	return s.store.ListEditorialTakesAdmin(limit, offset, statusFilter)
}

func (s *StoreAdapter) PublishEditorialTake(slug string) (*shorts.EditorialTake, error) {
	return s.store.PublishEditorialTake(slug)
}

func (s *StoreAdapter) UpdateEditorialTake(slug string, f shorts.EditorialTakeUpdate) (*shorts.EditorialTake, error) {
	return s.store.UpdateEditorialTake(slug, f)
}

func (s *StoreAdapter) DeleteEditorialTake(slug string) (bool, error) {
	return s.store.DeleteEditorialTake(slug)
}

func (s *StoreAdapter) MarkTakeTweetPublished(slug string) (*shorts.EditorialTake, error) {
	return s.store.MarkTakeTweetPublished(slug)
}

func (s *StoreAdapter) ListTweetPublishQueue(limit int32) ([]*shorts.EditorialTake, error) {
	return s.store.ListTweetPublishQueue(limit)
}

func (s *StoreAdapter) GetDirectorTrades(stockCode string, limit int32) ([]*shorts.DirectorTrade, int, error) {
	return s.store.GetDirectorTrades(stockCode, limit)
}

func (s *StoreAdapter) GetDividendHistory(stockCode string, years int32) ([]*shorts.DividendRecord, int, error) {
	return s.store.GetDividendHistory(stockCode, years)
}

func (s *StoreAdapter) GetPeerComparison(stockCode string, limit int32) (*shorts.PeerComparisonResult, error) {
	return s.store.GetPeerComparison(stockCode, limit)
}

func (s *StoreAdapter) ScreenStocks(filters *shortsv1alpha1.ScreenerFilters, sortField shortsv1alpha1.ScreenerSortField, sortDir shortsv1alpha1.SortDirection, limit, offset int32) ([]*shorts.ScreenerStock, int, error) {
	return s.store.ScreenStocks(filters, sortField, sortDir, limit, offset)
}

func (s *StoreAdapter) GetBattlegroundStocks(view shortsv1alpha1.BattlegroundView, limit, offset int32) ([]*shorts.BattlegroundStock, int, error) {
	return s.store.GetBattlegroundStocks(view, limit, offset)
}

func (s *StoreAdapter) GetStockVerdictInputs(productCode string) (*shorts.VerdictInputs, error) {
	return s.store.GetStockVerdictInputs(productCode)
}

func (s *StoreAdapter) ListStrategyCandidates(ctx context.Context) ([]engine.Candidate, error) {
	return s.store.ListStrategyCandidates(ctx)
}

func (s *StoreAdapter) GetMarketRegime(ctx context.Context, indexCode string) (engine.Regime, error) {
	return s.store.GetMarketRegime(ctx, indexCode)
}

func (s *StoreAdapter) GetStockFundamentals(ctx context.Context, code, periodType string, limit int32) ([]shorts.FundamentalsPeriodRow, error) {
	return s.store.GetStockFundamentals(ctx, code, periodType, limit)
}

func (s *StoreAdapter) GetFundamentalsGrowth(ctx context.Context, code string) (*engine.Growth, error) {
	return s.store.GetFundamentalsGrowth(ctx, code)
}

func (s *StoreAdapter) GetFundamentalsExtras(ctx context.Context, code string) (*shorts.FundamentalsExtras, error) {
	return s.store.GetFundamentalsExtras(ctx, code)
}

func (s *StoreAdapter) GetFundamentalsCoverage(ctx context.Context, code string) (*shorts.FundamentalsCoverageRow, error) {
	return s.store.GetFundamentalsCoverage(ctx, code)
}

func (s *StoreAdapter) GetLatestFilingInputs(ctx context.Context, code string) (*shorts.LatestFilingInputs, error) {
	return s.store.GetLatestFilingInputs(ctx, code)
}

func (s *StoreAdapter) GetCompanyTaxProfile(productCode string) (*shorts.CompanyTaxProfile, error) {
	return s.store.GetCompanyTaxProfile(productCode)
}

func (s *StoreAdapter) GetIndustryIntelligence(industry string, stockCode string, recordLimit int32) (*shorts.IndustryIntelligenceResult, error) {
	return s.store.GetIndustryIntelligence(industry, stockCode, recordLimit)
}

func (s *StoreAdapter) GetShortCampaignScoreboard(industry string, limit, offset int32) ([]*shorts.ShortCampaign, int, *shorts.ScoreboardStats, error) {
	return s.store.GetShortCampaignScoreboard(industry, limit, offset)
}

func (s *StoreAdapter) GetStockGraph(stockCode string, limit int32) (*shorts.StockGraphResult, error) {
	return s.store.GetStockGraph(stockCode, limit)
}

func (s *StoreAdapter) GetStockSignals(stockCode string, limit int32) (*shorts.StockSignalsResult, error) {
	return s.store.GetStockSignals(stockCode, limit)
}

func (s *StoreAdapter) GetHousingOverview(regionType string) ([]*shorts.HousingMetricRow, error) {
	return s.store.GetHousingOverview(regionType)
}

func (s *StoreAdapter) GetHousePriceSeries(regionCode, measure, dwellingType string) (*shorts.HousePriceSeriesResult, error) {
	return s.store.GetHousePriceSeries(regionCode, measure, dwellingType)
}

func (s *StoreAdapter) ListStateSuburbs(stateCode, query string, limit int32) ([]*shorts.SuburbSummaryRow, error) {
	return s.store.ListStateSuburbs(stateCode, query, limit)
}

func (s *StoreAdapter) GetSuburbIndex(stateCode string) (*shorts.SuburbIndexResult, error) {
	return s.store.GetSuburbIndex(stateCode)
}

func (s *StoreAdapter) GetSuburbMetricColumns(stateCode string, metricKeys []string) (*shorts.SuburbMetricColumnsResult, error) {
	return s.store.GetSuburbMetricColumns(stateCode, metricKeys)
}

func (s *StoreAdapter) FilterSuburbs(stateCode string, predicates []shorts.SuburbMetricPredicateRow) (*shorts.SuburbFilterResult, error) {
	return s.store.FilterSuburbs(stateCode, predicates)
}

func (s *StoreAdapter) GetSuburbProfile(salCode string) (*shorts.SuburbProfileRow, error) {
	return s.store.GetSuburbProfile(salCode)
}

func (s *StoreAdapter) GetHousingRegions(regionType, stateCode, query string, limit int32) ([]*shorts.HousingRegionRow, error) {
	return s.store.GetHousingRegions(regionType, stateCode, query, limit)
}

func (s *StoreAdapter) ListSuburbPriceDrops(stateCode, sort string, limit int32) ([]*shorts.SuburbPriceDropRow, error) {
	return s.store.ListSuburbPriceDrops(stateCode, sort, limit)
}

func (s *StoreAdapter) ListSuburbDropListings(salCode, regionCode string, windowDays, limit int32) ([]*shorts.SuburbDropListingRow, error) {
	return s.store.ListSuburbDropListings(salCode, regionCode, windowDays, limit)
}

func (s *StoreAdapter) GetPropertyHistory(addressKey string) (*shorts.PropertyHistoryResult, error) {
	return s.store.GetPropertyHistory(addressKey)
}

func (s *StoreAdapter) GetPropertyValuation(addressKey string) (*shorts.PropertyValuationRow, error) {
	return s.store.GetPropertyValuation(addressKey)
}

func (s *StoreAdapter) ListAddressPriceDrops(stateCode, sort string, windowDays, limit int32) ([]*shorts.AddressPriceDropRow, error) {
	return s.store.ListAddressPriceDrops(stateCode, sort, windowDays, limit)
}

func (s *StoreAdapter) GetPriceDropsOverview() ([]*shorts.StatePriceDropSummaryRow, error) {
	return s.store.GetPriceDropsOverview()
}

func (s *StoreAdapter) ListAgencyPriceStats(stateCode, sort string, limit int32) ([]*shorts.AgencyPriceStatsRow, error) {
	return s.store.ListAgencyPriceStats(stateCode, sort, limit)
}

func (s *StoreAdapter) GetDropIndexSeries(grain, grainKey, from, to string) ([]*shorts.DropIndexPointRow, error) {
	return s.store.GetDropIndexSeries(grain, grainKey, from, to)
}

func (s *StoreAdapter) ListCouncils(stateCode string) ([]*shorts.CouncilSummaryRow, error) {
	return s.store.ListCouncils(stateCode)
}

func (s *StoreAdapter) GetCouncilProfile(stateCode, slug string) (*shorts.CouncilProfileRow, error) {
	return s.store.GetCouncilProfile(stateCode, slug)
}

func (s *StoreAdapter) GetHousingMVRefresh(mvNames []string) (map[string]shorts.HousingMVRefreshRow, error) {
	return s.store.GetHousingMVRefresh(mvNames)
}

func (s *StoreAdapter) GetEventTimeline(stockCode string, daysBack, limit int32) ([]*shorts.TimelineEventRow, error) {
	return s.store.GetEventTimeline(stockCode, daysBack, limit)
}

// --- Register of Members'/Senators' Interests ---

func (s *StoreAdapter) GetRegisterOverview() (*shorts.RegisterOverviewRow, error) {
	return s.store.GetRegisterOverview()
}

func (s *StoreAdapter) ListPoliticians(chamber, stateCode, partyAb, query string, limit, offset int32) ([]*shorts.PoliticianRow, int32, error) {
	return s.store.ListPoliticians(chamber, stateCode, partyAb, query, limit, offset)
}

func (s *StoreAdapter) GetPolitician(slug string) (*shorts.PoliticianRow, []*shorts.DeclaredInterestRow, []string, error) {
	return s.store.GetPolitician(slug)
}

func (s *StoreAdapter) ListStockPoliticians(stockCode string, currentOnly bool) (string, []*shorts.PoliticianRow, []*shorts.DeclaredInterestRow, []*shorts.PartyCountRow, error) {
	return s.store.ListStockPoliticians(stockCode, currentOnly)
}

func (s *StoreAdapter) ListPoliticianStocks(limit int32, currentOnly bool) ([]*shorts.PoliticianStockRollupRow, error) {
	return s.store.ListPoliticianStocks(limit, currentOnly)
}

func (s *StoreAdapter) ListSuburbPoliticians(salCode string) (string, string, []*shorts.PoliticianRow, []*shorts.DeclaredInterestRow, error) {
	return s.store.ListSuburbPoliticians(salCode)
}

func (s *StoreAdapter) ListStatePoliticianHoldings(stateCode string, limit int32) ([]*shorts.PoliticianStockRollupRow, int32, error) {
	return s.store.ListStatePoliticianHoldings(stateCode, limit)
}

func (s *StoreAdapter) ListRegisterChanges(since time.Time, kind, stockCode, slug string, itemNo int32, partyAb, chamber string, limit, offset int32) ([]*shorts.RegisterChangeRow, int32, error) {
	return s.store.ListRegisterChanges(since, kind, stockCode, slug, itemNo, partyAb, chamber, limit, offset)
}

func (s *StoreAdapter) ListShortInterestOverlap(minShortPercent float64, limit int32) ([]*shorts.PoliticianStockRollupRow, error) {
	return s.store.ListShortInterestOverlap(minShortPercent, limit)
}

func (s *StoreAdapter) GetRegisterAnalytics(topIndustries int32, currentOnly bool) (*shorts.RegisterAnalytics, error) {
	return s.store.GetRegisterAnalytics(topIndustries, currentOnly)
}

func (s *StoreAdapter) GetRegisterExplorer() (*shorts.RegisterExplorerRow, error) {
	return s.store.GetRegisterExplorer()
}

func (s *StoreAdapter) ListPoliticianSummaries(chamber, stateCode, partyAb string, itemNo int32, query, sortKey string, limit, offset int32) ([]*shorts.PoliticianSummaryRow, int32, error) {
	return s.store.ListPoliticianSummaries(chamber, stateCode, partyAb, itemNo, query, sortKey, limit, offset)
}

func (s *StoreAdapter) GetPoliticianExplorerProfile(slug string, topIndustries int32) (*shorts.PoliticianExplorerProfileRow, error) {
	return s.store.GetPoliticianExplorerProfile(slug, topIndustries)
}

func (s *StoreAdapter) ComparePoliticians(slugA, slugB string) (*shorts.PoliticianComparisonRow, error) {
	return s.store.ComparePoliticians(slugA, slugB)
}

func (s *StoreAdapter) GetRegisterActivity(windowDays int32, filter shorts.RegisterActivityFilter) (*shorts.RegisterActivityRow, error) {
	return s.store.GetRegisterActivity(windowDays, filter)
}

func (s *StoreAdapter) ListDistinctiveHoldings(slug string) (*shorts.DistinctiveHoldingsRow, error) {
	return s.store.ListDistinctiveHoldings(slug)
}

// AEC funding layer. Pass-through like the register arms above: the handlers
// own the caching, and the notes those responses carry are handler constants so
// no adapter can serve an amount without them.

func (s *StoreAdapter) GetDonationsOverview(financialYear string, limit int32) (*shorts.DonationsOverviewRow, error) {
	return s.store.GetDonationsOverview(financialYear, limit)
}

func (s *StoreAdapter) ListTopDonors(financialYear, partyGroup string, limit, offset int32) (*shorts.TopDonorsRow, error) {
	return s.store.ListTopDonors(financialYear, partyGroup, limit, offset)
}

func (s *StoreAdapter) ListPartyFunding(partyGroup, financialYear string, limit int32) (*shorts.PartyFundingDetailRow, error) {
	return s.store.ListPartyFunding(partyGroup, financialYear, limit)
}

func (s *StoreAdapter) GetPoliticianFunding(slug string) (*shorts.PoliticianFundingRow, error) {
	return s.store.GetPoliticianFunding(slug)
}

// Register review console. Deliberately NOT routed through the caching adapter
// arms above: a decision must be visible to the next reviewer immediately, and a
// cached queue would hand two people the same candidate to decide twice.

func (s *StoreAdapter) ListSecurityReviewQueue(limit, offset int32, gateOnly bool) ([]*shorts.SecurityQueueRow, int32, int32, error) {
	return s.store.ListSecurityReviewQueue(limit, offset, gateOnly)
}

func (s *StoreAdapter) SearchRegisterListings(query string, limit int32) ([]*shorts.RegisterListingRow, error) {
	return s.store.SearchRegisterListings(query, limit)
}

func (s *StoreAdapter) DecideSecurityCandidate(candidateNorm, decision, stockCode, aliasKind, note, reviewer string, stopwordConfirmed bool) (int32, error) {
	return s.store.DecideSecurityCandidate(candidateNorm, decision, stockCode, aliasKind, note, reviewer, stopwordConfirmed)
}

func (s *StoreAdapter) UndoSecurityDecision(candidateNorm string) (bool, error) {
	return s.store.UndoSecurityDecision(candidateNorm)
}

func (s *StoreAdapter) GetRegisterCoverageStats() (*shorts.RegisterCoverageRow, error) {
	return s.store.GetRegisterCoverageStats()
}

// Per-politician CRM. Uncached for the same reason as the securities queue: a
// curator must see their own edit immediately, and a stale profile invites the
// same correction twice.

func (s *StoreAdapter) ListPoliticianProfiles(query string, limit, offset int32, duplicatesOnly bool) ([]*shorts.PoliticianProfileSummaryRow, int32, int32, error) {
	return s.store.ListPoliticianProfiles(query, limit, offset, duplicatesOnly)
}

func (s *StoreAdapter) GetPoliticianProfile(slug string) (*shorts.PoliticianProfileRow, error) {
	return s.store.GetPoliticianProfile(slug)
}

func (s *StoreAdapter) CuratePoliticianFact(slug, field string, ordinal int32, action, curatedText, rationale, evidenceURL, curator string) (*shorts.ProfileFactRow, error) {
	return s.store.CuratePoliticianFact(slug, field, ordinal, action, curatedText, rationale, evidenceURL, curator)
}

func (s *StoreAdapter) SetPoliticianPhoto(slug, url, licence, author, sourceURL, curator string) error {
	return s.store.SetPoliticianPhoto(slug, url, licence, author, sourceURL, curator)
}

func (s *StoreAdapter) MergePoliticians(keepSlug, mergeSlug, evidence, curator string) (int32, error) {
	return s.store.MergePoliticians(keepSlug, mergeSlug, evidence, curator)
}

func (s *StoreAdapter) ListEconomicSeries(topic, metric, regionType, regionCode, product string, limit int32, includeInternal bool) ([]*shorts.EconomicSeriesRow, error) {
	return s.store.ListEconomicSeries(topic, metric, regionType, regionCode, product, limit, includeInternal)
}

func (s *StoreAdapter) GetEconomicSeries(seriesKeys []string, startPeriod time.Time, maxObservations int32, includeInternal bool) ([]*shorts.EconomicSeriesDataRow, error) {
	return s.store.GetEconomicSeries(seriesKeys, startPeriod, maxObservations, includeInternal)
}

func (s *StoreAdapter) ListSeriesCorrelations(baseSeriesKey string, windowMonths int32, minAbsR float64, limit int32, includeInternal bool) ([]*shorts.SeriesCorrelationRow, error) {
	return s.store.ListSeriesCorrelations(baseSeriesKey, windowMonths, minAbsR, limit, includeInternal)
}

func (s *StoreAdapter) ListStateCompanies(state string, limit int32) ([]*shorts.StateCompanyRow, error) {
	return s.store.ListStateCompanies(state, limit)
}

func (s *StoreAdapter) GetStateCompanyAggregates() ([]*shorts.StateCompanyAggregateRow, error) {
	return s.store.GetStateCompanyAggregates()
}

// QueryRowContext delegates to the underlying store's QueryRowContext.
func (s *StoreAdapter) QueryRowContext(ctx context.Context, query string, args ...any) shorts.Row {
	return s.store.QueryRowContext(ctx, query, args...)
}

// CreateBroadcastDraft delegates to the underlying store.
func (s *StoreAdapter) CreateBroadcastDraft(b shorts.Broadcast) (string, error) {
	return s.store.CreateBroadcastDraft(b)
}

// ListBroadcasts delegates to the underlying store.
func (s *StoreAdapter) ListBroadcasts(limit int) ([]shorts.Broadcast, error) {
	return s.store.ListBroadcasts(limit)
}

// GetBroadcast delegates to the underlying store.
func (s *StoreAdapter) GetBroadcast(id string) (*shorts.Broadcast, error) {
	return s.store.GetBroadcast(id)
}

// SetBroadcastStatus delegates to the underlying store.
func (s *StoreAdapter) SetBroadcastStatus(id, status, errMsg string, recipientCount int) error {
	return s.store.SetBroadcastStatus(id, status, errMsg, recipientCount)
}

// ClaimBroadcastForSending delegates to the underlying store.
func (s *StoreAdapter) ClaimBroadcastForSending(id string) (bool, error) {
	return s.store.ClaimBroadcastForSending(id)
}

// ListActiveSubscribers delegates to the underlying store.
func (s *StoreAdapter) ListActiveSubscribers() ([]shorts.Subscriber, error) {
	return s.store.ListActiveSubscribers()
}

// LoggerAdapter adapts the standard logger to the Logger interface
type LoggerAdapter struct{}

// NewLoggerAdapter creates a new logger adapter
func NewLoggerAdapter() *LoggerAdapter {
	return &LoggerAdapter{}
}

func (l *LoggerAdapter) Debugf(format string, args ...any) {
	log.Printf("[DEBUG] "+format, args...)
}

func (l *LoggerAdapter) Infof(format string, args ...any) {
	log.Printf("[INFO] "+format, args...)
}

func (l *LoggerAdapter) Warnf(format string, args ...any) {
	log.Printf("[WARN] "+format, args...)
}

func (l *LoggerAdapter) Errorf(format string, args ...any) {
	log.Printf("[ERROR] "+format, args...)
}

// ReadStrategySnapshot reads the newest completed snapshot session (the store's
// StrategySnapshotReader). A store without the snapshot answers unavailable.
func (s *StoreAdapter) ReadStrategySnapshot(ctx context.Context) (shorts.StrategySnapshot, error) {
	r, ok := s.store.(shorts.StrategySnapshotReader)
	if !ok {
		return shorts.StrategySnapshot{}, shorts.ErrStrategySnapshotUnavailable
	}
	return r.ReadStrategySnapshot(ctx)
}

// ReadStrategyDataStatus reads the source dates of the strategy readings.
func (s *StoreAdapter) ReadStrategyDataStatus(ctx context.Context) (shorts.StrategyDataStatus, error) {
	r, ok := s.store.(shorts.StrategySnapshotReader)
	if !ok {
		return shorts.StrategyDataStatus{}, shorts.ErrStrategySnapshotUnavailable
	}
	return r.ReadStrategyDataStatus(ctx)
}

// ListStrategySignalEvents reads one rules version's status changes.
func (s *StoreAdapter) ListStrategySignalEvents(ctx context.Context, f shorts.StrategySignalEventsFilter) ([]shorts.StrategySignalEventRow, error) {
	r, ok := s.store.(shorts.StrategySnapshotReader)
	if !ok {
		return nil, shorts.ErrStrategySnapshotUnavailable
	}
	return r.ListStrategySignalEvents(ctx, f)
}

// ReadLiveRuleVersions reads the table's live row per strategy (the store's
// StrategyLiveReader). A store without it answers unavailable, so the API
// falls back to the registry's live flag, as it does for a test fake.
func (s *StoreAdapter) ReadLiveRuleVersions(ctx context.Context) ([]shorts.LiveRuleVersion, error) {
	r, ok := s.store.(shorts.StrategyLiveReader)
	if !ok {
		return nil, shorts.ErrStrategySnapshotUnavailable
	}
	return r.ReadLiveRuleVersions(ctx)
}

// ReadCanonicalRuleVersions reads every canonical version the table records,
// with its status and dates (the store's StrategyVersionReader).
func (s *StoreAdapter) ReadCanonicalRuleVersions(ctx context.Context) ([]shorts.CanonicalRuleVersion, error) {
	r, ok := s.store.(shorts.StrategyVersionReader)
	if !ok {
		return nil, shorts.ErrStrategySnapshotUnavailable
	}
	return r.ReadCanonicalRuleVersions(ctx)
}

// StoreAdapter serves the snapshot read the stock picker uses when its source is "snapshot".
var _ strategySnapshotStore = (*StoreAdapter)(nil)

// The version reads the API resolves served versions and version RPCs against. A
// method missing here reads as an unmigrated table in production while the
// fakes that implement the readers directly pass.
var (
	_ strategyLiveStore            = (*StoreAdapter)(nil)
	_ shorts.StrategyVersionReader = (*StoreAdapter)(nil)
)
