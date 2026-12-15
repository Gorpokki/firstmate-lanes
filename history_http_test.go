package main

import (
	"encoding/json"
	"fmt"
	"maps"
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

// The Shipping now set: one ship per live second mate, keyed by its exact Beads home label, and one per main-home task.
func TestFleetJSONAdmitsEachLiveLaneOnceFromBeadsAndFleet(t *testing.T) {
	root := t.TempDir()
	main := filepath.Join(root, "main")
	now := time.Now()
	put := func(home, file, contents string) {
		t.Helper()
		path := filepath.Join(root, home, file)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(contents), 0700); err != nil {
			t.Fatal(err)
		}
	}
	line := func(verb, text string, age time.Duration) string {
		return fmt.Sprintf("%s [at=%d]: %s\n", verb, now.Add(-age).Unix(), text)
	}
	const pr = "https://example.test/sample/repo/pull/7"
	mates := ""
	for _, mate := range []string{"wing", "dock", "quay", "idle", "gone", "relay"} {
		mates += "- " + mate + " - Sample " + mate + " (home: ../" + mate + ")\n"
		put(mate, "state/.keep", "")
	}
	put("main", "data/secondmates.md", mates)
	for _, row := range []struct{ home, id, meta, log string }{
		{"main", "wing", "kind=secondmate\n", line("waiting", "Crew at work", 0)}, // a live mate says waiting while its crew works
		{"wing", "cargo", "kind=ship\nbead=sample-1\n", line("working", "Ship cargo", 0)},
		{"main", "dock", "kind=secondmate\n", line("blocked", "No test host", 0)},
		{"main", "quay", "kind=secondmate\n", line("waiting", "Review wait", 0)},
		{"quay", "fix", "kind=scout\nbead=sample-2\npr=" + pr + "\n", line("done", "PR "+pr+" checks green", 0)}, // no kind=ship needed
		{"main", "idle", "kind=secondmate\n", line("waiting", "Nothing ready", 0)},
		{"main", "gone", "kind=secondmate\n", line("working", "Old work", 3*time.Hour)},
		{"main", "cargo", "bead=sample-3\n", line("working", "Ship cargo", 0)},
		{"main", "nobead", "kind=ship\n", line("working", "Ship cargo", 0)},
		{"main", "parked", "kind=ship\nbead=sample-13\n", markerLine("5e6f7a8b", "parked", now)},
		{"main", "relay", "kind=secondmate\n", markerLine("9c0d1e2f", "relay", now)},
		{"main", "stale-pr", "kind=ship\nbead=sample-12\npr=" + pr + "\n", line("done", "PR "+pr+" checks green", time.Minute) + line("paused", "waiting for release", 0)},
		{"main", "paused", "kind=ship\nbead=sample-4\n", line("paused", "Waiting for a build", 0)},
		{"main", "blocked", "kind=ship\nbead=sample-5\n", line("blocked", "No test host", 0)},
		{"main", "ready", "kind=ship\nbead=sample-6\npr=" + pr + "\n", line("done", "PR "+pr+" checks green", time.Minute) + line("paused", "review wait on "+pr, 0)},
		{"main", "asking", "kind=ship\nbead=sample-7\n", line("needs-decision", "Pick a route", 0)},
		{"main", "linkonly", "kind=ship\nbead=sample-8\n", line("done", "PR "+pr+" checks green", 0)}, // a PR link is not Firstmate's PR-ready record
		{"main", "quiet", "kind=ship\nbead=sample-9\n", line("working", "Ship cargo", 3*time.Hour)},
		{"main", "twin", "kind=ship\nbead=sample-10\n", line("working", "Ship cargo", 0)},
		{"wing", "twin", "kind=ship\nbead=sample-10\n", line("working", "Ship cargo", 0)}, // one bead on two lanes
	} {
		put(row.home, "state/"+row.id+".status", row.log)
		put(row.home, "state/"+row.id+".meta", row.meta)
	}
	// The ledger: several items under one exact home label, an item with two home labels, a label no lane has, and an open item.
	ledger := `[{"id":"s-1","status":"in_progress","labels":["home:wing"]},{"id":"s-2","status":"blocked","labels":["home:wing","ready"]},
{"id":"s-3","status":"in_progress","labels":["home:wing"]},{"id":"s-4","status":"in_progress","labels":["home:idle","home:dock"]},
{"id":"s-5","status":"in_progress","labels":["home:nowhere"]},{"id":"s-6","status":"open","labels":["home:idle"]},{"id":"s-7","status":"in_progress","labels":["home:wings"]}]`
	put("main", "state/preview.lane.json", fmt.Sprintf(`{"name":"Preview","state":"working","start":%q,"now":"Previewing","asks":[]}`, now.Format(time.RFC3339)))
	put("bin", "ledger.json", ledger)
	put("bin", "bd", "#!/bin/sh\n[ \"$*\" = \"lanes list --json --brief --limit 0\" ] || exit 9\ncat \""+filepath.Join(root, "bin", "ledger.json")+"\"\n")

	reader := NewReader()
	reader.Beads = filepath.Join(root, "bin", "bd") + " lanes"
	handler, err := boardHandler(main, runtimeConfig{}, reader, nil, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	type row struct {
		ID        string `json:"id"`
		Shipping  bool   `json:"shipping"`
		ShipState string `json:"shipState"`
	}
	read := func() (map[string]string, []string, string) {
		t.Helper()
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "http://localhost/fleet.json", nil))
		if res.Code != http.StatusOK {
			t.Fatalf("fleet read: %d: %s", res.Code, res.Body)
		}
		var fleet struct {
			Lanes      []row  `json:"stationLanes"`
			BeadsError string `json:"beadsError"`
		}
		if err := json.Unmarshal(res.Body.Bytes(), &fleet); err != nil {
			t.Fatal(err)
		}
		ships, states := map[string]string{}, []string{}
		for _, lane := range fleet.Lanes {
			if lane.Shipping {
				ships[lane.ID] = lane.ShipState
			}
			if lane.ShipState != "" {
				states = append(states, lane.ID+"="+lane.ShipState)
			}
		}
		slices.Sort(states)
		return ships, states, fleet.BeadsError
	}
	ships, states, beadsErr := read()
	want := map[string]string{"wing": "working", "dock": "blocked", "quay": "pr ready", "cargo": "working", "nobead": "working", "twin": "working", "blocked": "blocked", "ready": "pr ready"}
	if !maps.Equal(ships, want) || beadsErr != "" {
		t.Fatalf("ships = %v (Beads error %q)\nwant %v\nall states %v", ships, beadsErr, want, states)
	}
	for _, id := range []string{"asking", "linkonly", "quiet", "gone", "idle", "parked", "relay", "preview"} {
		if !slices.Contains(states, id+"=unknown") {
			t.Fatalf("%s must be unknown: %v", id, states)
		}
	}
	for _, id := range []string{"paused", "stale-pr"} {
		if !slices.Contains(states, id+"=paused") {
			t.Fatalf("%s is paused in its detail but does not ship: %v", id, states)
		}
	}
	if !slices.Contains(states, "wing/twin=working") {
		t.Fatalf("a second mate's task keeps its own state for the panel: %v", states)
	}
	if !slices.Contains(states, "wing/cargo=working") || !slices.Contains(states, "quay/fix=pr ready") {
		t.Fatalf("a second mate's tasks keep their own state for the panel: %v", states)
	}

	shipLedgerErrors(t, put, read, reader)
	shipTransitions(t, put, line, read)
}

// A parent-delivery marker is a reserved pending-reply key whose note says delivery is unknown.
func markerLine(id, task string, at time.Time) string {
	return fmt.Sprintf("blocked [key=pending-reply-%s] [at=%d]: pending-reply-delivery-unknown: task=%s\n", id, at.Unix(), task)
}

// One task moves through every live state; only its own home's records change it.
func shipTransitions(t *testing.T, put func(home, file, contents string), line func(verb, text string, age time.Duration) string, read func() (map[string]string, []string, string)) {
	t.Helper()
	const pr = "https://example.test/sample/repo/pull/7"
	now := time.Now()
	for _, step := range []struct{ log, meta, want string }{
		{line("paused", "Waiting for a build", 0), "", ""},
		{markerLine("0a1b2c3d", "cargo", now), "", ""},
		{line("blocked", "No test host", 0), "", "blocked"},
		{line("blocked", "No test host", time.Minute) + "resolved [at=" + fmt.Sprint(now.Unix()) + "]: host back\n" + line("working", "Ship cargo", 0), "", "working"},
		{line("done", "PR "+pr+" checks green", 0), "", ""},
		{line("done", "PR "+pr+" checks green", 0), "pr=" + pr + "\n", "pr ready"},
		{line("done", "PR "+pr+" checks green", time.Minute) + line("working", "Fix a failed check", 0), "pr=" + pr + "\n", "working"},
		{line("done", "PR "+pr+" checks green", time.Minute) + line("paused", "waiting for release", 0), "pr=" + pr + "\n", ""},
		{line("done", "PR "+pr+"0 checks green", 0), "pr=" + pr + "\n", ""},
	} {
		put("main", "state/cargo.status", step.log)
		put("main", "state/cargo.meta", "bead=sample-3\n"+step.meta)
		if ships, _, _ := read(); ships["cargo"] != step.want || ships["wing"] == "" {
			t.Fatalf("after %q: cargo %q, want %q (ships %v)", step.log, ships["cargo"], step.want, ships)
		}
	}
	// The merge poll writes this marker next to the task meta once the PR has merged.
	put("main", "state/cargo.status", line("done", "PR "+pr+" checks green", 0))
	put("main", "state/cargo.meta", "bead=sample-3\npr="+pr+"\n")
	put("quay", "state/fix.status", line("done", "PR "+pr+" checks green", 0))
	if ships, _, _ := read(); ships["cargo"] != "pr ready" || ships["quay"] != "pr ready" {
		t.Fatalf("before the merge is recorded, ships %v, want cargo and quay pr ready", ships)
	}
	put("main", "state/cargo.pr-poll-merge-notified", mergeMarker("8"))
	if ships, _, _ := read(); ships["cargo"] != "pr ready" {
		t.Fatalf("a marker for another PR hides this PR: cargo %q (ships %v)", ships["cargo"], ships)
	}
	put("main", "state/cargo.pr-poll-merge-notified", mergeMarker("7"))
	put("quay", "state/fix.pr-poll-merge-notified", mergeMarker("7"))
	if ships, _, _ := read(); ships["cargo"] != "" || ships["quay"] != "" || ships["wing"] == "" {
		t.Fatalf("a merged PR does not ship as pr ready, for a task or through its mate: ships %v", ships)
	}
}

// The merge poll's marker: version, provider, host, path, number.
func mergeMarker(number string) string {
	return "fm-pr-poll-merge-notified-v1\ngithub\nexample.test\nsample/repo\n" + number + "\n"
}

// A failed ledger read is a source error; the fleet's own evidence still ships.
func shipLedgerErrors(t *testing.T, put func(home, file, contents string), read func() (map[string]string, []string, string), reader *Reader) {
	t.Helper()
	put("bin", "ledger.json", "not json")
	reader.ledgerAt = time.Time{}
	ships, _, beadsErr := read()
	if beadsErr == "" || ships["dock"] != "blocked" || ships["wing"] != "working" || ships["idle"] != "" {
		t.Fatalf("ledger error: ships %v, error %q", ships, beadsErr)
	}
	put("bin", "ledger.json", `[{"status":"blocked","labels":["home:idle"]}]`)
	reader.ledgerAt = time.Time{}
	if ships, _, _ = read(); ships["idle"] != "blocked" {
		t.Fatalf("a blocked Beads item ships its lane as blocked: %v", ships)
	}
}
