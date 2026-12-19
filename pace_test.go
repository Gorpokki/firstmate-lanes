package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func paceLane(id string, asks ...LaneRecordAsk) Lane {
	return Lane{ID: id, Record: &LaneRecord{Asks: asks}}
}

func TestPaceCountsNewClosedAndOldest(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	day := 24 * time.Hour
	fresh := LaneRecordAsk{Key: "fresh", Asked: now.Add(-2 * day)}
	old := LaneRecordAsk{Key: "old", Asked: now.Add(-20 * day)} // hidden for age on the board, still the oldest open
	gone := LaneRecordAsk{Key: "gone", Asked: now.Add(-3 * day)}
	path := filepath.Join(t.TempDir(), "ask-pace.json")
	r := NewReader()
	r.pacePath = path

	p, err := r.pace([]Lane{paceLane("a", fresh, old, gone)}, now)
	if err != nil {
		t.Fatal(err)
	}
	if p.New != 2 || p.Closed != 0 || !p.OldestAsked.Equal(old.Asked) {
		t.Fatalf("first reading: %+v", p)
	}

	// "gone" leaves the board; a restarted reader keeps the log from disk.
	r = NewReader()
	r.pacePath = path
	if p, err = r.pace([]Lane{paceLane("a", fresh, old)}, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if p.New != 2 || p.Closed != 1 {
		t.Fatalf("after a close: %+v", p)
	}

}

func TestPaceReaskedKeyIsNewAndOldClosesDropOut(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	day := 24 * time.Hour
	fresh := LaneRecordAsk{Key: "fresh", Asked: now.Add(-2 * day)}
	old := LaneRecordAsk{Key: "old", Asked: now.Add(-20 * day)}
	gone := LaneRecordAsk{Key: "gone", Asked: now.Add(-3 * day)}
	r := NewReader()
	r.pacePath = filepath.Join(t.TempDir(), "ask-pace.json")
	for i, asks := range [][]LaneRecordAsk{{fresh, old, gone}, {fresh, old}} {
		if _, err := r.pace([]Lane{paceLane("a", asks...)}, now.Add(time.Duration(i)*time.Hour)); err != nil {
			t.Fatal(err)
		}
	}

	// The same key asked again is a new ask; a close older than a week drops out of the count.
	again := LaneRecordAsk{Key: "gone", Asked: now.Add(8 * day)}
	p, err := r.pace([]Lane{paceLane("a", again)}, now.Add(9*day))
	if err != nil {
		t.Fatal(err)
	}
	if p.New != 1 || p.Closed != 2 || !p.OldestAsked.Equal(again.Asked) {
		t.Fatalf("a week on: %+v", p) // fresh and old closed at day 9; gone's close at hour 1 is past the week
	}

	if p, err = r.pace(nil, now.Add(30*day)); err != nil || p.OldestAsked != nil || p.New != 0 || p.Closed != 1 {
		t.Fatalf("nothing open, a month on: %+v %v", p, err) // only the re-asked ask closed this week
	}
}

func TestPaceLogThatCannotBeReadIsReadAgain(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	day := 24 * time.Hour
	fresh := LaneRecordAsk{Key: "fresh", Asked: now.Add(-2 * day)}
	gone := LaneRecordAsk{Key: "gone", Asked: now.Add(-3 * day)}
	path := filepath.Join(t.TempDir(), "ask-pace.json")
	if err := os.Mkdir(path, 0700); err != nil { // a folder where the log should be cannot be read
		t.Fatal(err)
	}
	r := NewReader()
	r.pacePath = path
	p, err := r.pace([]Lane{paceLane("a", fresh, gone)}, now)
	if err == nil || p.New != 2 {
		t.Fatalf("unreadable log: %+v %v", p, err)
	}
	if err = os.Remove(path); err != nil {
		t.Fatal(err)
	}

	w := NewReader()
	w.pacePath = path
	if _, err = w.pace([]Lane{paceLane("a", fresh, gone)}, now); err != nil {
		t.Fatal(err)
	}
	if _, err = w.pace([]Lane{paceLane("a", fresh)}, now.Add(time.Hour)); err != nil { // gone leaves the board
		t.Fatal(err)
	}
	if p, err = r.pace([]Lane{paceLane("a", fresh)}, now.Add(2*time.Hour)); err != nil || p.New != 2 || p.Closed != 1 { // gone was asked 3 days ago: new and closed
		t.Fatalf("log read on the next reading: %+v %v", p, err)
	}
}

func TestPaceLogThatCannotBeWrittenIsWrittenOnALaterReading(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root writes into a read-only folder")
	}
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	day := 24 * time.Hour
	fresh := LaneRecordAsk{Key: "fresh", Asked: now.Add(-2 * day)}
	gone := LaneRecordAsk{Key: "gone", Asked: now.Add(-3 * day)}
	dir := t.TempDir()
	path := filepath.Join(dir, "ask-pace.json")
	if err := os.Chmod(dir, 0500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(dir, 0700) })
	r := NewReader()
	r.pacePath = path
	p, err := r.pace([]Lane{paceLane("a", fresh, gone)}, now)
	if err == nil || p.New != 2 {
		t.Fatalf("unwritable log: %+v %v", p, err)
	}
	if err = os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}

	if p, err = r.pace([]Lane{paceLane("a", fresh, gone)}, now.Add(time.Hour)); err != nil || p.New != 2 {
		t.Fatalf("nothing changed, log saved: %+v %v", p, err)
	}
	w := NewReader()
	w.pacePath = path
	if p, err = w.pace([]Lane{paceLane("a", fresh)}, now.Add(2*time.Hour)); err != nil || p.Closed != 1 { // gone closed in the saved log
		t.Fatalf("saved log: %+v %v", p, err)
	}
}

func TestPaceFailureDoesNotFailTheFleetReading(t *testing.T) {
	home := t.TempDir()
	if err := os.Mkdir(filepath.Join(home, "state"), 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(home, "state", "ask-pace.json")
	if err := os.Mkdir(path, 0700); err != nil {
		t.Fatal(err)
	}
	r := NewReader()
	r.pacePath = path
	fleet, err := readFleet(r, home, nil)
	if err != nil || fleet.PaceError == "" {
		t.Fatalf("fleet with an unreadable pace log: error %v, paceError %q", err, fleet.PaceError)
	}
}
