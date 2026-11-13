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

func TestStationStateBoundaries(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	cases := []struct {
		name, state string
		updated     time.Time
		decisions   []Decision
		want        string
		hidden      int
	}{
		{"recent work", "working", now.Add(-time.Hour), nil, "working", 0},
		{"silent work", "working", now.Add(-2 * time.Hour), nil, "holding", 0},
		{"parked", "paused", now, nil, "holding", 0},
		{"waiting", "waiting", now, nil, "waiting", 0},
		{"done", "done", now, nil, "done", 0},
		{"seven day ask", "needs-decision", now, []Decision{{Key: "choice", At: now.Add(-7 * 24 * time.Hour)}}, "needs you", 0},
		{"old ask", "needs-decision", now, []Decision{{Key: "choice", At: now.Add(-7*24*time.Hour - time.Second)}}, "holding", 1},
		{"undated ask stays visible", "needs-decision", now, []Decision{{Key: "choice"}}, "needs you", 0},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			lane, hidden := stationLane(Lane{ID: "example", State: c.state, UpdatedAt: c.updated, Decisions: c.decisions}, now)
			if lane.State != c.want || hidden != c.hidden {
				t.Fatalf("state=%q hidden=%d; want %q %d", lane.State, hidden, c.want, c.hidden)
			}
		})
	}
}

func TestOnlyOwnedNativeAsksAreAnswerable(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	ask := LaneRecordAsk{Form: "choice", Key: "route", Question: "Route?", Reason: "Pick", Effort: "quick", Asked: now, Choices: []LaneRecordChoice{{Label: "A", Effect: "a"}, {Label: "B", Effect: "b"}}}
	owned, _ := stationLane(Lane{ID: "owned", OwnerDir: "/home", State: "needs-decision", Decisions: []Decision{{Key: "route", Verb: "needs-decision", At: now}}, Record: &LaneRecord{Asks: []LaneRecordAsk{ask}}}, now)
	local, _ := stationLane(Lane{ID: "local/dropin", Home: "local", OwnerDir: "", State: "needs-decision", Decisions: []Decision{{Key: "route", Verb: "needs-decision", At: now}}, Record: &LaneRecord{Asks: []LaneRecordAsk{ask}}}, now)
	if len(owned.Asks) != 2 || len(local.Asks) != 2 {
		t.Fatalf("asks owned=%d local=%d, want 2 each", len(owned.Asks), len(local.Asks))
	}
	for _, a := range owned.Asks {
		if !a.Answerable {
			t.Fatalf("owned native ask %q not answerable", a.Key)
		}
	}
	for _, a := range local.Asks {
		if a.Answerable {
			t.Fatalf("drop-in ask %q answerable without an owning home", a.Key)
		}
	}
}

func TestUndatedOwnedAskStaysAnswerableAndZeroTimeReceiptHidesNothing(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	row, _ := stationLane(Lane{ID: "owned", OwnerDir: "/home", State: "needs-decision", Decisions: []Decision{{Key: "route", Verb: "needs-decision"}}}, now)
	if len(row.Asks) != 1 || !row.Asks[0].Answerable {
		t.Fatalf("undated owned native ask should stay answerable: %+v", row.Asks)
	}
	r := &Reader{}
	if err := r.acknowledge("/home", "owned", "route", time.Time{}); err != nil {
		t.Fatal(err)
	}
	lanes := []Lane{{ID: "owned", OwnerDir: "/home", Decisions: []Decision{{Key: "route", Verb: "needs-decision"}}}}
	r.removeAccepted(lanes)
	if len(lanes[0].Decisions) != 1 {
		t.Fatal("zero-time receipt hid a re-held undated ask")
	}
	stale := &Reader{accepted: map[string]time.Time{receiptID("/home", "owned", "route"): {}}}
	stale.removeAccepted(lanes)
	if len(lanes[0].Decisions) != 1 {
		t.Fatal("persisted zero-time receipt hid a re-held undated ask")
	}
}

func TestRegisteredHomeNamedLocalStaysAnswerable(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	row, _ := stationLane(Lane{ID: "local/build", Home: "local", SecondMate: "local", OwnerDir: "/home", State: "needs-decision", Decisions: []Decision{{Key: "route", Verb: "needs-decision", At: now}}}, now)
	if len(row.Asks) != 1 || !row.Asks[0].Answerable {
		t.Fatalf("second mate aliased local lost answerability: %+v", row.Asks)
	}
}

func TestStationFleetOrdersNeedsYouByOldestAskThenStates(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	decided := func(id string, at time.Time) Lane {
		return Lane{ID: id, OwnerDir: "/home", State: "needs-decision", UpdatedAt: now, Decisions: []Decision{{Key: id, Verb: "needs-decision", At: at}}}
	}
	lanes := []Lane{
		{ID: "holding", State: "paused", UpdatedAt: now},
		decided("needs-new", now.Add(-24*time.Hour)),
		{ID: "working", State: "working", UpdatedAt: now.Add(-time.Hour)},
		decided("undated", time.Time{}),
		{ID: "done", State: "done", UpdatedAt: now},
		decided("needs-old", now.Add(-72*time.Hour)),
		{ID: "waiting", State: "waiting", UpdatedAt: now},
		{ID: "quiet", State: "needs you", UpdatedAt: now, Record: &LaneRecord{}},
	}
	rows, _, _ := stationFleet(lanes, now)
	got := make([]string, len(rows))
	for i, row := range rows {
		got[i] = row.ID
	}
	if len(got) != 8 || got[0] == got[1] || !(got[0] == "undated" || got[0] == "quiet") || !(got[1] == "undated" || got[1] == "quiet") {
		t.Fatalf("unknown-age needs-you lanes must lead, got %v", got)
	}
	if want := []string{"needs-old", "needs-new", "waiting", "working", "done", "holding"}; !slices.Equal(got[2:], want) {
		t.Fatalf("order after unknown-age lanes = %v, want %v", got[2:], want)
	}
}

func collisionFixture(t *testing.T, dropInName string) (string, *Reader) {
	t.Helper()
	home := t.TempDir()
	for _, dir := range []string{"state", "data", "mate/state", "mate/data"} {
		if err := os.MkdirAll(filepath.Join(home, dir), 0700); err != nil {
			t.Fatal(err)
		}
	}
	dropIn := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dropIn, "lanes"), 0700); err != nil {
		t.Fatal(err)
	}
	files := map[string]string{
		filepath.Join(home, "data", "secondmates.md"):           "- local - Local crew (home: mate)\n",
		filepath.Join(home, "mate", "state", "build.status"):    "working [at=1768046400]: Building example",
		filepath.Join(dropIn, "lanes", dropInName+".lane.json"): `{"name":"Drop-in lane","state":"working","now":"Synthetic","start":"2026-01-10T12:00:00Z"}`,
	}
	for path, content := range files {
		if err := os.WriteFile(path, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	reader := NewReader()
	reader.DropIn = dropIn
	return home, reader
}

func TestCanonicalLaneIDCollisionFailsWholeFleet(t *testing.T) {
	home, reader := collisionFixture(t, "build")
	if _, err := reader.LoadFleet(home); err == nil || !strings.Contains(err.Error(), "local/build") {
		t.Fatalf("colliding lane IDs loaded: err=%v", err)
	}
}

func TestLocalAliasWithoutCollisionStillLoads(t *testing.T) {
	home, reader := collisionFixture(t, "scratch")
	lanes, err := reader.LoadFleet(home)
	if err != nil {
		t.Fatal(err)
	}
	homes := map[string]string{}
	for _, lane := range lanes {
		homes[lane.ID] = lane.Home
	}
	if homes["local/build"] != "local" || homes["local/scratch"] != "local" {
		t.Fatalf("aliased and drop-in lanes not both loaded: %v", homes)
	}
}

func TestRegisteredHomeLanes(t *testing.T) {
	home := t.TempDir()
	for _, dir := range []string{"state", "data", "mate/state", "mate/data"} {
		if err := os.MkdirAll(filepath.Join(home, dir), 0700); err != nil {
			t.Fatal(err)
		}
	}
	for name, content := range map[string]string{
		"state/build.status":      "working [at=1768046400]: Building example",
		"data/secondmates.md":     "- design - Design crew (home: mate)\n",
		"mate/state/build.status": "done [at=1768046400]: Example shipped",
	} {
		if err := os.WriteFile(filepath.Join(home, name), []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	lanes, err := NewReader().LoadFleet(home)
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]Lane{}
	for _, l := range lanes {
		found[l.ID] = l
	}
	if found["build"].Home != "main" || found["design/build"].SecondMate != "design" || found["design/build"].State != "done" {
		t.Fatalf("registered homes not represented: %#v", found)
	}
}

func TestAutonomyIncludesStructuredAskHistory(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	lanes := []Lane{
		{ID: "automatic", State: "done"},
		{ID: "answered", State: "done", HadRecordAsks: true},
		{ID: "past-help", State: "done", Events: []Event{{Verb: "needs you", At: now.Add(-time.Hour)}}},
		{ID: "status-help", State: "done", Events: []Event{{Verb: "blocked", At: now.Add(-time.Hour)}}},
	}
	if got := BuildFleet(lanes, now).AutonomyShare; got != 0.25 {
		t.Fatalf("autonomy=%v, want one untouched lane out of four", got)
	}
}

// longHistoryBoard serves a home with one lane of 75 status lines, "line 0" to "line 74".
func longHistoryBoard(t *testing.T) func(path string) (int, []byte) {
	home := t.TempDir()
	if err := os.Mkdir(filepath.Join(home, "state"), 0700); err != nil {
		t.Fatal(err)
	}
	var log strings.Builder
	for i := range 75 {
		fmt.Fprintf(&log, "working [at=%d]: line %d\n", 1768212000+i*60, i)
	}
	if err := os.WriteFile(filepath.Join(home, "state", "long.status"), []byte(log.String()), 0600); err != nil {
		t.Fatal(err)
	}
	reader := NewReader()
	handler, err := boardHandler(home, runtimeConfig{}, reader, newLastLook(filepath.Join(t.TempDir(), "last-look.json")), &AnswerService{Reader: reader, Home: home}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return func(path string) (int, []byte) {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "http://localhost"+path, nil))
		return response.Code, response.Body.Bytes()
	}
}

// The polled reading carries a lane's newest history lines and its line count, not the whole history.
func TestReadingCarriesHistoryTail(t *testing.T) {
	var fleet Fleet
	_, body := longHistoryBoard(t)("/fleet.json")
	if err := json.Unmarshal(body, &fleet); err != nil || len(fleet.Stations) != 1 {
		t.Fatalf("fleet: %v %s", err, body)
	}
	if lane := fleet.Stations[0]; lane.HistoryCount != 75 || len(lane.History) != stationHistoryTail || lane.History[0].Text != "line 45" || lane.History[stationHistoryTail-1].Text != "line 74" {
		t.Fatalf("reading history: count %d, %+v", lane.HistoryCount, lane.History)
	}
}

// Older lines come a page at a time: at most a page and the line after it.
func TestLaneHistoryPages(t *testing.T) {
	get := longHistoryBoard(t)
	for _, c := range []struct {
		path        string
		code        int
		from, lines int
		first       string
	}{
		{"/lane-history?lane=long&from=-5&to=500", http.StatusOK, 0, stationHistoryTail + 1, "line 0"},
		{"/lane-history?lane=long&from=40&to=50", http.StatusOK, 40, 10, "line 40"},
		{"/lane-history?lane=long&from=70&to=500", http.StatusOK, 70, 5, "line 70"},
		{"/lane-history?lane=missing&from=0&to=1", http.StatusNotFound, 0, 0, ""},
		{"/lane-history?lane=long&from=a&to=1", http.StatusBadRequest, 0, 0, ""},
	} {
		code, body := get(c.path)
		page := StationHistoryPage{History: []StationChange{{}}}
		if code == http.StatusOK {
			json.Unmarshal(body, &page)
		}
		if code != c.code || page.From != c.from || len(page.History) != max(c.lines, 1) || page.History[0].Text != c.first {
			t.Errorf("%s: status %d, %+v", c.path, code, page)
		}
	}
}
