package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// The ledger command runs at most once per window however many board requests arrive, and once more after the window.
func TestBeadsLedgerRunsOncePerWindow(t *testing.T) {
	dir := t.TempDir()
	runs := filepath.Join(dir, "runs")
	bd := filepath.Join(dir, "bd")
	if err := os.WriteFile(bd, []byte("#!/bin/sh\necho run >> \""+runs+"\"\necho '[]'\n"), 0700); err != nil {
		t.Fatal(err)
	}
	reader := NewReader()
	reader.Beads = bd
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			reader.readLedger()
		}()
	}
	wg.Wait()
	reader.readLedger()
	count := func() int {
		data, err := os.ReadFile(runs)
		if err != nil {
			t.Fatal(err)
		}
		return strings.Count(string(data), "run")
	}
	if got := count(); got != 1 {
		t.Fatalf("ledger runs within one window = %d, want 1", got)
	}
	reader.ledgerAt = time.Now().Add(-beadsReadWindow)
	reader.readLedger()
	if got := count(); got != 2 {
		t.Fatalf("ledger runs after the window = %d, want 2", got)
	}
}

// Only a lane with its own status log can ship: a drop-in or a lane record alone is a preview, and a paused task shows its state without shipping.
func TestOnlyFleetLanesWithOwnLogShip(t *testing.T) {
	now := time.Now()
	fleet := BuildFleet([]Lane{
		{ID: "demo", Kind: "local", Home: "local", State: "working", UpdatedAt: now},
		{ID: "preview", Kind: "ship", Home: "main", State: "working", UpdatedAt: now},
		{ID: "cargo", Kind: "ship", Home: "main", State: "working", Logged: true, Events: []Event{{Verb: "working", Text: "Ship cargo", At: now}}, UpdatedAt: now},
		{ID: "nap", Kind: "ship", Home: "main", State: "paused", Logged: true, UpdatedAt: now},
	}, now)
	admitShips(&fleet, nil, nil)
	got := map[string]bool{}
	for _, l := range fleet.Stations {
		got[l.ID] = l.Shipping
	}
	want := map[string]bool{"demo": false, "preview": false, "cargo": true, "nap": false}
	for id, shipping := range want {
		if got[id] != shipping {
			t.Fatalf("%s shipping = %v, want %v (all %v)", id, got[id], shipping, got)
		}
	}
	for _, l := range fleet.Stations {
		if l.ID == "nap" && l.ShipState != "paused" {
			t.Fatalf("a paused task shows its state in detail: %q", l.ShipState)
		}
	}
}

// A pending-reply marker is delivery bookkeeping: a fresh working line after it ships, for a main task and for a second mate, and a stale one does not.
func TestPendingReplyMarkerDoesNotHideFreshWork(t *testing.T) {
	now := time.Now()
	fleet := BuildFleet([]Lane{
		ledgerEventLane("cargo", "ship", "", pendingMarker(now, 2*time.Minute), statusLine(now, "working", "Ship cargo", time.Minute)),
		ledgerEventLane("late", "ship", "", pendingMarker(now, 2*time.Minute), statusLine(now, "working", "Ship late", 3*time.Hour)),
		ledgerEventLane("relay", "secondmate", "", pendingMarker(now, 2*time.Minute), statusLine(now, "working", "Ship relay", time.Minute)),
		ledgerEventLane("drift", "secondmate", "", pendingMarker(now, 2*time.Minute), statusLine(now, "working", "Ship drift", 3*time.Hour)),
		ledgerEventLane("only", "ship", "", pendingMarker(now, time.Minute)),
	}, now)
	admitShips(&fleet, nil, nil)
	want := map[string]string{"cargo": "working", "relay": "working"}
	for _, l := range fleet.Stations {
		state, ok := want[l.ID]
		if !ok {
			state = "unknown"
		}
		if l.ShipState != state || l.Shipping != (state == "working") {
			t.Fatalf("%s: ship state %q shipping %v, want %q", l.ID, l.ShipState, l.Shipping, state)
		}
	}
}

// A pending-reply close after a PR-ready line keeps the PR ready, for the task and for its second mate.
func TestPendingReplyCloseKeepsPRReady(t *testing.T) {
	now := time.Now()
	const pr = "https://example.test/sample/repo/pull/7"
	done := statusLine(now, "done", "PR "+pr+" checks green", 3*time.Minute)
	marker := pendingMarker(now, 2*time.Minute)
	closed := pendingResolved(now, time.Minute)
	wing := ledgerEventLane("wing/ready", "ship", pr, done, marker, closed)
	wing.SecondMate = "relay"
	fleet := BuildFleet([]Lane{
		ledgerEventLane("ready", "ship", pr, done, marker, closed),
		wing,
		ledgerEventLane("relay", "secondmate", ""),
	}, now)
	admitShips(&fleet, nil, nil)
	want := map[string]struct {
		state    string
		shipping bool
	}{"ready": {"pr ready", true}, "wing/ready": {"pr ready", false}, "relay": {"pr ready", true}}
	for _, l := range fleet.Stations {
		if got := want[l.ID]; l.ShipState != got.state || l.Shipping != got.shipping {
			t.Fatalf("%s: ship state %q shipping %v, want %q shipping %v", l.ID, l.ShipState, l.Shipping, got.state, got.shipping)
		}
	}
}

// An untimestamped working line is fresh by its status file's write time, as the station grid reads it, for a main task and a second mate; a marker written after it does not refresh it.
func TestUntimestampedWorkingIsFreshByWriteTime(t *testing.T) {
	now := time.Now()
	written := func(id, kind string, age time.Duration, lines ...string) Lane {
		l := ledgerEventLane(id, kind, "", lines...)
		l.UpdatedAt = now.Add(-age)
		return l
	}
	fleet := BuildFleet([]Lane{
		written("cargo", "ship", time.Minute, "working: Ship cargo"),
		written("late", "ship", 3*time.Hour, "working: Ship late"),
		written("relay", "secondmate", time.Minute, "working: Ship relay"),
		written("drift", "secondmate", 3*time.Hour, "working: Ship drift"),
		written("marked", "ship", time.Minute, "working: Ship marked", pendingMarker(now, 0)),
	}, now)
	admitShips(&fleet, nil, nil)
	want := map[string]string{"cargo": "working", "relay": "working"}
	for _, l := range fleet.Stations {
		state, ok := want[l.ID]
		if !ok {
			state = "unknown"
		}
		if l.ShipState != state || l.Shipping != (state == "working") {
			t.Fatalf("%s: ship state %q shipping %v, want %q", l.ID, l.ShipState, l.Shipping, state)
		}
	}
}

// ledgerEventLane builds a lane from status lines the way the reader folds them.
func ledgerEventLane(id, kind, pr string, lines ...string) Lane {
	var events []Event
	for _, s := range lines {
		if e, ok := parseLine(s); ok {
			events = append(events, e)
		}
	}
	open := OpenDecisions(events, kind)
	l := Lane{ID: id, Kind: kind, Home: "main", PR: pr, Logged: true, Events: events, Decisions: open, State: laneState(events, open)}
	if e, ok := l.Latest(); ok {
		l.UpdatedAt = e.At
	}
	return l
}

func statusLine(now time.Time, verb, text string, age time.Duration) string {
	return fmt.Sprintf("%s [at=%d]: %s\n", verb, now.Add(-age).Unix(), text)
}

func pendingMarker(now time.Time, age time.Duration) string {
	return fmt.Sprintf("blocked [key=pending-reply-0a1b2c3d] [at=%d]: pending-reply-delivery-unknown: task=cargo\n", now.Add(-age).Unix())
}

func pendingResolved(now time.Time, age time.Duration) string {
	return fmt.Sprintf("resolved [key=pending-reply-0a1b2c3d] [at=%d]: pending-reply-resolved: host back\n", now.Add(-age).Unix())
}

// A ledger item in progress makes a second mate a working ship only with fresh evidence: a status line inside the two-hour window or a working crew.
func TestLedgerInProgressNeedsFreshEvidence(t *testing.T) {
	now := time.Now()
	ledger, err := beadsHomes([]byte(`[
		{"status":"in_progress","labels":["home:gone"]},
		{"status":"in_progress","labels":["home:alive"]},
		{"status":"in_progress","labels":["home:crewed"]},
		{"status":"in_progress","labels":["home:bare"]},
		{"status":"in_progress","labels":["home:held"]},
		{"status":"blocked","labels":["home:held"]}
	]`))
	if err != nil {
		t.Fatal(err)
	}
	crew := ledgerEventLane("crewed/task", "ship", "", statusLine(now, "working", "Ship task", time.Minute))
	crew.SecondMate = "crewed"
	fleet := BuildFleet([]Lane{
		ledgerEventLane("gone", "secondmate", "", statusLine(now, "working", "Old work", now.Sub(time.Date(2026, 11, 27, 12, 0, 0, 0, time.UTC)))),
		ledgerEventLane("alive", "secondmate", "", statusLine(now, "working", "Fresh work", time.Hour)),
		ledgerEventLane("crewed", "secondmate", ""),
		{ID: "bare", Kind: "secondmate", Home: "main"},
		{ID: "held", Kind: "secondmate", Home: "main"},
		crew,
	}, now)
	admitShips(&fleet, ledger, nil)
	want := map[string]struct {
		state    string
		shipping bool
	}{"gone": {"stale", false}, "bare": {"stale", false}, "held": {"blocked", true}, "alive": {"working", true}, "crewed": {"working", true}}
	for _, l := range fleet.Stations {
		if got, ok := want[l.ID]; ok && (l.ShipState != got.state || l.Shipping != got.shipping) {
			t.Fatalf("%s: ship state %q shipping %v, want %q shipping %v", l.ID, l.ShipState, l.Shipping, got.state, got.shipping)
		}
	}
}

// A ledger child that keeps the output pipe open cannot hold the board past the read's bound.
func TestBeadsReadIsBoundedWhenChildHoldsPipe(t *testing.T) {
	dir := t.TempDir()
	bd := filepath.Join(dir, "bd")
	if err := os.WriteFile(bd, []byte("#!/bin/sh\nsleep 5 &\necho '[]'\n"), 0700); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	_, err := readBeads(bd)
	if err == nil {
		t.Fatal("a ledger that holds its pipe open must read as a source error")
	}
	if elapsed := time.Since(start); elapsed > 4*time.Second {
		t.Fatalf("read took %v; the pipe must not hold the read past its delay", elapsed)
	}
}
