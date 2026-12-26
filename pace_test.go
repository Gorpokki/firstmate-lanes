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
	old := LaneRecordAsk{Key: "old", Asked: now.Add(-20 * day)}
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

	again := LaneRecordAsk{Key: "gone", Asked: now.Add(8 * day)}
	p, err := r.pace([]Lane{paceLane("a", again)}, now.Add(9*day))
	if err != nil {
		t.Fatal(err)
	}
	if p.New != 1 || p.Closed != 2 || !p.OldestAsked.Equal(again.Asked) {
		t.Fatalf("a week on: %+v", p)
	}

	if p, err = r.pace(nil, now.Add(30*day)); err != nil || p.OldestAsked != nil || p.New != 0 || p.Closed != 1 {
		t.Fatalf("nothing open, a month on: %+v %v", p, err)
	}
}

func TestPaceLogThatCannotBeReadIsReadAgain(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	day := 24 * time.Hour
	fresh := LaneRecordAsk{Key: "fresh", Asked: now.Add(-2 * day)}
	gone := LaneRecordAsk{Key: "gone", Asked: now.Add(-3 * day)}
	path := filepath.Join(t.TempDir(), "ask-pace.json")
	if err := os.Mkdir(path, 0700); err != nil {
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
	if _, err = w.pace([]Lane{paceLane("a", fresh)}, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if p, err = r.pace([]Lane{paceLane("a", fresh)}, now.Add(2*time.Hour)); err != nil || p.New != 2 || p.Closed != 1 {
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
	if p, err = w.pace([]Lane{paceLane("a", fresh)}, now.Add(2*time.Hour)); err != nil || p.Closed != 1 {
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

func externalPaceReader(t *testing.T, asked, first time.Time) (*Reader, string) {
	t.Helper()
	_, feed := externalTestFeed(t, asked, map[string]string{"route-1": externalTestChoice})
	if err := os.Mkdir(filepath.Join(feed, "answers"), 0700); err != nil {
		t.Fatal(err)
	}
	r := NewReader()
	r.External = feed
	r.pacePath = filepath.Join(t.TempDir(), "ask-pace.json")
	if p := externalPace(t, r, first); p.OldestAsked == nil || !p.OldestAsked.Equal(asked) {
		t.Fatalf("open external ask: %+v", p)
	}
	return r, filepath.Join(feed, "answers", "route-1.json")
}

func externalPace(t *testing.T, r *Reader, at time.Time) Pace {
	t.Helper()
	lanes, err := LoadExternalAsks(r.External)
	if err != nil {
		t.Fatal(err)
	}
	p, err := r.pace(lanes, at)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func loggedCloses(t *testing.T, r *Reader) []time.Time {
	t.Helper()
	seen, err := loadSeenAsks(r.pacePath)
	if err != nil {
		t.Fatal(err)
	}
	var closes []time.Time
	for _, s := range seen {
		if s.Closed != nil {
			closes = append(closes, *s.Closed)
		}
	}
	return closes
}

func TestPaceLeavesOutAnExternalAskAnsweredBeforeThisWeek(t *testing.T) {
	now := time.Date(2026, 1, 20, 12, 0, 0, 0, time.UTC)
	r, answer := externalPaceReader(t, now.AddDate(0, 0, -12), now.AddDate(0, 0, -10))
	body := `{"key":"route-1","asked":"2026-01-08T12:00:00Z","answered_at":"2026-01-11T12:00:00Z"}`
	if err := os.WriteFile(answer, []byte(body), 0600); err != nil {
		t.Fatal(err)
	}
	if p := externalPace(t, r, now); p.Closed != 0 {
		t.Fatalf("answered 9 days before the reading, closed this week: %d, want 0", p.Closed)
	}
}

func TestPaceLogsTheRecordedAnswerTimeOfAnExternalAsk(t *testing.T) {
	now := time.Date(2026, 1, 20, 12, 0, 0, 0, time.UTC)
	answered := now.AddDate(0, 0, -2)
	for name, body := range map[string]string{
		"with asked":    `{"key":"route-1","asked":"2026-01-08T12:00:00Z","answered_at":"2026-01-18T12:00:00Z"}`,
		"without asked": `{"key":"route-1","answered_at":"2026-01-18T12:00:00Z"}`,
	} {
		t.Run(name, func(t *testing.T) {
			r, answer := externalPaceReader(t, now.AddDate(0, 0, -12), now.AddDate(0, 0, -10))
			if err := os.WriteFile(answer, []byte(body), 0600); err != nil {
				t.Fatal(err)
			}
			p, closes := externalPace(t, r, now), loggedCloses(t, r)
			if p.Closed != 1 || len(closes) != 1 || !closes[0].Equal(answered) {
				t.Fatalf("closed this week: %d, logged closes: %v, want 1 at %v", p.Closed, closes, answered)
			}
		})
	}
}

func TestPaceUsesTheReadingTimeWithoutAUsableAnswerTime(t *testing.T) {
	now := time.Date(2026, 1, 20, 12, 0, 0, 0, time.UTC)
	for name, body := range map[string]string{
		"no file":           "",
		"not JSON":          `{`,
		"no time":           `{"key":"route-1"}`,
		"impossible time":   `{"key":"route-1","answered_at":"2026-02-30T12:00:00Z"}`,
		"before asked":      `{"key":"route-1","answered_at":"2026-01-08T11:59:59Z"}`,
		"after the reading": `{"key":"route-1","answered_at":"2026-01-20T12:00:01Z"}`,
		"another key":       `{"key":"route-2","answered_at":"2026-01-18T12:00:00Z"}`,
		"another asked":     `{"key":"route-1","asked":"2026-01-07T12:00:00Z","answered_at":"2026-01-18T12:00:00Z"}`,
	} {
		t.Run(name, func(t *testing.T) {
			r, answer := externalPaceReader(t, now.AddDate(0, 0, -12), now.AddDate(0, 0, -10))
			if body != "" {
				if err := os.WriteFile(answer, []byte(body), 0600); err != nil {
					t.Fatal(err)
				}
			} else if err := os.Remove(filepath.Join(r.External, "asks", "route-1.json")); err != nil {
				t.Fatal(err)
			}
			p, closes := externalPace(t, r, now), loggedCloses(t, r)
			if p.Closed != 1 || len(closes) != 1 || !closes[0].Equal(now) {
				t.Fatalf("closed this week: %d, logged closes: %v, want 1 at %v", p.Closed, closes, now)
			}
		})
	}
}
