package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/charmbracelet/x/ansi"
)

func TestParseAndFold(t *testing.T) {
	log := strings.Join([]string{
		"working [corr=ab12] [at=1700000000]: started",
		"  wrapped prose continues the line above",
		"https://example.com/pull/1: a wrapped URL is not a verb",
		"needs-decision: keyless asks open the default key",
		"blocked [key=host] [at=1700000100]: no free host",
		"resolved [key=host]: host freed",
		"blocked [key=bad key at=1]: a malformed key opens nothing",
		"blocked [key=pending-reply-7]: pending-reply-missed: no reply yet",
		"resolved [key=pending-reply-7]: an unrelated note cannot close a reserved key",
		"done [key=child-a]: a second mate's child report",
	}, "\n")
	events := ParseLog(log)
	if len(events) != 8 {
		t.Fatalf("got %d events, want 8: %+v", len(events), events)
	}
	if e := events[0]; e.Verb != "working" || e.At.Unix() != 1700000000 || !strings.Contains(e.Text, "wrapped prose") || !strings.Contains(e.Text, "a wrapped URL") {
		t.Fatalf("first event = %+v", e)
	}
	mate := OpenDecisions(events, "secondmate")
	if len(mate) != 2 || mate[0].Key != "default" || mate[1].Key != "pending-reply-7" || laneState(events, mate) != "needs-decision" {
		t.Fatalf("second mate: done must not clear decisions, got %+v", mate)
	}
	if task := OpenDecisions(events, "scout"); len(task) != 0 || laneState(events, task) != "done" {
		t.Fatalf("task: done must clear decisions, got %+v", task)
	}
}

func TestParseBareTokensAfterTags(t *testing.T) {
	// The reported shape: a bare token used to glue the blocked line onto "started".
	events := ParseLog("working [at=1797450000]: started\nblocked [at=1797450100] corr=abc123: runner out of disk")
	if len(events) != 2 || events[1].Verb != "blocked" || events[1].Text != "runner out of disk" || events[1].At.Unix() != 1797450100 {
		t.Fatalf("events = %+v", events)
	}
	if open := OpenDecisions(events, "ship"); laneState(events, open) != "blocked" {
		t.Fatalf("state = %q, want blocked", laneState(events, open))
	}
	for line, want := range map[string]Event{
		"blocked [at=5] corr=abc run=7 try=2: two more tokens":      {Verb: "blocked", Key: "default", Text: "two more tokens"},
		"needs-decision [at=5] corr=abc [key=disk]: token then key": {Verb: "needs-decision", Key: "disk", Text: "token then key"},
		"needs-decision [key=disk] corr=abc: key then token":        {Verb: "needs-decision", Key: "disk", Text: "key then token"},
		"blocked [at=5] host=db:5432: cannot connect":               {Verb: "blocked", Key: "default", Text: "cannot connect"},
		"blocked [at=5] corr=abc: :smile:":                          {Verb: "blocked", Key: "default", Text: ":smile:"},
		"needs-decision [key=k] pr=https://github.com/o/r/pull/5":   {Verb: "needs-decision", Key: "k", Text: "pr=https://github.com/o/r/pull/5"},
	} {
		e, ok := parseLine(line)
		if e.At = (time.Time{}); !ok || e != want {
			t.Errorf("parseLine(%q) = %+v, %v; want %+v", line, e, ok, want)
		}
	}
	// Anything else before the colon is still prose that continues the previous event.
	for _, line := range []string{
		"blocked [at=5] some words: text",
		"blocked [at=5] corr=abc some words: text",
		"blocked corr=abc: no bracket tag first",
		"blocked [at=5] url=https://example.com/x",
		"blocked [at=5] until=12:30",
	} {
		if e, ok := parseLine(line); ok {
			t.Errorf("parseLine(%q) = %+v, want no event", line, e)
		}
	}
}

func TestParseBareTokensBeforeTags(t *testing.T) {
	// The reported shape: a token before the tags used to glue the decision onto "started".
	events := ParseLog("working [at=1797450000]: started\nneeds-decision corr=abc123 [key=disk]: pick a runner")
	if len(events) != 2 || events[1].Verb != "needs-decision" || events[1].Key != "disk" || events[1].Text != "pick a runner" {
		t.Fatalf("events = %+v", events)
	}
	if open := OpenDecisions(events, "ship"); len(open) != 1 || open[0].Key != "disk" {
		t.Fatalf("open = %+v", open)
	}
	for line, want := range map[string]Event{
		"needs-decision corr=abc [key=k]: token before tags":         {Verb: "needs-decision", Key: "k", Text: "token before tags"},
		"blocked corr=abc [at=5] run=7: tokens on both sides":        {Verb: "blocked", Key: "default", Text: "tokens on both sides"},
		"needs-decision [key=k] corr=abc [at=5]: token between tags": {Verb: "needs-decision", Key: "k", Text: "token between tags"},
		"blocked host=db:5432 [at=5]: colon inside a token value":    {Verb: "blocked", Key: "default", Text: "colon inside a token value"},
		"blocked corr=abc run=7 [at=5]: two tokens first":            {Verb: "blocked", Key: "default", Text: "two tokens first"},
	} {
		e, ok := parseLine(line)
		if e.At = (time.Time{}); !ok || e != want {
			t.Errorf("parseLine(%q) = %+v, %v; want %+v", line, e, ok, want)
		}
	}
	// Near-misses still continue the previous event.
	for _, line := range []string{
		"blocked corr=abc some words [at=5]: text",
		"blocked corr=abc run=7: tokens but no tag",
		"blocked corr= [at=5]: empty value",
		"blocked corr=abc [at=5] until=12:30",
	} {
		if e, ok := parseLine(line); ok {
			t.Errorf("parseLine(%q) = %+v, want no event", line, e)
		}
	}
}

func TestSampleHome(t *testing.T) {
	lanes, err := NewReader().Load("testdata/sample-home")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		"flaky-tests":    "needs-decision", // keyed ask still open
		"docs-mate":      "needs-decision", // second mate: child done line keeps its ask open
		"deps-bump":      "needs-decision", // backlog captain hold
		"release-notes":  "blocked",
		"api-retry":      "working",
		"triage-bot":     "unknown", // in-flight backlog entry with no status log yet
		"cache-research": "done",    // done clears the task's asks
	}
	got := map[string]Lane{}
	for _, l := range lanes {
		got[l.ID] = l
	}
	for id, state := range want {
		if got[id].State != state {
			t.Errorf("%s: state %q, want %q", id, got[id].State, state)
		}
	}
	if d := got["deps-bump"].Decisions; len(d) != 1 || d[0].Verb != "captain-hold" || d[0].Key != "deps-bump" {
		t.Errorf("captain hold decisions %+v, want one keyed by its backlog task ID", d)
	}
	if len(lanes) != len(want) || lanes[0].State != "needs-decision" || lanes[len(lanes)-1].ID != "cache-research" {
		t.Errorf("lanes or order wrong: %d lanes, first %s, last %s", len(lanes), lanes[0].ID, lanes[len(lanes)-1].ID)
	}
	if l := got["api-retry"]; l.Title != "Retry failed API calls with backoff in the widgets service" {
		t.Errorf("api-retry title %q", l.Title)
	}
	if got["docs-mate"].Title != "Persistent second mate for the documentation site" {
		t.Errorf("docs-mate title %q", got["docs-mate"].Title)
	}
}

// Every view fills the terminal exactly, from the minimum size up.
func TestViewFillsTerminal(t *testing.T) {
	lanes, err := NewReader().Load("testdata/sample-home")
	if err != nil {
		t.Fatal(err)
	}
	m := model{fleet: BuildFleet(lanes, time.Now())}
	m.step()
	for _, size := range [][2]int{{40, 10}, {79, 24}, {80, 24}, {120, 12}, {120, 14}, {120, 15}, {120, 34}, {200, 60}} {
		for m.view = range views {
			m.w, m.h = size[0], size[1]
			rows := strings.Split(m.View(), "\n")
			if len(rows) != m.h {
				t.Fatalf("%v view %s: %d rows", size, views[m.view].key, len(rows))
			}
			for _, r := range rows {
				if w := ansi.StringWidth(r); w != m.w {
					t.Fatalf("%v view %s: row width %d: %q", size, views[m.view].key, w, r)
				}
			}
		}
	}
}

// Empty fleet remains navigable in the Lane station.
func TestSelectionOnEmptyList(t *testing.T) {
	m, _ := model{w: 120, h: 34, view: 3}.key("j")
	if m.selIndex() != 0 {
		t.Fatalf("selection = %d, want 0", m.selIndex())
	}
	if got := m.View(); !strings.Contains(got, "NO LANE SELECTED") {
		t.Fatalf("empty lane station: %s", got)
	}
}

// --serve answers only the Host names the user allows: localhost, IP literals and --allow-host names.
func TestServeHostGuard(t *testing.T) {
	ok := hostGuard(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }), []string{"fleet.example"})
	for host, want := range map[string]int{
		"127.0.0.1:7777": 200, "localhost:7777": 200, "[::1]:7777": 200, "203.0.113.20:7777": 200,
		"fleet.example:7777": 200, "evil.example:7777": 403, "127.0.0.1.evil.example:7777": 403, "": 403,
	} {
		req := httptest.NewRequest(http.MethodGet, "/fleet.json", nil)
		req.Host = host
		rec := httptest.NewRecorder()
		ok.ServeHTTP(rec, req)
		if rec.Code != want {
			t.Errorf("Host %q: status %d, want %d", host, rec.Code, want)
		}
	}
}

func TestHullBuildByLaneStateAsBefore(t *testing.T) {
	// oracle: the server's stationLaneProgress table at 79d369d (station.go), the fractions the terminal drew before progress moved client-side
	cases := []struct {
		state, source string
		want          float64
	}{
		{"done", "", 1},
		{"working", "working", .72},
		{"needs you", "", .72},
		{"waiting", "", .48},
		{"holding", "working", .35},
		{"working", "failed", 1},
	}
	for _, c := range cases {
		if got := hullBuild(StationLane{State: c.state, SourceState: c.source}); got != c.want {
			t.Errorf("hullBuild(%q, %q) = %v, want %v", c.state, c.source, got, c.want)
		}
	}
}

func TestTerminalShipRotationPauseAndFiniteBreakup(t *testing.T) {
	for _, id := range []string{"sample-a", "sample-b"} {
		lane := StationLane{ID: id, State: "working", SourceState: "working"}
		m := model{}
		start := strings.Join(shipLines(lane, m.tick, 52, 18), "\n")
		for range 16 {
			m.step()
		}
		rotated := strings.Join(shipLines(lane, m.tick, 52, 18), "\n")
		if start == rotated {
			t.Fatal("working ship did not rotate")
		}
		m.spinPaused = true
		m.step()
		if strings.Join(shipLines(lane, m.tick, 52, 18), "\n") != rotated {
			t.Fatal("paused ship moved")
		}
		pixels := func(lines []string) map[[2]int]bool {
			result := map[[2]int]bool{}
			for row, line := range lines {
				for col, char := range []rune(line) {
					if char != ' ' {
						result[[2]int{row, col}] = true
					}
				}
			}
			return result
		}
		intact := pixels(shipLines(lane, 12, 52, 18))
		lane.SourceState = "failed"
		escaped := false
		for point := range pixels(shipLines(lane, 12, 52, 18)) {
			escaped = escaped || !intact[point]
		}
		if !escaped {
			t.Fatal("failed ship changed glyphs without separating pieces")
		}
		end := strings.Join(shipLines(lane, 24, 52, 18), "\n")
		if strings.Join(shipLines(lane, 48, 52, 18), "\n") != end {
			t.Fatal("breakup did not reach a finite resting frame")
		}
	}
}
