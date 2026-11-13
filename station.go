package main

import (
	"slices"
	"sort"
	"time"
)

// stationHistoryTail bounds the history each reading carries: the newest lines.
// Older lines are read a page of this many at a time.
const stationHistoryTail = 30

// StationLane is the lane contract shared by all four stations.
type StationLane struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Home        string          `json:"home"`
	SecondMate  string          `json:"secondMate"`
	State       string          `json:"state"`
	SourceState string          `json:"sourceState"`
	Now         string          `json:"now"`
	UpdatedAt   time.Time       `json:"updatedAt"`
	History     []StationChange `json:"history"`
	// HistoryCount is the length of the lane's whole history; History is its newest lines.
	HistoryCount int             `json:"historyCount"`
	Asks         []StationAsk    `json:"asks"`
	Start        time.Time       `json:"start"`
	Ticket       *LaneRecordLink `json:"ticket,omitempty"`
	InvalidAsks  int             `json:"invalidAsks"`
	Progress     float64         `json:"progress"`
}
type StationChange struct {
	At    time.Time `json:"at"`
	State string    `json:"state"`
	Text  string    `json:"text"`
}
type StationAsk = LaneRecordAsk

func readOnlyReason(lane StationLane) string {
	if lane.Home == "local" && lane.SecondMate == "" {
		return "Local drop-in lanes have no owning home to receive answers."
	}
	return "This ask has no verifiable task ID, so it cannot be answered here."
}

func stationLane(l Lane, at time.Time) (StationLane, int) {
	out := StationLane{ID: l.ID, Name: l.Title, SourceState: l.State, UpdatedAt: l.UpdatedAt, Asks: []StationAsk{}, History: []StationChange{}}
	out.Home, out.SecondMate = l.Home, l.SecondMate
	if e, ok := l.Latest(); ok {
		out.Now = e.Text
	}
	hidden := 0
	for _, d := range l.Decisions {
		if !d.At.IsZero() && d.At.Before(at.Add(-7*24*time.Hour)) {
			hidden++
			continue
		}
		ask := StationAsk{Key: d.Key, Form: "discussion", Topic: d.Text, Question: d.Text, MustDecide: []string{d.Text}, Reason: "Crew needs your answer", Effort: "read", Asked: d.At}
		ask.Answerable = l.OwnerDir != "" && nativeTaskKey(ask.Key)
		out.Asks = append(out.Asks, ask)
	}
	if l.Record != nil {
		out.Start, out.Ticket, out.InvalidAsks = l.Record.Start, l.Record.Ticket, l.InvalidAsks
		out.Now = l.Record.Now
		for _, ask := range l.Record.Asks {
			if !ask.Asked.IsZero() && ask.Asked.Before(at.Add(-7*24*time.Hour)) {
				hidden++
				continue
			}
			ask.Answerable = l.OwnerDir != "" && nativeTaskKey(ask.Key)
			out.Asks = append(out.Asks, ask)
		}
	}
	all := stationHistory(l)
	out.History, out.HistoryCount = slices.Clone(tail(all, stationHistoryTail)), len(all)
	out.State = stationLaneState(l, len(out.Asks), at)
	out.Progress = stationLaneProgress(out)
	return out, hidden
}

// stationHistory is the lane's whole history, oldest first.
func stationHistory(l Lane) []StationChange {
	out := make([]StationChange, 0, len(l.Events))
	for _, e := range l.Events {
		out = append(out, StationChange{At: e.At, State: e.Verb, Text: e.Text})
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].At.Before(out[j].At) })
	return out
}

// StationHistoryPage is lines From up to From+len(History) of a lane's Total history lines, oldest first.
type StationHistoryPage struct {
	From    int             `json:"from"`
	Total   int             `json:"total"`
	History []StationChange `json:"history"`
}

// stationHistoryPage reads lines [from, to) of a lane's history: at most one page and the line after it,
// which tells how long the page's last line lasted.
func stationHistoryPage(lanes []Lane, id string, from, to int) (StationHistoryPage, bool) {
	i := slices.IndexFunc(lanes, func(l Lane) bool { return l.ID == id })
	if i < 0 {
		return StationHistoryPage{}, false
	}
	all := stationHistory(lanes[i])
	from = min(max(from, 0), len(all))
	to = min(max(to, from), len(all), from+stationHistoryTail+1)
	return StationHistoryPage{From: from, Total: len(all), History: all[from:to]}, true
}

func stationLaneState(l Lane, asks int, at time.Time) string {
	switch {
	case asks > 0:
		return "needs you"
	case l.State == "needs you" && l.Record != nil && !l.HadRecordAsks && len(l.Record.Asks) == 0 && !l.UpdatedAt.IsZero() && !l.UpdatedAt.Before(at.Add(-7*24*time.Hour)):
		return "needs you"
	case l.State == "done":
		return "done"
	case l.State == "working" && !l.UpdatedAt.IsZero() && at.Sub(l.UpdatedAt) < 2*time.Hour:
		return "working"
	case l.State == "waiting":
		return "waiting"
	default:
		return "holding"
	}
}

func stationLaneProgress(out StationLane) float64 {
	switch {
	case out.SourceState == "failed" || out.State == "done":
		return 1
	case out.State == "working" || out.State == "needs you":
		return .72
	case out.State == "waiting":
		return .48
	default:
		return .35
	}
}

func stationFleet(lanes []Lane, at time.Time) ([]StationLane, int, float64) {
	out := make([]StationLane, 0, len(lanes))
	hidden, autonomous := 0, 0
	for _, lane := range lanes {
		row, old := stationLane(lane, at)
		hidden += old
		involved := lane.HadRecordAsks || lane.State == "needs you"
		for _, e := range lane.Events {
			if e.Verb == "needs-decision" || e.Verb == "blocked" || e.Verb == "needs you" {
				involved = true
				break
			}
		}
		if !involved && len(lane.Decisions) == 0 {
			autonomous++
		}
		out = append(out, row)
	}
	rank := map[string]int{"needs you": 0, "waiting": 1, "working": 2, "done": 3, "holding": 4}
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if rank[a.State] != rank[b.State] {
			return rank[a.State] < rank[b.State]
		}
		oldest := func(l StationLane) time.Time {
			var t time.Time
			for i, ask := range l.Asks {
				if i == 0 || ask.Asked.Before(t) {
					t = ask.Asked
				}
			}
			return t
		}
		if a.State == "needs you" && !oldest(a).Equal(oldest(b)) {
			return oldest(a).Before(oldest(b))
		}
		return a.ID < b.ID
	})
	share := 0.0
	if len(lanes) > 0 {
		share = float64(autonomous) / float64(len(lanes))
	}
	return out, hidden, share
}
