package switches

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestOff(t *testing.T) {
	for header, want := range map[string][2]bool{
		"":                                      {false, false},
		"  ":                                    {false, false},
		"politician-interests":                  {true, false},
		" stock-verdict , politician-interests": {true, true},
		"politicians,stock-verdict-2":           {false, false},
	} {
		var got [2]bool
		h := Middleware(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
			got = [2]bool{Off(r.Context(), PoliticianInterests), Off(r.Context(), StockVerdict)}
		}))
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.Header.Set(Header, header)
		h.ServeHTTP(httptest.NewRecorder(), req)
		if got != want {
			t.Errorf("%q: off = %v, want %v", header, got, want)
		}
	}
	if Off(t.Context(), StockVerdict) {
		t.Error("a request with no header must have everything on")
	}
}
