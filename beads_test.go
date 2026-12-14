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
