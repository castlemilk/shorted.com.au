package shorts

import (
	"context"
	"errors"
	"fmt"
	"time"

	shortsv1alpha1 "github.com/castlemilk/shorted.com.au/services/gen/proto/go/shorts/v1alpha1"
	stockv1alpha1 "github.com/castlemilk/shorted.com.au/services/gen/proto/go/stocks/v1alpha1"
	"github.com/castlemilk/shorted.com.au/services/pkg/strategy/engine"
)

// Row is a minimal interface for scanning a single database row.
type Row interface {
	Scan(dest ...any) error
}

// SyncStatusFilter defines filtering options for sync status queries
type SyncStatusFilter struct {
	Limit        int
	Environment  string // "production", "development", or empty for all
	ExcludeLocal bool   // if true, exclude runs from local hostnames
}

// CrawlRunStatus is one health record for a scheduled residential-crawl run-type on
// a rig (migration 000089, table crawl_run_status). It is written by the Mac-based
// house-price-collector (`-mode agent` / `-mode freshness`) because the GCP-only
// jobmonitor can't see a job that runs off Cloud Run. The admin jobs dashboard maps
// these rows into the same JobStatus shape as the Cloud Run jobs — see
// crawlRunToJobStatus in the shorts service. Nullable timestamps use pointers so a
// row that has never finished (or a freshness-only marker) is representable.
type CrawlRunStatus struct {
	RunType              string     `json:"runType"`
	Host                 string     `json:"host"`
	RunID                string     `json:"runId"`
	StartedAt            *time.Time `json:"startedAt"`
	FinishedAt           *time.Time `json:"finishedAt"`
	Status               string     `json:"status"`
	SuburbsSelected      int        `json:"suburbsSelected"`
	SuburbsDone          int        `json:"suburbsDone"`
	ListingsTouched      int        `json:"listingsTouched"`
	EventsWritten        int        `json:"eventsWritten"`
	BlockedCount         int        `json:"blockedCount"`
	RewarmNeeded         bool       `json:"rewarmNeeded"`
	FreshnessOldestHours *float64   `json:"freshnessOldestHours"`
	Detail               string     `json:"detail"`
	UpdatedAt            *time.Time `json:"updatedAt"`
}

type Store interface {
	GetStock(string) (*stockv1alpha1.Stock, error)
	GetTopShorts(period string, limit, offset int32, summaryOnly bool, productCodes ...string) ([]*stockv1alpha1.TimeSeriesData, int, error)
	GetStockDetails(string) (*stockv1alpha1.StockDetails, error)
	GetStockData(StockDataQuery) (*stockv1alpha1.TimeSeriesData, error)
	GetStockPrices(StockPricesQuery) (*shortsv1alpha1.GetStockPricesResponse, error)
	ListIndices() ([]*shortsv1alpha1.IndexDefinition, error)
	GetIndexSeries(IndexSeriesQuery) (*shortsv1alpha1.GetIndexSeriesResponse, error)
	StreamPanel(ctx context.Context, q PanelQuery, fn func(PanelRow) error) error
	GetIndustryTreeMap(int32, string, string) (*stockv1alpha1.IndustryTreeMap, error)
	RegisterEmail(string) error
	// Newsletter / broadcasts
	UnsubscribeByID(id string) error
	CreateBroadcastDraft(b Broadcast) (id string, err error)
	ListBroadcasts(limit int) ([]Broadcast, error)
	GetBroadcast(id string) (*Broadcast, error)
	SetBroadcastStatus(id, status, errMsg string, recipientCount int) error
	ClaimBroadcastForSending(id string) (bool, error)
	ListActiveSubscribers() ([]Subscriber, error)
	SearchStocks(string, int32) ([]*stockv1alpha1.Stock, error)
	GetMarketByDate(date string, limit, offset int32, includeZero, ordinaryOnly bool) ([]*stockv1alpha1.Stock, int, error)
	GetAvailableDates(limit int, before string) ([]string, string, string, int, error)
	// GetNextAvailableDate returns the first trading date after `after`
	// (YYYY-MM-DD), or "" when `after` is the latest.
	GetNextAvailableDate(after string) (string, error)
	GetSyncStatus(filter SyncStatusFilter) ([]*shortsv1alpha1.SyncRun, error)
	CleanupStuckSyncRuns() (int, error)
	// GetCrawlRunStatuses returns the residential-crawl health records (migration
	// 000089) the admin jobs dashboard merges into the GCP job list.
	GetCrawlRunStatuses() ([]*CrawlRunStatus, error)

	// Key metrics sync methods
	GetAllStockCodes() ([]string, error)
	StockExists(stockCode string) (bool, error)
	UpdateKeyMetrics(stockCode string, metrics map[string]any) error

	// Enrichment (v2) review workflow methods
	GetTopStocksForEnrichment(limit int32, priority shortsv1alpha1.EnrichmentPriority) ([]*shortsv1alpha1.StockEnrichmentCandidate, error)
	SavePendingEnrichment(enrichmentID, stockCode string, status shortsv1alpha1.EnrichmentStatus, data *shortsv1alpha1.EnrichmentData, quality *shortsv1alpha1.QualityScore) (string, error)
	ListPendingEnrichments(limit int32, offset int32) ([]*shortsv1alpha1.PendingEnrichmentSummary, error)
	GetPendingEnrichment(enrichmentID string) (*shortsv1alpha1.PendingEnrichment, error)
	GetPendingEnrichmentByStockCode(stockCode string) (*shortsv1alpha1.PendingEnrichmentSummary, error)
	ReviewEnrichment(enrichmentID string, approve bool, reviewedBy, reviewNotes string) error
	ApplyEnrichment(stockCode string, data *shortsv1alpha1.EnrichmentData) error

	// Enrichment job methods (async processing)
	CreateEnrichmentJob(stockCode string, force bool) (string, error)
	GetEnrichmentJob(jobID string) (*shortsv1alpha1.EnrichmentJob, error)
	GetActiveEnrichmentJobByStockCode(stockCode string) (*shortsv1alpha1.EnrichmentJob, error)
	UpdateEnrichmentJobStatus(jobID string, status shortsv1alpha1.EnrichmentJobStatus, enrichmentID *string, errorMsg *string) error
	ListEnrichmentJobs(limit, offset int32, status *shortsv1alpha1.EnrichmentJobStatus) ([]*shortsv1alpha1.EnrichmentJob, int32, error)
	ResetStuckJobs(stuckThresholdMinutes int) (int, error) // Reset jobs stuck in processing for > threshold minutes
	CleanupOldCompletedJobs(keepPerStock int) (int, error) // Clean up old completed jobs, keeping only keepPerStock most recent per stock
	UpdateLogoURLs(stockCode, logoGCSURL, logoIconGCSURL string) error
	UpdateLogoURLsWithSVG(stockCode, logoGCSURL, logoIconGCSURL, logoSVGGCSURL, logoSourceURL, logoFormat string) error

	// Enrichment statistics
	GetEnrichmentStats() (*EnrichmentStats, error)

	// API Subscription methods
	GetAPISubscription(userID string) (*APISubscription, error)
	GetAPISubscriptionByCustomer(stripeCustomerID string) (*APISubscription, error)
	UpsertAPISubscription(sub *APISubscription) error
	UpdateAPISubscriptionByCustomer(stripeCustomerID string, update *APISubscriptionUpdate) error
	CreateAlertMonitor(input CreateAlertMonitorInput) (*AlertMonitor, error)
	ListAlertMonitors(userID string, limit, offset int32) ([]*AlertMonitor, int32, error)
	UpdateAlertMonitorStatus(userID, monitorID, status, userEmail string) (*AlertMonitor, error)
	UpdateAlertMonitorThreshold(userID, monitorID string, threshold float64, userEmail string) (*AlertMonitor, error)
	RefreshAlertMonitorEmail(userID, userEmail string) error
	DeleteAlertMonitor(userID, monitorID string) error
	PauseAlertMonitorByID(monitorID string) (*AlertMonitor, bool, error)
	ListAlertEvents(userID, monitorID string, limit, offset int32) ([]*AlertEvent, int32, error)
	CanonicalIndustry(target string) (string, bool, error)
	StockCodeKnown(code string) (bool, error)
	AlertCheckedThrough() (string, error)

	// Weekly report methods
	GetWeeklyReport(weekSlug string) (*WeeklyReport, error)
	ListReports(reportType string, limit int) ([]*ReportListRow, error)

	// Company branding (logo + industry) lookup for report hydration
	GetCompanyBranding(codes []string) (map[string]CompanyBranding, error)

	// Financial highlights from extracted reports
	GetStockFinancialHighlights(stockCodes []string, maxPerStock int) (map[string][]FinancialReportHighlight, error)

	// Person enrichment backfill
	GetStocksForPeopleEnrichment(limit int) ([]StockPeopleBackfillRow, error)
	GetStocksForPeopleReenrichment(limit int, afterStockCode string) ([]StockPeopleBackfillRow, error)
	GetStocksForImageBackfill(limit int, afterStockCode string) ([]StockPeopleBackfillRow, error)
	UpdateKeyPeopleEnriched(stockCode string, keyPeopleJSON []byte) error
	// UpdateKeyPeopleIfEmpty writes key_people only when the served row currently has
	// none (§6.5 additive below-gate people write). Returns true when a row was written.
	UpdateKeyPeopleIfEmpty(stockCode string, keyPeopleJSON []byte) (bool, error)

	// State exposure backfill
	GetStocksForStateExposure(limit int) ([]StateExposureCandidateRow, error)
	UpdateStateExposure(stockCode string, exposureJSON []byte) error

	// News methods
	GetStockNews(stockCode string, limit int32, source, sentiment string) ([]*NewsArticle, int, error)
	GetMarketNews(limit int32, source string, priceSensitiveOnly bool) ([]*NewsArticle, int, error)
	GetRelatedNews(stockCode, articleID string, limit int32) ([]*NewsArticle, error)

	// Editorial Take methods
	GetEditorialTake(slug string) (*EditorialTake, error)
	ListEditorialTakes(limit, offset int32, stockCode string) ([]*EditorialTake, int, error)
	ListEditorialTakesAdmin(limit, offset int32, statusFilter string) ([]*EditorialTake, int, error)
	PublishEditorialTake(slug string) (*EditorialTake, error)
	UpdateEditorialTake(slug string, fields EditorialTakeUpdate) (*EditorialTake, error)
	DeleteEditorialTake(slug string) (bool, error)
	MarkTakeTweetPublished(slug string) (*EditorialTake, error)
	ListTweetPublishQueue(limit int32) ([]*EditorialTake, error)

	// Director trade methods
	GetDirectorTrades(stockCode string, limit int32) ([]*DirectorTrade, int, error)

	// Dividend methods
	GetDividendHistory(stockCode string, years int32) ([]*DividendRecord, int, error)

	// Peer comparison methods
	GetPeerComparison(stockCode string, limit int32) (*PeerComparisonResult, error)

	// Screener methods
	ScreenStocks(filters *shortsv1alpha1.ScreenerFilters, sortField shortsv1alpha1.ScreenerSortField, sortDir shortsv1alpha1.SortDirection, limit, offset int32) ([]*ScreenerStock, int, error)

	// Battleground methods
	GetBattlegroundStocks(view shortsv1alpha1.BattlegroundView, limit, offset int32) ([]*BattlegroundStock, int, error)

	// Bear/bull verdict methods
	GetStockVerdictInputs(productCode string) (*VerdictInputs, error)

	// Stock picker (postgres_strategies.go; plan docs/plans/stock-picker.md §3.2).
	// A missing relation (dev without migrations 000129/000130) yields an
	// empty result, never an error.
	ListStrategyCandidates(ctx context.Context) ([]engine.Candidate, error)
	GetMarketRegime(ctx context.Context, indexCode string) (engine.Regime, error)
	GetStockFundamentals(ctx context.Context, code, periodType string, limit int32) ([]FundamentalsPeriodRow, error)
	GetFundamentalsGrowth(ctx context.Context, code string) (*engine.Growth, error)

	// Fundamentals coverage (postgres_fundamentals.go; plan
	// docs/plans/fundamentals-coverage.md §5.3). Every read tolerates a
	// database without migration 000132 (42P01 / 42703): nil, never an error.
	GetFundamentalsExtras(ctx context.Context, code string) (*FundamentalsExtras, error)
	GetFundamentalsCoverage(ctx context.Context, code string) (*FundamentalsCoverageRow, error)
	GetLatestFilingInputs(ctx context.Context, code string) (*LatestFilingInputs, error)

	// Corporate tax (influence layer) methods
	GetCompanyTaxProfile(productCode string) (*CompanyTaxProfile, error)
	GetIndustryIntelligence(industry string, stockCode string, recordLimit int32) (*IndustryIntelligenceResult, error)

	// Short-seller scoreboard methods
	GetShortCampaignScoreboard(industry string, limit, offset int32) ([]*ShortCampaign, int, *ScoreboardStats, error)

	// Stock graph methods
	GetStockGraph(stockCode string, limit int32) (*StockGraphResult, error)
	GetStockSignals(stockCode string, limit int32) (*StockSignalsResult, error)

	// House-price tracker methods
	GetHousingOverview(regionType string) ([]*HousingMetricRow, error)
	GetHousePriceSeries(regionCode, measure, dwellingType string) (*HousePriceSeriesResult, error)
	ListStateSuburbs(stateCode, query string, limit int32) ([]*SuburbSummaryRow, error)
	GetSuburbIndex(stateCode string) (*SuburbIndexResult, error)
	GetSuburbMetricColumns(stateCode string, metricKeys []string) (*SuburbMetricColumnsResult, error)
	FilterSuburbs(stateCode string, predicates []SuburbMetricPredicateRow) (*SuburbFilterResult, error)
	GetSuburbProfile(salCode string) (*SuburbProfileRow, error)
	GetHousingRegions(regionType, stateCode, query string, limit int32) ([]*HousingRegionRow, error)
	ListSuburbPriceDrops(stateCode, sort string, limit int32) ([]*SuburbPriceDropRow, error)
	ListSuburbDropListings(salCode, regionCode string, windowDays, limit int32) ([]*SuburbDropListingRow, error)
	GetPropertyHistory(addressKey string) (*PropertyHistoryResult, error)
	GetPropertyValuation(addressKey string) (*PropertyValuationRow, error)
	ListAddressPriceDrops(stateCode, sort string, windowDays, limit int32) ([]*AddressPriceDropRow, error)
	GetPriceDropsOverview() ([]*StatePriceDropSummaryRow, error)
	ListAgencyPriceStats(stateCode, sort string, limit int32) ([]*AgencyPriceStatsRow, error)
	GetDropIndexSeries(grain, grainKey, from, to string) ([]*DropIndexPointRow, error)
	// Council hub (postgres_councils.go).
	ListCouncils(stateCode string) ([]*CouncilSummaryRow, error)
	GetCouncilProfile(stateCode, slug string) (*CouncilProfileRow, error)
	GetHousingMVRefresh(mvNames []string) (map[string]HousingMVRefreshRow, error)

	// Register of Members'/Senators' Interests methods
	GetRegisterOverview() (*RegisterOverviewRow, error)
	ListPoliticians(chamber, stateCode, partyAb, query string, limit, offset int32) ([]*PoliticianRow, int32, error)
	GetPolitician(slug string) (*PoliticianRow, []*DeclaredInterestRow, []string, error)
	ListStockPoliticians(stockCode string, currentOnly bool) (string, []*PoliticianRow, []*DeclaredInterestRow, []*PartyCountRow, error)
	ListPoliticianStocks(limit int32, currentOnly bool) ([]*PoliticianStockRollupRow, error)
	ListSuburbPoliticians(salCode string) (string, string, []*PoliticianRow, []*DeclaredInterestRow, error)
	ListStatePoliticianHoldings(stateCode string, limit int32) ([]*PoliticianStockRollupRow, int32, error)
	ListRegisterChanges(since time.Time, kind, stockCode, slug string, itemNo int32, partyAb, chamber string, limit, offset int32) ([]*RegisterChangeRow, int32, error)
	ListShortInterestOverlap(minShortPercent float64, limit int32) ([]*PoliticianStockRollupRow, error)
	GetRegisterAnalytics(topIndustries int32, currentOnly bool) (*RegisterAnalytics, error)
	GetRegisterExplorer() (*RegisterExplorerRow, error)
	ListPoliticianSummaries(chamber, stateCode, partyAb string, itemNo int32, query, sortKey string, limit, offset int32) ([]*PoliticianSummaryRow, int32, error)
	GetPoliticianExplorerProfile(slug string, topIndustries int32) (*PoliticianExplorerProfileRow, error)
	ComparePoliticians(slugA, slugB string) (*PoliticianComparisonRow, error)
	GetRegisterActivity(windowDays int32, filter RegisterActivityFilter) (*RegisterActivityRow, error)
	ListDistinctiveHoldings(slug string) (*DistinctiveHoldingsRow, error)

	// AEC funding layer (migration 000105). A SEPARATE subsystem from the
	// register above: these are the only methods in this interface that return
	// an amount, and they may never read a register_ table.
	GetDonationsOverview(financialYear string, limit int32) (*DonationsOverviewRow, error)
	ListTopDonors(financialYear, partyGroup string, limit, offset int32) (*TopDonorsRow, error)
	ListPartyFunding(partyGroup, financialYear string, limit int32) (*PartyFundingDetailRow, error)
	GetPoliticianFunding(slug string) (*PoliticianFundingRow, error)

	// Register review console — OPERATOR ONLY, never a public read path.
	// A decision here writes register_security_aliases, which is the single
	// input the resolver reads; nothing below publishes anything by itself.
	ListSecurityReviewQueue(limit, offset int32, gateOnly bool) ([]*SecurityQueueRow, int32, int32, error)
	SearchRegisterListings(query string, limit int32) ([]*RegisterListingRow, error)
	DecideSecurityCandidate(candidateNorm, decision, stockCode, aliasKind, note, reviewer string, stopwordConfirmed bool) (int32, error)
	UndoSecurityDecision(candidateNorm string) (bool, error)
	GetRegisterCoverageStats() (*RegisterCoverageRow, error)
	// Per-politician CRM (operator only). Reads go through
	// politician_profile_resolved so a curated value is never bypassed.
	ListPoliticianProfiles(query string, limit, offset int32, duplicatesOnly bool) ([]*PoliticianProfileSummaryRow, int32, int32, error)
	GetPoliticianProfile(slug string) (*PoliticianProfileRow, error)
	CuratePoliticianFact(slug, field string, ordinal int32, action, curatedText, rationale, evidenceURL, curator string) (*ProfileFactRow, error)
	SetPoliticianPhoto(slug, url, licence, author, sourceURL, curator string) error
	MergePoliticians(keepSlug, mergeSlug, evidence, curator string) (int32, error)

	// Economy snapshot methods
	ListEconomicSeries(topic, metric, regionType, regionCode, product string, limit int32, includeInternal bool) ([]*EconomicSeriesRow, error)
	GetEconomicSeries(seriesKeys []string, startPeriod time.Time, maxObservations int32, includeInternal bool) ([]*EconomicSeriesDataRow, error)
	ListSeriesCorrelations(baseSeriesKey string, windowMonths int32, minAbsR float64, limit int32, includeInternal bool) ([]*SeriesCorrelationRow, error)

	// Company state exposure methods
	ListStateCompanies(state string, limit int32) ([]*StateCompanyRow, error)
	GetStateCompanyAggregates() ([]*StateCompanyAggregateRow, error)

	// Event timeline methods
	GetEventTimeline(stockCode string, daysBack, limit int32) ([]*TimelineEventRow, error)

	// Raw query access (used for Algolia sync)
	QueryRowContext(ctx context.Context, query string, args ...any) Row
}

// Broadcast represents a mailing-list broadcast stored in the database.
// JSON tags are camelCase to match the admin REST conventions expected by the web TS client.
type Broadcast struct {
	ID             string     `json:"id"`
	Type           string     `json:"type"`
	Subject        string     `json:"subject"`
	HTMLBody       string     `json:"htmlBody"`
	TextBody       string     `json:"textBody"`
	SourceRef      string     `json:"sourceRef"`
	Status         string     `json:"status"`
	RecipientCount int        `json:"recipientCount"`
	Error          string     `json:"error"`
	CreatedAt      time.Time  `json:"createdAt"`
	SentAt         *time.Time `json:"sentAt"`
}

// Subscriber represents an active newsletter subscriber.
type Subscriber struct {
	ID    string `json:"id"`
	Email string `json:"email"`
}

// StockPeopleBackfillRow represents a stock needing key_people enrichment
type StockPeopleBackfillRow struct {
	StockCode   string
	CompanyName string
	KeyPeople   []byte // Raw JSONB
}

// StateExposureCandidateRow represents a stock needing state exposure enrichment
type StateExposureCandidateRow struct {
	StockCode   string
	CompanyName string
	Industry    string
	Sector      string
	Summary     string
	Description string
}

// EnrichmentStats holds enrichment coverage statistics
type EnrichmentStats struct {
	TotalStocks     int     `json:"total_stocks"`
	Enriched        int     `json:"enriched"`
	PendingReview   int     `json:"pending_review"`
	Failed          int     `json:"failed"`
	Unenriched      int     `json:"unenriched"`
	CoveragePercent float64 `json:"coverage_percent"`
}

// FinancialReportHighlight holds extracted metrics from a single financial report
type FinancialReportHighlight struct {
	ReportTitle string
	ReportType  string
	ReportDate  string
	Metrics     []FinancialMetricEntry
	Digest      string
	Confidence  float64
}

// FinancialMetricEntry represents a single extracted metric
type FinancialMetricEntry struct {
	MetricType string
	SourceText string
	Attributes map[string]string
}

// APISubscription represents a user's API subscription status
type APISubscription struct {
	UserID               string
	UserEmail            string
	StripeCustomerID     string
	StripeSubscriptionID string
	Status               string // active, canceled, past_due, inactive, trialing
	Tier                 string // free, pro, enterprise
	CurrentPeriodStart   *string
	CurrentPeriodEnd     *string
	CancelAtPeriodEnd    bool
	// PastDueSince is when the current past-due run's first failed charge happened.
	// Set only while Status is past_due; nil means no grace (see subscription.PastDueGrace).
	PastDueSince *string
}

// APISubscriptionUpdate represents fields to update on a subscription
type APISubscriptionUpdate struct {
	Status             *string
	Tier               *string
	CurrentPeriodStart *string
	CurrentPeriodEnd   *string
	CancelAtPeriodEnd  *bool
	// PastDueSince is the failure time to start a past-due run from. Used only when
	// Status is set: the row keeps its existing start while it stays past_due, starts
	// one at the first past_due write (from this value, else now), and clears it on any
	// other status. Nil on a past_due write means "start from now".
	PastDueSince *string
	// StripeSubscriptionID is the subscription the row's state describes. Nil or
	// empty leaves the row's id as it is: a blank id never replaces a real one.
	StripeSubscriptionID *string
}

// ErrAlertMonitorExists is returned when a user already has the same active monitor.
var ErrAlertMonitorExists = errors.New("alert monitor already exists")

// MaxActiveAlertMonitors caps the active monitors one user may hold. Every active
// monitor sends its own email, so the cap bounds one account's share of the shared
// send budget and of its own inbox. Paused monitors do not count.
const MaxActiveAlertMonitors = 50

// ErrAlertMonitorLimit is returned when creating or resuming a monitor would take the
// user past MaxActiveAlertMonitors.
var ErrAlertMonitorLimit = errors.New("alert monitor limit reached")

// ErrAlertMonitorNotFound is returned when no monitor has the id for this user. A
// monitor that belongs to someone else is reported the same way, so its existence
// is not revealed.
var ErrAlertMonitorNotFound = errors.New("alert monitor not found")

// ErrAlertMonitorNoThreshold is returned when a level is given to a monitor whose
// condition takes none, such as a director trade.
var ErrAlertMonitorNoThreshold = errors.New("alert monitor takes no threshold")

// AlertMonitor represents a persisted short-interest monitor.
type AlertMonitor struct {
	ID        string
	UserID    string
	UserEmail string
	Scope     string
	Target    string
	Condition string
	Threshold *float64
	Cadence   string
	Status    string
	CreatedAt time.Time
	UpdatedAt time.Time

	// The newest alert event, read with the list. Nil when the monitor has never
	// fired, and on rows read without the event join.
	LastEventReportDate  *string
	LastEventEmailStatus *string
	LastEventAt          *time.Time
}

// AlertEvent is one alert a monitor fired: a row of alert_events.
type AlertEvent struct {
	ID             int64
	MonitorID      string
	Scope          string
	Target         string
	Condition      string
	Threshold      *float64
	Cadence        string
	ReportDate     string // YYYY-MM-DD
	ComparedToDate string // YYYY-MM-DD
	// Payload is the JSON services/pkg/alertevents.Payload the evaluator wrote.
	Payload     []byte
	EmailStatus string
	SentAt      *time.Time
	CreatedAt   time.Time
}

// CreateAlertMonitorInput contains validated alert monitor fields.
type CreateAlertMonitorInput struct {
	UserID    string
	UserEmail string
	Scope     string
	Target    string
	Condition string
	Threshold *float64
	Cadence   string
}

// WeeklyReport represents a weekly short selling report stored in the database
type WeeklyReport struct {
	ID                string
	WeekSlug          string
	ReportDate        string
	PreviousDate      string
	Headline          string
	Summary           string
	Narrative         []byte // JSON
	TopShorted        []byte // JSON
	Risers            []byte // JSON
	Fallers           []byte // JSON
	IndustryBreakdown []byte // JSON (nullable)
	MarketStats       []byte // JSON (nullable)
	FAQs              []byte // JSON (nullable)
	Citations         []byte // JSON (nullable)
	TrendInsights     []byte // JSON (nullable)
	QualityScore      *float64
	LLMModel          *string
	RetryCount        int
	CreatedAt         string
	PublishedAt       *string
}

// CompanyBranding holds display branding for a stock, used to hydrate
// report payloads at read time (logos are never stored in report JSONB).
type CompanyBranding struct {
	LogoURL  string
	Industry string
}

// ReportListRow is a summary row from weekly_reports for archive/index pages.
type ReportListRow struct {
	Slug         string
	Headline     string
	Summary      string
	ReportDate   string
	QualityScore *float64
	MarketStats  []byte // JSON (nullable)
	TopShorted   []byte // JSON (nullable)
}

// StockDataQuery selects and shapes a stock's short-position time series.
//
// A struct rather than positional arguments because the shaping options are
// not orthogonal to each other and are easy to transpose: From/To override
// Period, MaxPoints applies after FullResolution, and a caller passing the
// wrong string in the wrong slot would get a plausible-looking wrong series
// rather than an error.
type StockDataQuery struct {
	ProductCode string

	// Lookback shorthand, used only when From and To are both empty.
	Period string

	// Explicit window, YYYY-MM-DD. From alone runs to the end of the data.
	From string
	To   string

	// Return every stored observation rather than the display bucketing.
	FullResolution bool

	// Cap on returned points after any bucketing; 0 means no cap.
	MaxPoints int32

	// Point-in-time filter, YYYY-MM-DD: drop observations not yet PUBLISHED as
	// at this date. ASIC publishes T+4, so without it a historical query hands
	// back up to four days of data nobody could have had.
	AsOf string
}

// NewsArticle represents a news article from the database
type NewsArticle struct {
	ID                string
	StockCode         string
	Source            string
	Headline          string
	URL               string
	PublishedAt       string
	Sentiment         *string
	RelevanceScore    float64
	IsPriceSensitive  bool
	Summary           *string
	Tags              []byte // JSON
	ImageURL          *string
	SyndicationCount  int32
	SyndicatedSources []string
}

// EditorialTake is a Shorted Take editorial article.
type EditorialTake struct {
	ID               string
	Slug             string
	Headline         string
	StockCode        *string
	BodyMD           string
	Sentiment        *string
	SourceArticleID  *string
	SourceURL        *string
	SourceName       *string
	OGImageURL       *string
	WordCount        *int32
	Model            *string
	PublishedAt      *string
	CreatedAt        string
	HeroImageURL     *string
	InlineImages     []byte // JSONB raw — service layer decodes to []InlineImage
	TweetPublishedAt *string
	Citations        []byte // JSONB raw — service layer decodes to []TakeCitation
	LayoutImages     []byte // JSONB raw — service layer decodes to []LayoutImage
	BodyFormat       string // 'markdown' | 'mdx' — NOT NULL DEFAULT 'markdown'
	Standfirst       *string
	Byline           *string
	HeroCaption      *string
	HeroCredit       *string
}

// TakeCitation matches the proto shape for editorial_takes.citations.
type TakeCitation struct {
	RefID    string `json:"refId"`
	URL      string `json:"url"`
	Source   string `json:"source"`
	Headline string `json:"headline"`
	Date     string `json:"date"`
	Type     string `json:"type"`
}

// EditorialTakeUpdate is the partial-update payload for UpdateEditorialTake.
// Pointer fields = "update if set"; nil = "leave as-is".
type EditorialTakeUpdate struct {
	BodyMD       *string
	Headline     *string
	HeroImageURL *string
	Sentiment    *string
}

// InlineImage matches the proto shape for editorial_takes.inline_images.
type InlineImage struct {
	URL   string `json:"url"`
	Topic string `json:"topic"`
	Alt   string `json:"alt"`
}

// LayoutImage matches the proto shape for editorial_takes.layout_images.
type LayoutImage struct {
	URL              string `json:"url"`
	Style            string `json:"style"`
	Ratio            string `json:"ratio"`
	Brief            string `json:"brief"`
	Caption          string `json:"caption"`
	Placement        string `json:"placement"`
	AnchorAfterBlock int    `json:"anchorAfterBlock"`
}

// DirectorTrade represents a director trade from the database
type DirectorTrade struct {
	ID                string
	StockCode         string
	DirectorName      string
	TradeType         string
	SharesTraded      int64
	PricePerShare     *float64
	TotalValue        *float64
	TradeDate         string
	AnnouncementURL   *string
	SecurityClass     string
	ChangeDescription string
	FilingID          string
	FormPage          int32
}

// DividendRecord represents a dividend payment from the database
type DividendRecord struct {
	ID                 string
	StockCode          string
	ExDate             string
	PaymentDate        *string
	AmountPerShare     float64
	FrankingPercentage float64
	DividendType       string
}

// PeerStock represents a peer stock for comparison
type PeerStock struct {
	StockCode            string
	CompanyName          string
	Industry             string
	ShortPositionPercent float64
	MarketCap            float64
	PERatio              float64
	DividendYield        float64
	PriceChange1M        float64
	LogoUrl              string
}

// PeerComparisonResult holds the subject stock and its peers
type PeerComparisonResult struct {
	Subject  *PeerStock
	Peers    []*PeerStock
	Industry string
}

// GraphPersonRow represents a person connected to a stock, with their other company roles
type GraphPersonRow struct {
	Name        string
	Role        string
	ImageURL    string
	LinkedInURL string
	AlsoAt      []string // OTHER stock codes this person is connected to
}

// GraphPeerRow represents a semantically similar company
type GraphPeerRow struct {
	StockCode   string
	CompanyName string
	Industry    string
	Similarity  float64
}

// StockGraphResult holds the full graph result for a stock
type StockGraphResult struct {
	People           []*GraphPersonRow
	SimilarCompanies []*GraphPeerRow
}

// StockSignalRow represents a single reputation/risk signal for a stock.
type StockSignalRow struct {
	Polarity   string // 'adverse' | 'positive'
	Kind       string
	Headline   string
	Detail     string
	EventDate  string
	Severity   string
	Confidence float64
	Citations  []string
}

// StockSignalsResult holds adverse + positive signals for a stock.
type StockSignalsResult struct {
	Adverse  []*StockSignalRow
	Positive []*StockSignalRow
}

// TimelineEventRow holds a single event from any source for the event timeline
type TimelineEventRow struct {
	Date             string // YYYY-MM-DD
	Type             string // 'announcement' | 'director_trade' | 'news' | 'short_spike'
	Title            string
	Detail           string
	URL              string
	Sentiment        string
	IsPriceSensitive bool
}

func NewStore(config Config) (Store, error) {
	switch config.StorageBackend {
	case PostgresStore:
		return newPostgresStore(config)
	default:
		return nil, fmt.Errorf("unsupported storage backend: %s", config.StorageBackend)
	}
}
