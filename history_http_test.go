package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// The polled reading carries each lane's line count and no status log; the log is read one bounded page at a time.
func TestHistoryIsReadAPageAtATime(t *testing.T) {
	home := t.TempDir()
	if err := os.Mkdir(filepath.Join(home, "state"), 0700); err != nil {
		t.Fatal(err)
	}
	const lines = 250
	var log strings.Builder
	for i := range lines {
		fmt.Fprintf(&log, "working [at=%d]: line %d\n", 1700000000+60*i, i)
	}
	if err := os.WriteFile(filepath.Join(home, "state", "long.status"), []byte(log.String()), 0600); err != nil {
		t.Fatal(err)
	}
	reader := NewReader()
	handler, err := boardHandler(home, runtimeConfig{}, reader, newLastLook(filepath.Join(t.TempDir(), "last-look.json")), &AnswerService{Reader: reader, Home: home}, nil)
	if err != nil {
		t.Fatal(err)
	}
	get := func(path string, into any) int {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "http://localhost"+path, nil))
		if response.Code == http.StatusOK {
			if err := json.Unmarshal(response.Body.Bytes(), into); err != nil {
				t.Fatalf("%s: %v", path, err)
			}
		}
		return response.Code
	}
	var fleet Fleet
	if get("/fleet.json", &fleet); len(fleet.Stations) != 1 || fleet.Stations[0].HistoryLines != lines || len(fleet.Stations[0].History) != 0 {
		t.Fatalf("polled reading: %+v", fleet.Stations)
	}
	lane := "/lane-history.json?lane=" + fleet.Stations[0].ID
	type shape struct {
		from, length int
		first        string
		until        bool
	}
	for query, want := range map[string]shape{
		"":             {150, 100, "line 150", false},
		"&before=150":  {50, 100, "line 50", true},
		"&before=50":   {0, 50, "line 0", true},
		"&before=9999": {150, 100, "line 150", false},
		"&before=x":    {150, 100, "line 150", false},
	} {
		page := HistoryPage{Lines: []StationChange{{}}}
		code := get(lane+query, &page)
		got := shape{page.From, len(page.Lines), page.Lines[0].Text, page.Until != nil}
		if code != http.StatusOK || page.Total != lines || got != want {
			t.Errorf("page %q: status %d, total %d, got %+v, want %+v", query, code, page.Total, got, want)
		}
	}
	if code := get("/lane-history.json?lane=absent", nil); code != http.StatusNotFound {
		t.Errorf("unknown lane: status %d, want 404", code)
	}
}

func TestFleetJSONShipsOnlyKnownWorkingShipTasks(t *testing.T) {
	root := t.TempDir()
	main, wing := filepath.Join(root, "main"), filepath.Join(root, "wing")
	now := time.Now()
	put := func(home, file, contents string) {
		t.Helper()
		path := filepath.Join(home, file)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(contents), 0600); err != nil {
			t.Fatal(err)
		}
	}
	put(main, "data/secondmates.md", "- wing - Test wing (home: ../wing)\n")
	put(main, "data/backlog.md", "## Working\n- [ ] port - Check the port (kind: ship)\n")
	for _, row := range []struct {
		home, id, kind, status string
		age                    time.Duration
	}{
		{main, "cargo", "ship", "working", 0},
		{wing, "cargo", "ship", "working", 0},
		{main, "port", "", "working", 0},
		{main, "wing", "", "working", 0},
		{wing, "scout", "scout", "working", 0},
		{main, "paused", "ship", "paused", 0},
		{main, "done", "ship", "done", 0},
		{main, "quiet", "ship", "working", 2 * time.Hour},
		{main, "blocked", "ship", "blocked", 0},
		{main, "waiting", "ship", "waiting", 0},
	} {
		put(row.home, "state/"+row.id+".status", fmt.Sprintf("%s [at=%d]: Ship cargo\n", row.status, now.Add(-row.age).Unix()))
		if row.kind != "" {
			put(row.home, "state/"+row.id+".meta", "kind="+row.kind+"\n")
		}
	}
	for id, asks := range map[string]string{
		"no-kind": "[]",
		"asked":   fmt.Sprintf(`[{"key":"route","form":"discussion","topic":"Pick a route","must_decide":["Which route"],"reason":"Cargo waits","effort":"quick","asked":%q}]`, now.Format(time.RFC3339)),
	} {
		put(main, "state/"+id+".lane.json", fmt.Sprintf(`{"name":"Ship cargo","state":"working","start":%q,"now":"Shipping","ticket":{"id":"1","title":"Ship cargo","url":"https://example.test/cargo"},"asks":%s}`, now.Format(time.RFC3339), asks))
	}
	put(main, "state/asked.meta", "kind=ship\n")

	handler, err := boardHandler(main, runtimeConfig{}, NewReader(), nil, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	assertShips := func(want ...string) {
		t.Helper()
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "http://localhost/fleet.json", nil))
		if res.Code != http.StatusOK {
			t.Fatalf("fleet read: %d: %s", res.Code, res.Body)
		}
		var fleet struct {
			Lanes []struct {
				ID       string `json:"id"`
				Shipping bool   `json:"shipping"`
			} `json:"stationLanes"`
		}
		if err := json.Unmarshal(res.Body.Bytes(), &fleet); err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, lane := range fleet.Lanes {
			if lane.Shipping {
				got = append(got, lane.ID)
			}
		}
		if !slices.Equal(got, want) {
			t.Fatalf("shipping lanes = %v, want %v", got, want)
		}
	}
	assertShips("cargo", "port", "wing/cargo")
	put(wing, "state/cargo.status", fmt.Sprintf("done [at=%d]: Cargo is ready\n", now.Unix()))
	put(wing, "state/ballast.status", fmt.Sprintf("working [at=%d]: Check ballast\n", now.Unix()))
	put(wing, "state/ballast.meta", "kind=ship\n")
	assertShips("cargo", "port", "wing/ballast")
}
