package main

import (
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
		{ID: "cargo", Kind: "ship", Home: "main", State: "working", Logged: true, UpdatedAt: now},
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
