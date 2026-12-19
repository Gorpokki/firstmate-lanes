package main

import (
	"fmt"
	"strings"
	"time"
)

// Fleet is the single reading consumed by web, terminal and JSON output.
type Fleet struct {
	UpdatedAt       time.Time     `json:"updatedAt"`
	Stations        []StationLane `json:"stationLanes"`
	HiddenAsks      int           `json:"hiddenAsks"`
	HiddenDecisions int           `json:"hiddenDecisions"`
	AutonomyShare   float64       `json:"autonomyShare"`
	ChangedLanes    []string      `json:"changedLanes"`
	LastLookAt      *time.Time    `json:"lastLookAt,omitempty"` // when the last look was saved; absent when none exists
	BeadsError      string        `json:"beadsError,omitempty"` // the Beads ledger read failed; fleet evidence still counts
	PaceError       string        `json:"paceError,omitempty"`
	Pace            Pace          `json:"pace"`
}

func BuildFleet(lanes []Lane, at time.Time) Fleet {
	f := Fleet{UpdatedAt: at, ChangedLanes: []string{}}
	var hidden Hidden
	f.Stations, hidden, f.AutonomyShare = stationFleet(lanes, at)
	f.HiddenAsks, f.HiddenDecisions = hidden.Asks, hidden.Decisions
	return f
}

func tail[T any](s []T, n int) []T {
	n = max(n, 0)
	if len(s) > n {
		return s[len(s)-n:]
	}
	return s
}
func oneLine(s string) string { return strings.Join(strings.Fields(s), " ") }

// hiddenWords says what the board hides for age, by kind, leaving out a zero part. The web header
// words the same sentence in web/stations.ts.
func hiddenWords(asks, decisions int) string {
	var parts []string
	if asks > 0 {
		parts = append(parts, plural(asks, "ask"))
	}
	if decisions > 0 {
		parts = append(parts, plural(decisions, "status-line decision"))
	}
	if len(parts) == 0 {
		return ""
	}
	return strings.Join(parts, " and ") + " older than 7 days hidden"
}

func plural(n int, word string) string {
	if n == 1 {
		return "1 " + word
	}
	return fmt.Sprintf("%d %ss", n, word)
}
