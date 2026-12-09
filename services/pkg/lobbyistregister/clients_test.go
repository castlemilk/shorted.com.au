package lobbyistregister

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestClientsReadsAllPagesAndKeepsActiveRelationships(t *testing.T) {
	var calls int
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		var q struct {
			PageNumber   int
			PagingCookie *string
			Entity       string
			Count        int
		}
		if err := json.NewDecoder(r.Body).Decode(&q); err != nil {
			t.Error(err)
		}
		if r.Method != "POST" || q.Entity != "client" || q.Count != 2 || q.PageNumber != calls {
			t.Errorf("unexpected page request %+v", q)
		}
		if calls == 1 {
			if q.PagingCookie != nil {
				t.Error("first page passed a cookie")
			}
			_, _ = w.Write([]byte(`{"pageNumber":1,"count":2,"totalRecords":3,"hasMoreRecords":false,"pagingCookie":"page-two","resultSet":[{"displayName":"Client A","abn":"12 345 678 901","organisation":{"displayName":"Firm A","abn":"invalid"}},{"displayName":"Former client","isDeregistered":true}]}`))
		} else {
			if q.PagingCookie == nil || *q.PagingCookie != "page-two" {
				t.Error("missing continuation")
			}
			_, _ = w.Write([]byte(`{"pageNumber":2,"count":2,"totalRecords":3,"resultSet":[{"displayName":"Client B","organisation":{"displayName":"Firm B"}}]}`))
		}
	}))
	defer s.Close()
	rows, err := clients(t.Context(), s.Client(), s.URL, 2)
	if err != nil {
		t.Fatal(err)
	}
	if calls != 2 || len(rows) != 2 || rows[0] != (ClientRow{ClientName: "Client A", ClientABN: "12345678901", RegistrantName: "Firm A"}) || rows[1].RegistrantName != "Firm B" {
		t.Fatalf("calls %d, rows %+v", calls, rows)
	}
}

func TestClientsDiscardsIncompleteSnapshots(t *testing.T) {
	for _, tc := range []struct {
		name, body string
		status     int
	}{
		{"short page", `{"pageNumber":2,"count":1,"totalRecords":2,"resultSet":[]}`, 200},
		{"changed total", `{"pageNumber":2,"count":1,"totalRecords":3,"resultSet":[{}]}`, 200},
		{"repeated page", `{"pageNumber":1,"count":1,"totalRecords":2,"resultSet":[{}]}`, 200},
		{"missing firm", `{"pageNumber":2,"count":1,"totalRecords":2,"resultSet":[{"displayName":"B"}]}`, 200},
		{"unavailable", "", 503}, {"access refused", "", 403}, {"invalid JSON", "<html>", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				if calls == 1 {
					_, _ = w.Write([]byte(`{"pageNumber":1,"count":1,"totalRecords":2,"resultSet":[{"displayName":"A","organisation":{"displayName":"Firm"}}]}`))
					return
				}
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.body))
			}))
			defer s.Close()
			rows, err := clients(t.Context(), s.Client(), s.URL, 1)
			if err == nil || rows != nil || calls != 2 {
				t.Errorf("calls=%d rows=%v err=%v", calls, rows, err)
			}
		})
	}
}
