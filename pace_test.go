package main

import (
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

	// The same key asked again is a new ask; a close older than a week drops out of the count.
	again := LaneRecordAsk{Key: "gone", Asked: now.Add(8 * day)}
	if p, err = r.pace([]Lane{paceLane("a", again)}, now.Add(9*day)); err != nil {
		t.Fatal(err)
	}
	if p.New != 1 || p.Closed != 2 || !p.OldestAsked.Equal(again.Asked) {
		t.Fatalf("a week on: %+v", p) // fresh and old closed at day 9; gone's close at hour 1 is past the week
	}

	if p, err = r.pace(nil, now.Add(30*day)); err != nil || p.OldestAsked != nil || p.New != 0 || p.Closed != 1 {
		t.Fatalf("nothing open, a month on: %+v %v", p, err) // only the re-asked ask closed this week
	}
}
