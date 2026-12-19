package main

import (
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
)

// StationLane is the lane contract shared by all four stations.
type StationLane struct {
	ID            string            `json:"id"`
	Name          string            `json:"name"`
	Title         string            `json:"title,omitempty"` // the backlog sentence of a lane without a record
	Home          string            `json:"home"`
	SecondMate    string            `json:"secondMate"`
	State         string            `json:"state"`
	SourceState   string            `json:"sourceState"`
	Shipping      bool              `json:"shipping,omitempty"`  // one of the Shipping now ships (admitShips)
	ShipState     string            `json:"shipState,omitempty"` // live state: working, paused, blocked, pr ready, stale or unknown
	Bead          string            `json:"bead,omitempty"`      // the Beads item a task works, from its task meta
	Now           string            `json:"now"`
	UpdatedAt     time.Time         `json:"updatedAt"`
	History       []StationChange   `json:"history,omitempty"` // the whole status log; the polled web reading leaves it out
	HistoryLines  int               `json:"historyLines"`
	Asks          []StationAsk      `json:"asks"`
	Reports       []LaneReport      `json:"reports,omitempty"` // the lane's reports shelf, read ones included
	Start         time.Time         `json:"start"`
	Ticket        *LaneRecordLink   `json:"ticket,omitempty"`
	InvalidAsks   int               `json:"invalidAsks"`
	ReturnedSince *time.Time        `json:"returnedSince,omitempty"`
	HeldSince     *time.Time        `json:"heldSince,omitempty"`   // the backlog hold's (since YYYY-MM-DD); zero when the line has none
	Held          int               `json:"held,omitempty"`        // how many of InvalidAsks are backlog holds, not status-line decisions
	Decisions     []StationDecision `json:"decisions,omitempty"`   // the open status-line decisions and holds the crew keeps: key, time and text
	HoldNote      string            `json:"holdNote,omitempty"`    // first line of the first hold note
	Kind          string            `json:"kind,omitempty"`        // the lane's task kind; admitShips folds tasks into their second mate
	Messageable   bool              `json:"messageable,omitempty"` // the lane's crew can take a message from the Lane station
	blocked       bool              // an open blocked decision that is not a parent-delivery marker (shipBlocked)
	logged        bool              // the lane has its own status log
	live          string            // the state the ship rules read (shipLive)
}

// StationDecision is one open status-line decision (or backlog hold): free text the board cannot answer.
type StationDecision struct {
	Key  string    `json:"key"`
	At   time.Time `json:"at"`
	Text string    `json:"text"`
	Hold bool      `json:"hold,omitempty"`
}
type StationChange struct {
	At    time.Time `json:"at"`
	State string    `json:"state"`
	Text  string    `json:"text"`
}
type StationAsk = LaneRecordAsk

// historyPageLines bounds one page of a lane's status log; the Lane station draws one page at a time.
const historyPageLines = 100

// HistoryPage is one page of a lane's status log, oldest line first.
type HistoryPage struct {
	Total int             `json:"total"`
	From  int             `json:"from"`            // index of the page's first line in the whole log
	Until *time.Time      `json:"until,omitempty"` // time of the line after the page; absent on the newest page
	Lines []StationChange `json:"lines"`
}

// historyPage returns the page that ends before line index before. A before outside the log gives the newest page.
func historyPage(history []StationChange, before int) HistoryPage {
	if before <= 0 || before > len(history) {
		before = len(history)
	}
	from := max(0, before-historyPageLines)
	page := HistoryPage{Total: len(history), From: from, Lines: history[from:before]}
	if before < len(history) {
		page.Until = &history[before].At
	}
	return page
}

func readOnlyReason(lane StationLane) string {
	if lane.Home == "local" && lane.SecondMate == "" {
		return "Local drop-in lanes have no owning home to receive answers."
	}
	return "This ask has no verifiable task ID, so it cannot be answered here."
}

// Hidden counts what is older than 7 days and so off the board: fixed-form asks and status-line decisions apart.
type Hidden struct{ Asks, Decisions int }

func stationLane(l Lane, at time.Time) (StationLane, Hidden) {
	// A lane without a record is named by its ID, as the reference board does; its sentence stays as Title.
	out := StationLane{ID: l.ID, Name: l.ID, SourceState: l.State, UpdatedAt: l.UpdatedAt, Asks: []StationAsk{}, History: []StationChange{}}
	out.Home, out.SecondMate, out.Kind = l.Home, l.SecondMate, l.Kind
	out.Messageable = laneMessageable(l)
	out.blocked = shipBlocked(l)
	out.logged = l.Logged
	out.live = shipLive(l, at)
	if e, ok := l.Latest(); ok {
		out.Now = e.Text
	}
	var hidden Hidden
	var returned int
	hidden.Decisions, returned = returnDecisions(l.Decisions, at, &out)
	out.InvalidAsks = l.InvalidAsks + returned
	if l.Record == nil && l.Title != l.ID {
		out.Title = l.Title
	}
	if l.Record != nil {
		out.Name = l.Title
		out.Start, out.Ticket = l.Record.Start, l.Record.Ticket
		out.Now = l.Record.Now
		out.Reports = shelfReports(l)
		for _, ask := range l.Record.Asks {
			if !ask.Asked.IsZero() && ask.Asked.Before(at.Add(-7*24*time.Hour)) && !(l.CurrentCaptainHold && ask.Key == l.ID) && l.External == "" {
				hidden.Asks++
				continue
			}
			ask.Answerable = (l.OwnerDir != "" || l.External != "") && nativeTaskKey(ask.Key)
			ask.Media = mediaURLs(ask.Media, l.ID, l.MediaDir != "")
			out.Asks = append(out.Asks, ask)
		}
	}
	for _, e := range l.Events {
		out.History = append(out.History, StationChange{At: e.At, State: e.Verb, Text: e.Text})
	}
	sort.SliceStable(out.History, func(i, j int) bool { return out.History[i].At.Before(out.History[j].At) })
	out.HistoryLines = len(out.History)
	out.State = stationLaneState(l, len(out.Asks)+returned, at)
	if l.Kind != "secondmate" {
		out.Bead = l.Bead
		out.ShipState = shipState(l, out.live)
		out.Shipping = shipsNow(out.ShipState)
	}
	return out, hidden
}

// shipLive is the state the ship rules read. Lane state already leaves delivery markers out, so
// a lane whose only open decisions are markers reads its latest state verb. A working line older
// than two hours is stale.
func shipLive(l Lane, at time.Time) string {
	live := l.State
	if live != "working" {
		return live
	}
	e, _ := latestStateEvent(l.Events)
	since := e.At
	if since.IsZero() {
		if last, _ := l.Latest(); last == e {
			since = l.UpdatedAt
		}
	}
	if since.IsZero() || at.Sub(since) >= 2*time.Hour {
		return "stale"
	}
	return live
}

var prURLRe = regexp.MustCompile(`^https://[^\s/]+/\S+/[0-9]+$`)

// shipState is a task's ship state from its live state. working needs a fresh working line;
// blocked needs an open blocked decision that is not a parent-delivery marker; pr ready needs the
// pr= that Firstmate wrote and a done or paused line that names that exact PR. A retained PR link
// alone is not readiness. Any other state is unknown and does not ship.
func shipState(l Lane, live string) string {
	if !l.Logged {
		return "unknown"
	}
	switch live {
	case "working":
		return "working"
	case "blocked":
		if shipBlocked(l) {
			return "blocked"
		}
	case "done", "paused":
		if e, _ := latestStateEvent(l.Events); !l.MergeRecorded && prURLRe.MatchString(l.PR) && namesPR(e.Text, l.PR) {
			return "pr ready"
		}
		if live == "paused" {
			return "paused"
		}
	}
	return "unknown"
}

// shipsNow reports the ship states that enter Shipping now. A paused state is shown in the lane's detail only.
func shipsNow(state string) bool {
	return state == "working" || state == "pr ready" || state == "blocked"
}

// namesPR reports whether text carries pr as a whole word, so pull/70 does not name pull/7.
func namesPR(text, pr string) bool {
	return slices.ContainsFunc(strings.Fields(text), func(word string) bool { return strings.TrimRight(word, ".,;:") == pr })
}

// shipBlocked reports an open blocked decision that is not a parent-delivery marker. The
// pending-reply- keys are Firstmate's reserved delivery markers, so a stale one is not blockage.
func shipBlocked(l Lane) bool {
	live := false
	for _, d := range l.Decisions {
		if d.Verb != "blocked" {
			return false
		}
		live = live || !deliveryMarker(d)
	}
	return live
}

// returnDecisions folds open status-line decisions. Each is free text, not a fixed-form ask
// (ADR 0003): the crew holds it and the board only counts and lists it, with no answer path.
// Its text also stays in the lane's status log, and its oldest known time is the lane's wait.
func returnDecisions(ds []Decision, at time.Time, out *StationLane) (hidden, returned int) {
	for _, d := range ds {
		if deliveryMarker(d) {
			continue // delivery bookkeeping, not a decision to return
		}
		if !d.At.IsZero() && d.At.Before(at.Add(-7*24*time.Hour)) && d.Verb != "captain-hold" { // a hold stays until released
			hidden++
			continue
		}
		returned++
		out.Decisions = append(out.Decisions, StationDecision{Key: d.Key, At: d.At, Text: d.Text, Hold: d.Verb == "captain-hold"})
		since := &out.ReturnedSince
		if d.Verb == "captain-hold" {
			since = &out.HeldSince
		}
		if *since == nil || (*since).IsZero() || (!d.At.IsZero() && d.At.Before(**since)) {
			when := d.At
			*since = &when
		}
		if d.Verb == "captain-hold" { // a backlog hold has no status line to keep its text
			out.Held++
			if out.HoldNote == "" {
				out.HoldNote, _, _ = strings.Cut(strings.TrimSpace(d.Text), "\n")
			}
			out.History = append(out.History, StationChange{At: d.At, State: d.Verb, Text: d.Text})
		}
	}
	return hidden, returned
}

// waitSince is the oldest known time the lane waits from; zero when no time is known.
func (l StationLane) waitSince() time.Time {
	var t time.Time
	for _, ask := range l.Asks {
		if !ask.Asked.IsZero() && (t.IsZero() || ask.Asked.Before(t)) {
			t = ask.Asked
		}
	}
	if len(l.Asks) == 0 && l.ReturnedSince != nil {
		t = *l.ReturnedSince
	} else if len(l.Asks) == 0 && l.HeldSince != nil {
		t = *l.HeldSince
	} else if len(l.Asks) == 0 && l.State == "needs you" {
		t = l.UpdatedAt
	}
	return t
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

func stationFleet(lanes []Lane, at time.Time) ([]StationLane, Hidden, float64) {
	out := make([]StationLane, 0, len(lanes))
	var hidden Hidden
	autonomous := 0
	for _, lane := range lanes {
		row, old := stationLane(lane, at)
		hidden.Asks += old.Asks
		hidden.Decisions += old.Decisions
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
		if ta, tb := a.waitSince(), b.waitSince(); a.State == "needs you" && !ta.Equal(tb) {
			return tb.IsZero() || !ta.IsZero() && ta.Before(tb) // an unknown wait follows every known one
		}
		return a.ID < b.ID
	})
	share := 0.0
	if len(lanes) > 0 {
		share = float64(autonomous) / float64(len(lanes))
	}
	return out, hidden, share
}
