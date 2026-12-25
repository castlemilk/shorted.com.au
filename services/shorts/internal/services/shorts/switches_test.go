package shorts

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"connectrpc.com/connect"
	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	shortsv1alpha1 "github.com/castlemilk/shorted.com.au/services/gen/proto/go/shorts/v1alpha1"
	"github.com/castlemilk/shorted.com.au/services/gen/proto/go/shorts/v1alpha1/shortsv1alpha1connect"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/mcp"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/services/shorts/mocks"
	shortsstore "github.com/castlemilk/shorted.com.au/services/shorts/internal/store/shorts"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/switches"
)

// withOff sends the edge worker's header on every request of a client.
type withOff string

func (off withOff) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set(switches.Header, string(off))
	return http.DefaultTransport.RoundTrip(r)
}

// What the edge worker names in its header is off by every way in: RPC, REST and MCP. All
// through rootHandler, the chain production serves.
func TestSwitchedOffAtTheEdge(t *testing.T) {
	// No EXPECT at all: reading the store for something switched off is a failure.
	store := mocks.NewMockShortsStore(gomock.NewController(t))
	server := newTestServer(t, store)
	mux := http.NewServeMux()
	mux.Handle(shortsv1alpha1connect.NewPoliticiansServiceHandler(server))
	mux.Handle(shortsv1alpha1connect.NewStockServiceHandler(server))
	mux.Handle("/mcp", mcp.Handler(server))
	srv := httptest.NewServer(rootHandler(mux))
	defer srv.Close()
	client := &http.Client{Transport: withOff("politician-interests,stock-verdict")}

	t.Run("a register RPC is empty", func(t *testing.T) {
		resp, err := shortsv1alpha1connect.NewPoliticiansServiceClient(client, srv.URL).ListStockPoliticians(t.Context(),
			connect.NewRequest(&shortsv1alpha1.ListStockPoliticiansRequest{StockCode: "CBA"}))
		require.NoError(t, err)
		assert.Empty(t, resp.Msg.GetInterests())
		assert.Empty(t, resp.Msg.GetStockCode())
	})

	t.Run("the verdict is not found", func(t *testing.T) {
		_, err := shortsv1alpha1connect.NewStockServiceClient(client, srv.URL).GetStockVerdict(t.Context(),
			connect.NewRequest(&shortsv1alpha1.GetStockVerdictRequest{ProductCode: "CBA"}))
		assert.Equal(t, connect.CodeNotFound, connect.CodeOf(err))
		assert.ErrorContains(t, err, "switched off")
	})

	t.Run("an MCP tool says the register is unavailable", func(t *testing.T) {
		session, err := sdk.NewClient(&sdk.Implementation{Name: "test", Version: "1"}, nil).Connect(t.Context(),
			&sdk.StreamableClientTransport{Endpoint: srv.URL + "/mcp", HTTPClient: client}, nil)
		require.NoError(t, err)
		defer func() { _ = session.Close() }()
		result, err := session.CallTool(t.Context(), &sdk.CallToolParams{
			Name: "list_stock_politicians", Arguments: map[string]any{"code": "CBA"},
		})
		require.NoError(t, err)
		body, err := json.Marshal(result.Content)
		require.NoError(t, err)
		assert.True(t, result.IsError)
		assert.Contains(t, string(body), "unavailable")
	})
}

// One switch does not reach the other's feature, and without the header both answer.
func TestSwitchesAreIndependent(t *testing.T) {
	store := mocks.NewMockShortsStore(gomock.NewController(t))
	store.EXPECT().GetStockVerdictInputs("CBA").Return(&shortsstore.VerdictInputs{StockCode: "CBA"}, nil).Times(1)
	server := newTestServer(t, store)
	verdict := func(ctx context.Context) error {
		_, err := server.GetStockVerdict(ctx, connect.NewRequest(&shortsv1alpha1.GetStockVerdictRequest{ProductCode: "CBA"}))
		return err
	}

	require.NoError(t, verdict(switches.WithOff(t.Context(), switches.PoliticianInterests)))
	assert.False(t, registerEnabled(switches.WithOff(t.Context(), switches.PoliticianInterests)))
	assert.True(t, registerEnabled(switches.WithOff(t.Context(), switches.StockVerdict)))
	// The answer above is now in the service's cache. The switch is asked before it.
	assert.Equal(t, connect.CodeNotFound, connect.CodeOf(verdict(switches.WithOff(t.Context(), switches.StockVerdict))))
	require.NoError(t, verdict(t.Context()))
}

func TestGiftsAreRegisterEntriesToo(t *testing.T) {
	fake := &fakeParliamentV2Store{gifts: &shortsstore.PoliticianGiftsResponse{
		Total: 1, Entries: []shortsstore.PoliticianGiftEntry{{}},
	}}
	srv := &ShortsServer{store: NewStoreAdapter(fake), logger: NewLoggerAdapter()}
	mux := http.NewServeMux()
	srv.RegisterParliamentV2Routes(mux)

	gifts := func(off string) (shortsstore.PoliticianGiftsResponse, string) {
		req := httptest.NewRequest(http.MethodGet, PoliticianGiftsPath, nil)
		req.Header.Set(switches.Header, off)
		rec := httptest.NewRecorder()
		rootHandler(mux).ServeHTTP(rec, req)
		require.Equal(t, http.StatusOK, rec.Code)
		body, err := io.ReadAll(rec.Body)
		require.NoError(t, err)
		var got shortsstore.PoliticianGiftsResponse
		require.NoError(t, json.NewDecoder(bytes.NewReader(body)).Decode(&got))
		return got, rec.Header().Get("Cache-Control")
	}

	on, cacheControl := gifts("")
	assert.Len(t, on.Entries, 1)
	assert.Equal(t, parliamentV2CacheControl, cacheControl)

	off, cacheControl := gifts("politician-interests")
	assert.Empty(t, off.Entries)
	assert.Equal(t, "no-store", cacheControl)
}
