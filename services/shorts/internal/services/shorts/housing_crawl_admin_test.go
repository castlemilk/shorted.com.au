package shorts

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	sdkauth "github.com/modelcontextprotocol/go-sdk/auth"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/castlemilk/shorted.com.au/services/pkg/housingcrawl"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/brandbrain"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/housingcrawlstatus"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/mcp"
	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
)

const (
	housingCrawlTestSecret = "housing-crawl-test-secret"
	housingCrawlFleetToken = "housing-crawl-fleet-secret"
)

var housingCrawlTestNow = time.Date(2026, 12, 5, 4, 3, 2, 0, time.UTC)

type housingAdminSourceFake struct {
	deps  housingcrawlstatus.Dependencies
	calls atomic.Int32
}

func (f *housingAdminSourceFake) HousingCrawlDependencies(context.Context, string) housingcrawlstatus.Dependencies {
	f.calls.Add(1)
	return f.deps
}

type housingAdminFleetFake struct {
	rigs    []brandbrain.Rig
	now     *time.Time
	summary []brandbrain.StatusSourceCount
	err     error
}

func (f *housingAdminFleetFake) ListRigs(context.Context) (*brandbrain.RigList, error) {
	if f.err != nil {
		return nil, f.err
	}
	return &brandbrain.RigList{Rigs: f.rigs, ServerTime: f.now}, nil
}

func (f *housingAdminFleetFake) ListCrawlJobs(context.Context, brandbrain.CrawlJobQuery) (*brandbrain.CrawlJobsPage, error) {
	if f.err != nil {
		return nil, f.err
	}
	return &brandbrain.CrawlJobsPage{Summary: brandbrain.CrawlJobSummary{ByStatusSource: f.summary}}, nil
}

type housingAdminCatalogFake struct {
	rows []housingcrawl.FreshnessRow
	err  error
}

func (f *housingAdminCatalogFake) CrawlCatalogFreshness(context.Context) ([]housingcrawl.FreshnessRow, error) {
	return f.rows, f.err
}

type housingAdminIngestFake struct{ err error }

func (f *housingAdminIngestFake) CrawlDispatchStatus(context.Context) (int64, int64, int64, error) {
	return 0, 0, 0, f.err
}
func (f *housingAdminIngestFake) CrawlLatestAcceptedReceipt(context.Context) (time.Time, bool, error) {
	return time.Time{}, false, f.err
}
func (f *housingAdminIngestFake) ReceiptGroups(context.Context, time.Time) ([]housingcrawlstatus.ReceiptGroup, error) {
	return nil, f.err
}
func (f *housingAdminIngestFake) QuarantineReasons(context.Context, time.Time) ([]housingcrawlstatus.QuarantineReason, error) {
	return nil, f.err
}
func (f *housingAdminIngestFake) FinalizeWatermark(context.Context) (time.Time, time.Time, bool, error) {
	return time.Time{}, time.Time{}, false, f.err
}

type housingAdminSchedulerFake struct{ err error }

func (f *housingAdminSchedulerFake) CrawlSchedules(context.Context) ([]housingcrawlstatus.Schedule, error) {
	return nil, f.err
}

func housingAdminTestHandler(source housingCrawlStatusSource) http.HandlerFunc {
	return newHousingCrawlAdminHandler(source, func() time.Time { return housingCrawlTestNow }, func(string) string { return "" })
}

func housingAdminRequest(handler http.Handler, method, path string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, nil)
	for name, value := range headers {
		req.Header.Set(name, value)
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	return recorder
}

func decodeHousingAdminResponse(t *testing.T, recorder *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var decoded map[string]any
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &decoded), recorder.Body.String())
	return decoded
}

func TestHousingCrawlAdminAuthFailuresReadNothing(t *testing.T) {
	for _, test := range []struct {
		name       string
		secret     string
		env        string
		headers    map[string]string
		wantStatus int
	}{
		{name: "missing secret header", secret: housingCrawlTestSecret, wantStatus: http.StatusUnauthorized},
		{name: "wrong bearer", secret: housingCrawlTestSecret, headers: map[string]string{"Authorization": "Bearer wrong"}, wantStatus: http.StatusUnauthorized},
		{name: "wrong internal secret", secret: housingCrawlTestSecret, headers: map[string]string{"x-internal-secret": "wrong"}, wantStatus: http.StatusUnauthorized},
		{name: "production without configured secret", env: "production", wantStatus: http.StatusForbidden},
	} {
		t.Run(test.name, func(t *testing.T) {
			t.Setenv("INTERNAL_SERVICE_SECRET", test.secret)
			t.Setenv("ENV", test.env)
			t.Setenv("ENVIRONMENT", "")
			source := &housingAdminSourceFake{}
			handler := adminAuthMiddleware(housingAdminTestHandler(source))

			recorder := housingAdminRequest(handler, http.MethodGet, housingCrawlAdminPath, test.headers)

			assert.Equal(t, test.wantStatus, recorder.Code)
			assert.Zero(t, source.calls.Load(), "an auth refusal must not resolve or read any source")
		})
	}
}

func TestHousingCrawlHTTPAcceptsBothInternalCredentialsAndGETOnly(t *testing.T) {
	for _, test := range []struct {
		name    string
		headers map[string]string
	}{
		{name: "bearer", headers: map[string]string{"Authorization": "Bearer " + housingCrawlTestSecret}},
		{name: "internal secret", headers: map[string]string{"x-internal-secret": housingCrawlTestSecret}},
	} {
		t.Run(test.name, func(t *testing.T) {
			t.Setenv("INTERNAL_SERVICE_SECRET", housingCrawlTestSecret)
			t.Setenv("ENV", "test")
			source := &housingAdminSourceFake{deps: housingcrawlstatus.Dependencies{Catalog: &housingAdminCatalogFake{rows: []housingcrawl.FreshnessRow{}}}}
			handler := adminAuthMiddleware(newHousingCrawlAdminHandler(source,
				func() time.Time { return housingCrawlTestNow },
				func(key string) string {
					if key == "CRAWL_DELTA_TTL_HOURS" {
						return "36"
					}
					return ""
				}))

			recorder := housingAdminRequest(handler, http.MethodGet, housingCrawlAdminPath, test.headers)

			require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
			assert.Equal(t, "application/json", recorder.Header().Get("Content-Type"))
			assert.Equal(t, "no-store", recorder.Header().Get("Cache-Control"))
			decoded := decodeHousingAdminResponse(t, recorder)
			assert.Equal(t, housingCrawlTestNow.Format(time.RFC3339), decoded["generated_at"])
			coverage, ok := decoded["coverage"].(map[string]any)
			require.True(t, ok)
			assert.Equal(t, float64(36), coverage["ttl_hours"], "HTTP and MCP must use the shared TTL parser")
			assert.Equal(t, int32(1), source.calls.Load())
		})
	}

	t.Run("POST is refused before a source read", func(t *testing.T) {
		t.Setenv("INTERNAL_SERVICE_SECRET", housingCrawlTestSecret)
		t.Setenv("ENV", "test")
		source := &housingAdminSourceFake{}
		handler := adminAuthMiddleware(housingAdminTestHandler(source))
		recorder := housingAdminRequest(handler, http.MethodPost, housingCrawlAdminPath,
			map[string]string{"Authorization": "Bearer " + housingCrawlTestSecret})
		assert.Equal(t, http.StatusMethodNotAllowed, recorder.Code)
		assert.Equal(t, http.MethodGet, recorder.Header().Get("Allow"))
		assert.Zero(t, source.calls.Load())
	})

	t.Run("OPTIONS has no writer", func(t *testing.T) {
		t.Setenv("INTERNAL_SERVICE_SECRET", housingCrawlTestSecret)
		t.Setenv("ENV", "test")
		source := &housingAdminSourceFake{}
		handler := adminAuthMiddleware(housingAdminTestHandler(source))
		recorder := housingAdminRequest(handler, http.MethodOptions, housingCrawlAdminPath,
			map[string]string{"Authorization": "Bearer " + housingCrawlTestSecret})
		assert.Equal(t, http.StatusMethodNotAllowed, recorder.Code)
		assert.Zero(t, source.calls.Load())
	})
}

func TestHousingCrawlHTTPPartialSourceFailuresRemainHTTP200(t *testing.T) {
	t.Setenv("INTERNAL_SERVICE_SECRET", housingCrawlTestSecret)
	t.Setenv("ENV", "test")
	rawFailure := "RAW_HTTP_SOURCE_FAILURE 12 Smith Street $900k https://portal.invalid"
	source := &housingAdminSourceFake{deps: housingcrawlstatus.Dependencies{
		Rigs:      &housingAdminFleetFake{err: errors.New(rawFailure)},
		Queue:     &housingAdminFleetFake{err: errors.New(rawFailure)},
		Catalog:   &housingAdminCatalogFake{err: errors.New(rawFailure)},
		Ingest:    &housingAdminIngestFake{err: errors.New(rawFailure)},
		Scheduler: &housingAdminSchedulerFake{err: errors.New(rawFailure)},
	}}
	handler := adminAuthMiddleware(housingAdminTestHandler(source))

	recorder := housingAdminRequest(handler, http.MethodGet, housingCrawlAdminPath,
		map[string]string{"x-internal-secret": housingCrawlTestSecret})

	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	assert.Equal(t, "no-store", recorder.Header().Get("Cache-Control"))
	decoded := decodeHousingAdminResponse(t, recorder)
	assert.Equal(t, false, decoded["complete"])
	for _, section := range []string{"rigs", "queue", "coverage", "ingest", "schedules"} {
		value, present := decoded[section]
		assert.True(t, present, "failed section %s must remain explicitly null", section)
		assert.Nil(t, value, "failed section %s", section)
	}
	notes, ok := decoded["notes"].([]any)
	require.True(t, ok)
	assert.NotEmpty(t, notes)
	sources, ok := decoded["sources"].([]any)
	require.True(t, ok)
	require.Len(t, sources, 4)
	for _, rawSource := range sources {
		sourceStatus, ok := rawSource.(map[string]any)
		require.True(t, ok)
		assert.Equal(t, "degraded", sourceStatus["status"])
	}
	for _, leaked := range []string{"RAW_HTTP_SOURCE_FAILURE", "12 Smith Street", "$900k", "portal.invalid"} {
		assert.NotContains(t, recorder.Body.String(), leaked)
	}
}

func TestHousingCrawlHTTPRegistersOnlyTheExactAdminPath(t *testing.T) {
	t.Setenv("INTERNAL_SERVICE_SECRET", housingCrawlTestSecret)
	t.Setenv("ENV", "test")
	source := &housingAdminSourceFake{}
	mux := http.NewServeMux()
	registerHousingCrawlAdminRoute(mux, source, func() time.Time { return housingCrawlTestNow }, func(string) string { return "" })

	recorder := housingAdminRequest(mux, http.MethodGet, housingCrawlAdminPath,
		map[string]string{"Authorization": "Bearer " + housingCrawlTestSecret})
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	assert.Equal(t, int32(1), source.calls.Load())

	for _, path := range []string{housingCrawlAdminPath + "/", "/api/admin/housing-crawl/anything", "/api/admin/housing"} {
		recorder = housingAdminRequest(mux, http.MethodGet, path,
			map[string]string{"Authorization": "Bearer " + housingCrawlTestSecret})
		assert.Equal(t, http.StatusNotFound, recorder.Code, path)
	}
	assert.Equal(t, int32(1), source.calls.Load(), "no arbitrary admin path may reach the source")
}

// housingAdminStoreFake is the actual services-side store view used by the
// parity test. Its embedded Store panics on any unexpected, wider read.
type housingAdminStoreFake struct {
	shortsstore.Store
	catalog   []housingcrawl.FreshnessRow
	groups    []shortsstore.CrawlReceiptGroup
	reasons   []shortsstore.CrawlReasonCount
	latest    time.Time
	watermark time.Time
	updated   time.Time
}

func (f *housingAdminStoreFake) CrawlCatalogFreshness(context.Context) ([]housingcrawl.FreshnessRow, error) {
	return f.catalog, nil
}
func (f *housingAdminStoreFake) CrawlDispatchStatus(context.Context) (int64, int64, int64, error) {
	return 8, 3, 2, nil
}
func (f *housingAdminStoreFake) CrawlLatestAcceptedReceipt(context.Context) (time.Time, bool, error) {
	return f.latest, true, nil
}
func (f *housingAdminStoreFake) CrawlDispatchOpen(context.Context) (int64, int64, error) {
	return 8, 3, nil
}
func (f *housingAdminStoreFake) CrawlReceiptGroups(context.Context, time.Time, string, []string) ([]shortsstore.CrawlReceiptGroup, error) {
	return f.groups, nil
}
func (f *housingAdminStoreFake) CrawlQuarantineReasons(context.Context, time.Time, string) ([]shortsstore.CrawlReasonCount, error) {
	return f.reasons, nil
}
func (f *housingAdminStoreFake) CrawlFinalizeWatermark(context.Context) (time.Time, time.Time, bool, error) {
	return f.watermark, f.updated, true, nil
}
func (f *housingAdminStoreFake) CrawlDispatchForRun(context.Context, string) ([]shortsstore.CrawlDispatchRow, error) {
	return nil, nil
}
func (f *housingAdminStoreFake) CrawlOpenDispatchForSuburb(context.Context, string) ([]shortsstore.CrawlDispatchRow, error) {
	return nil, nil
}
func (f *housingAdminStoreFake) CrawlDispatchForJob(context.Context, string) (*shortsstore.CrawlDispatchRow, error) {
	return nil, nil
}
func (f *housingAdminStoreFake) CrawlReceiptsForJob(context.Context, string) ([]shortsstore.CrawlReceipt, error) {
	return nil, nil
}
func (f *housingAdminStoreFake) CrawlQuarantineForJob(context.Context, string) ([]shortsstore.CrawlQuarantineEntry, error) {
	return nil, nil
}

func housingCrawlParitySource(t *testing.T) (*adminMCPSource, *[]string, *[]string, *[]string) {
	t.Helper()
	var mu sync.Mutex
	operators := []string{}
	tokens := []string{}
	fleetServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		operators = append(operators, r.Header.Get("X-Fleet-Operator"))
		tokens = append(tokens, r.Header.Get("X-Fleet-Ops-Token"))
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/v1/fleet/rigs":
			_, _ = io.WriteString(w, `{
				"server_time":"2026-12-05T04:03:02Z",
				"rigs":[{
					"id":"rig-1","version":"1.2.3","liveness":"online",
					"resources":{"housing_crawl":{
						"state":"running",
						"in_flight":{"job":"drain","phase":"sweeping","round":2,"counts":{"listings":512}},
						"jobs":{"drain":{"enabled":true,"last":{"outcome":"complete","counts":{"listings":512}}}},
						"portals":[{"source":"rea","state":"closed"}],
						"ingest":{"probe":"ok"}
					}}
				}]
			}`)
		case "/api/v1/fleet/crawl-jobs":
			assert.Equal(t, "housing", r.URL.Query().Get("kind"))
			assert.Equal(t, "1", r.URL.Query().Get("limit"))
			_, _ = io.WriteString(w, `{
				"jobs":[{
					"id":"job-hostile","kind":"housing","status":"failed",
					"error_message":"RAW_JOB_ERROR 12 Smith Street $900k https://portal.invalid/listing",
					"result_summary":{
						"property_listings":[{"display_address":"12 Smith Street","listing_url":"https://portal.invalid/listing","price_display":"$900k"}],
						"listing_rows":[{"addresses":["12 Smith Street"],"prices":["$900k"]}],
						"credentials":"RAW_CREDENTIAL",
						"error":"RAW_RESULT_ERROR",
						"raw_error":"RAW_RESULT_ERROR"
					}
				}],
				"summary":{"by_status_source":[
					{"status":"pending","source":"rea","count":7},
					{"status":"RAW_QUEUE_STATUS","source":"RAW_PORTAL_CONTENT","count":1}
				]}
			}`)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(fleetServer.Close)
	fleet, err := brandbrain.NewFleetTestClient(fleetServer.URL, housingCrawlFleetToken, 5*time.Second)
	require.NoError(t, err)

	latest := time.Date(2026, 12, 5, 3, 0, 0, 0, time.UTC)
	watermark := time.Date(2026, 12, 5, 2, 0, 0, 0, time.UTC)
	updated := time.Date(2026, 12, 5, 2, 30, 0, 0, time.UTC)
	store := &housingAdminStoreFake{
		catalog: []housingcrawl.FreshnessRow{
			{Target: housingcrawl.Target{Suburb: "bondi", State: "NSW", Postcode: "2026"}},
			{Target: housingcrawl.Target{Suburb: "st-kilda", State: "VIC", Postcode: "3182"}},
		},
		groups: []shortsstore.CrawlReceiptGroup{
			{Source: "rea", AppliedStatus: "SWEEP_STATUS_COMPLETE", Suburb: "bondi", Count: 5},
			{Source: "domain", AppliedStatus: "SWEEP_STATUS_PARTIAL", Suburb: "st-kilda", Count: 2},
		},
		reasons:   []shortsstore.CrawlReasonCount{{Reason: "mass_delist", Count: 1}},
		latest:    latest,
		watermark: watermark,
		updated:   updated,
	}
	verifiedUsers := []string{}
	source := &adminMCPSource{
		server:     &ShortsServer{store: NewStoreAdapter(store)},
		crawlFleet: fleet,
		verifiedEmail: func(_ context.Context, userID string) (string, error) {
			verifiedUsers = append(verifiedUsers, userID)
			return "oauth-parity@example.test", nil
		},
	}
	return source, &operators, &tokens, &verifiedUsers
}

func callHousingCrawlStatusMCP(t *testing.T, handler http.Handler) (map[string]any, string) {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	req, err := http.NewRequest(http.MethodPost, server.URL+"/mcp/admin", strings.NewReader(
		`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"housing_crawl_status","arguments":{}}}`))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("Authorization", "Bearer parity-oauth-token")
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(raw))

	payload := string(raw)
	if strings.Contains(payload, "data: ") {
		lines := []string{}
		for _, line := range strings.Split(payload, "\n") {
			if data, ok := strings.CutPrefix(line, "data: "); ok {
				lines = append(lines, data)
			}
		}
		payload = strings.Join(lines, "")
	}
	var envelope struct {
		Result *struct {
			IsError           bool           `json:"isError"`
			StructuredContent map[string]any `json:"structuredContent"`
		} `json:"result"`
		Error json.RawMessage `json:"error"`
	}
	require.NoError(t, json.Unmarshal([]byte(payload), &envelope), payload)
	require.Nil(t, envelope.Error, payload)
	require.NotNil(t, envelope.Result, payload)
	require.False(t, envelope.Result.IsError, payload)
	require.NotNil(t, envelope.Result.StructuredContent, payload)
	return envelope.Result.StructuredContent, string(raw)
}

func TestCrawlStatusHTTPParityUsesOneClosedCanonicalModel(t *testing.T) {
	source, operators, tokens, verifiedUsers := housingCrawlParitySource(t)
	adminHandler := mcp.AdminHandler(source)
	fixedClockTransport := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := mcp.WithCrawlStatusTime(r.Context(), housingCrawlTestNow)
		adminHandler.ServeHTTP(w, r.WithContext(ctx))
	})
	mcpHandler := sdkauth.RequireBearerToken(
		func(context.Context, string, *http.Request) (*sdkauth.TokenInfo, error) {
			return &sdkauth.TokenInfo{UserID: "oauth-parity-user", Scopes: []string{mcp.ScopeCrawlRead}, Expiration: time.Now().Add(time.Hour)}, nil
		},
		&sdkauth.RequireBearerTokenOptions{},
	)(fixedClockTransport)
	mcpDecoded, mcpRaw := callHousingCrawlStatusMCP(t, mcpHandler)

	// Both real transports receive the same fixed clock; neither response's
	// generated_at is copied from the other to manufacture equality.
	t.Setenv("INTERNAL_SERVICE_SECRET", housingCrawlTestSecret)
	t.Setenv("ENV", "test")
	httpHandler := adminAuthMiddleware(newHousingCrawlAdminHandler(source,
		func() time.Time { return housingCrawlTestNow }, func(string) string { return "" }))
	recorder := housingAdminRequest(httpHandler, http.MethodGet, housingCrawlAdminPath,
		map[string]string{"Authorization": "Bearer " + housingCrawlTestSecret})
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	assert.Equal(t, "application/json", recorder.Header().Get("Content-Type"))
	assert.Equal(t, "no-store", recorder.Header().Get("Cache-Control"))
	httpDecoded := decodeHousingAdminResponse(t, recorder)

	require.Equal(t, mcpDecoded, httpDecoded, "MCP and HTTP must be byte-model equivalent after JSON decoding")
	assert.Equal(t, housingCrawlTestNow.Format(time.RFC3339), mcpDecoded["generated_at"])
	assert.Equal(t, housingCrawlTestNow.Format(time.RFC3339), httpDecoded["generated_at"])
	assertHousingCrawlCanonicalJSON(t, mcpDecoded)
	assertHousingCrawlCanonicalJSON(t, httpDecoded)
	assertHousingCrawlForbiddenKeysAbsent(t, mcpDecoded, "$")
	assertHousingCrawlForbiddenKeysAbsent(t, httpDecoded, "$")
	for _, raw := range []string{mcpRaw, recorder.Body.String()} {
		assert.Contains(t, raw, `"listings":512`, "the valid numeric counts.listings value must survive")
		assertHousingCrawlHostileValuesAbsent(t, raw)
	}

	// MCP resolves the verified OAuth address for BrandBrain attribution. The
	// internal-secret HTTP read sends no operator and never calls that resolver.
	require.Len(t, *operators, 4, "two BrandBrain reads per transport")
	for _, operator := range (*operators)[:2] {
		assert.Equal(t, "shorted-admin:oauth-parity@example.test", operator)
	}
	for _, operator := range (*operators)[2:] {
		assert.Empty(t, operator, "an internal-secret request is not a Firebase user")
	}
	for _, token := range *tokens {
		assert.Equal(t, housingCrawlFleetToken, token)
	}
	assert.Equal(t, []string{"oauth-parity-user"}, *verifiedUsers,
		"only MCP may resolve an OAuth user; HTTP must not manufacture a verified email")
}

func assertHousingCrawlHostileValuesAbsent(t *testing.T, raw string) {
	t.Helper()
	for _, forbidden := range []string{
		"property_listings", "listing_rows", "display_address", "listing_url", "price_display", "addresses", "prices", "credentials", "raw_error",
		"12 Smith Street", "$900k", "portal.invalid", "RAW_CREDENTIAL", "RAW_JOB_ERROR", "RAW_RESULT_ERROR", "RAW_QUEUE_STATUS", "RAW_PORTAL_CONTENT",
		housingCrawlFleetToken,
	} {
		assert.NotContains(t, raw, forbidden)
	}
}

func assertHousingCrawlForbiddenKeysAbsent(t *testing.T, value any, path string) {
	t.Helper()
	switch typed := value.(type) {
	case map[string]any:
		for key, child := range typed {
			assert.NotContains(t, []string{"property_listings", "listing_rows", "display_address", "listing_url", "price_display", "addresses", "prices", "credentials", "raw_error", "error", "error_message"}, key, "%s.%s", path, key)
			assertHousingCrawlForbiddenKeysAbsent(t, child, path+"."+key)
		}
	case []any:
		for _, child := range typed {
			assertHousingCrawlForbiddenKeysAbsent(t, child, path+"[]")
		}
	}
}

// These are the same recursive per-section allowlists as the canonical Task 5
// tests. Numeric scalars are valid anywhere they are allowed; listing arrays
// and raw content objects are not smuggled in under a generic map.
type housingAdminJSONKind int

const (
	housingAdminScalar housingAdminJSONKind = iota
	housingAdminObject
	housingAdminArray
	housingAdminClosedMap
)

type housingAdminJSONShape struct {
	kind   housingAdminJSONKind
	fields map[string]housingAdminJSONShape
	elem   *housingAdminJSONShape
}

func housingAdminScalarShape() housingAdminJSONShape {
	return housingAdminJSONShape{kind: housingAdminScalar}
}
func housingAdminObjectShape(fields map[string]housingAdminJSONShape) housingAdminJSONShape {
	return housingAdminJSONShape{kind: housingAdminObject, fields: fields}
}
func housingAdminArrayShape(elem housingAdminJSONShape) housingAdminJSONShape {
	return housingAdminJSONShape{kind: housingAdminArray, elem: &elem}
}
func housingAdminClosedMapShape() housingAdminJSONShape {
	return housingAdminJSONShape{kind: housingAdminClosedMap}
}

var housingAdminCountsShape = housingAdminObjectShape(map[string]housingAdminJSONShape{
	"claimed": housingAdminScalarShape(), "succeeded": housingAdminScalarShape(), "failed": housingAdminScalarShape(),
	"deferred": housingAdminScalarShape(), "blocked": housingAdminScalarShape(), "listings": housingAdminScalarShape(),
})

var housingAdminCanonicalShape = housingAdminObjectShape(map[string]housingAdminJSONShape{
	"generated_at": housingAdminScalarShape(), "complete": housingAdminScalarShape(), "notes": housingAdminArrayShape(housingAdminScalarShape()),
	"sources": housingAdminArrayShape(housingAdminObjectShape(map[string]housingAdminJSONShape{"name": housingAdminScalarShape(), "status": housingAdminScalarShape(), "detail": housingAdminScalarShape()})),
	"rigs": housingAdminArrayShape(housingAdminObjectShape(map[string]housingAdminJSONShape{
		"rig_id": housingAdminScalarShape(), "version": housingAdminScalarShape(), "liveness": housingAdminScalarShape(), "last_heartbeat_at": housingAdminScalarShape(), "server_time": housingAdminScalarShape(),
		"state": housingAdminScalarShape(), "collector": housingAdminObjectShape(map[string]housingAdminJSONShape{"revision": housingAdminScalarShape(), "modified": housingAdminScalarShape(), "drift": housingAdminScalarShape()}),
		"env":           housingAdminObjectShape(map[string]housingAdminJSONShape{"chrome": housingAdminScalarShape(), "driver": housingAdminScalarShape()}),
		"drain_enabled": housingAdminScalarShape(), "drain_hold": housingAdminScalarShape(), "drain_next_run_at": housingAdminScalarShape(), "drain_retry_at": housingAdminScalarShape(),
		"last_drain": housingAdminObjectShape(map[string]housingAdminJSONShape{"outcome": housingAdminScalarShape(), "exit_code": housingAdminScalarShape(), "finished_at": housingAdminScalarShape(), "dry_run": housingAdminScalarShape(), "counts": housingAdminCountsShape}),
		"in_flight":  housingAdminObjectShape(map[string]housingAdminJSONShape{"job": housingAdminScalarShape(), "phase": housingAdminScalarShape(), "round": housingAdminScalarShape(), "last_progress_at": housingAdminScalarShape(), "counts": housingAdminCountsShape}),
		"portals": housingAdminArrayShape(housingAdminObjectShape(map[string]housingAdminJSONShape{
			"source": housingAdminScalarShape(), "state": housingAdminScalarShape(), "status": housingAdminScalarShape(), "blocked": housingAdminScalarShape(), "consecutive_blocked": housingAdminScalarShape(),
			"backoff_seconds": housingAdminScalarShape(), "open_until": housingAdminScalarShape(), "updated_at": housingAdminScalarShape(),
		})),
		"portals_state": housingAdminScalarShape(), "alarm": housingAdminClosedMapShape(),
		"ingest": housingAdminObjectShape(map[string]housingAdminJSONShape{"probe": housingAdminScalarShape(), "last_ok_at": housingAdminScalarShape(), "last_error_code": housingAdminScalarShape()}),
	})),
	"queue": housingAdminObjectShape(map[string]housingAdminJSONShape{
		"measure": housingAdminScalarShape(), "current_catalog": housingAdminScalarShape(),
		"by_status_source": housingAdminArrayShape(housingAdminObjectShape(map[string]housingAdminJSONShape{"status": housingAdminScalarShape(), "source": housingAdminScalarShape(), "count": housingAdminScalarShape()})),
	}),
	"coverage": housingAdminObjectShape(map[string]housingAdminJSONShape{
		"observed_at": housingAdminScalarShape(), "ttl_hours": housingAdminScalarShape(), "catalog_total": housingAdminScalarShape(), "observed": housingAdminScalarShape(), "never_observed": housingAdminScalarShape(),
		"fresh": housingAdminScalarShape(), "stale": housingAdminScalarShape(), "freshest_age_seconds": housingAdminScalarShape(), "median_age_seconds": housingAdminScalarShape(), "oldest_age_seconds": housingAdminScalarShape(),
		"by_state": housingAdminArrayShape(housingAdminObjectShape(map[string]housingAdminJSONShape{
			"state": housingAdminScalarShape(), "catalog_total": housingAdminScalarShape(), "observed": housingAdminScalarShape(), "never_observed": housingAdminScalarShape(), "fresh": housingAdminScalarShape(), "stale": housingAdminScalarShape(),
		})),
	}),
	"ingest": housingAdminObjectShape(map[string]housingAdminJSONShape{
		"dispatch_open": housingAdminScalarShape(), "dispatch_expiring_within_24h": housingAdminScalarShape(), "dispatch_expired": housingAdminScalarShape(),
		"receipts_last_1h":           housingAdminArrayShape(housingAdminObjectShape(map[string]housingAdminJSONShape{"source": housingAdminScalarShape(), "applied_status": housingAdminScalarShape(), "count": housingAdminScalarShape()})),
		"receipts_last_24h":          housingAdminArrayShape(housingAdminObjectShape(map[string]housingAdminJSONShape{"source": housingAdminScalarShape(), "applied_status": housingAdminScalarShape(), "count": housingAdminScalarShape()})),
		"quarantine_last_24h":        housingAdminArrayShape(housingAdminObjectShape(map[string]housingAdminJSONShape{"reason": housingAdminScalarShape(), "count": housingAdminScalarShape()})),
		"latest_accepted_receipt_at": housingAdminScalarShape(), "finalize_watermark": housingAdminScalarShape(), "finalize_updated_at": housingAdminScalarShape(),
	}),
	"schedules": housingAdminArrayShape(housingAdminObjectShape(map[string]housingAdminJSONShape{
		"name": housingAdminScalarShape(), "state": housingAdminScalarShape(), "schedule_human": housingAdminScalarShape(), "last_attempt_at": housingAdminScalarShape(), "last_status": housingAdminScalarShape(),
	})),
})

func assertHousingCrawlCanonicalJSON(t *testing.T, decoded map[string]any) {
	t.Helper()
	assertHousingCrawlJSONShape(t, decoded, housingAdminCanonicalShape, "$")
}

func assertHousingCrawlJSONShape(t *testing.T, value any, shape housingAdminJSONShape, path string) {
	t.Helper()
	if value == nil {
		return
	}
	switch shape.kind {
	case housingAdminScalar:
		_, objectValue := value.(map[string]any)
		_, arrayValue := value.([]any)
		assert.False(t, objectValue || arrayValue, "%s must be scalar or null, got %T", path, value)
	case housingAdminObject:
		objectValue, ok := value.(map[string]any)
		require.True(t, ok, "%s must be an object or null, got %T", path, value)
		for key, child := range objectValue {
			childShape, allowed := shape.fields[key]
			if !assert.True(t, allowed, "%s contains unexpected key %q", path, key) {
				continue
			}
			assertHousingCrawlJSONShape(t, child, childShape, path+"."+key)
		}
	case housingAdminArray:
		arrayValue, ok := value.([]any)
		require.True(t, ok, "%s must be an array or null, got %T", path, value)
		for _, child := range arrayValue {
			assertHousingCrawlJSONShape(t, child, *shape.elem, path+"[]")
		}
	case housingAdminClosedMap:
		objectValue, ok := value.(map[string]any)
		require.True(t, ok, "%s must be a closed scalar map or null, got %T", path, value)
		for key, child := range objectValue {
			assertHousingCrawlJSONShape(t, child, housingAdminScalarShape(), path+"."+key)
		}
	}
}
