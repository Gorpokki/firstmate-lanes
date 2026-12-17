package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestStationFreshnessRecoversIndependentlyPerLane(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	lanes := []Lane{
		{ID: "alpha", State: "working", UpdatedAt: now},
		{ID: "beta", State: "working", UpdatedAt: now.Add(-2 * time.Hour)},
		{ID: "paused", State: "paused", UpdatedAt: now.Add(-24 * time.Hour)},
		{ID: "done", State: "done", UpdatedAt: now.Add(-24 * time.Hour)},
	}
	type shown struct{ state, source string }
	check := func(at time.Time, want map[string]shown) {
		t.Helper()
		rows, _, _ := stationFleet(lanes, at)
		got := make(map[string]shown, len(rows))
		for _, row := range rows {
			got[row.ID] = shown{row.State, row.SourceState}
		}
		for id, w := range want {
			if got[id] != w {
				t.Errorf("%s = %+v; want %+v", id, got[id], w)
			}
		}
	}
	check(now, map[string]shown{"alpha": {"working", "working"}, "beta": {"holding", "working"}, "paused": {"holding", "paused"}, "done": {"done", "done"}})
	lanes[0].UpdatedAt = now.Add(-2 * time.Hour)
	check(now, map[string]shown{"alpha": {"holding", "working"}, "beta": {"holding", "working"}, "paused": {"holding", "paused"}, "done": {"done", "done"}})
	lanes[0].UpdatedAt = now
	check(now, map[string]shown{"alpha": {"working", "working"}, "beta": {"holding", "working"}, "paused": {"holding", "paused"}, "done": {"done", "done"}})
}

func TestStationStateBoundaries(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	cases := []struct {
		name, state string
		updated     time.Time
		decisions   []Decision
		want        string
		hidden      Hidden
	}{
		{"recent work", "working", now.Add(-time.Hour), nil, "working", Hidden{}},
		{"silent work", "working", now.Add(-2 * time.Hour), nil, "holding", Hidden{}},
		{"parked", "paused", now, nil, "holding", Hidden{}},
		{"waiting", "waiting", now, nil, "waiting", Hidden{}},
		{"done", "done", now, nil, "done", Hidden{}},
		{"seven day ask", "needs-decision", now, []Decision{{Key: "choice", At: now.Add(-7 * 24 * time.Hour)}}, "needs you", Hidden{}},
		{"old ask", "needs-decision", now, []Decision{{Key: "choice", At: now.Add(-7*24*time.Hour - time.Second)}}, "holding", Hidden{Decisions: 1}},
		{"undated ask stays visible", "needs-decision", now, []Decision{{Key: "choice"}}, "needs you", Hidden{}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			lane, hidden := stationLane(Lane{ID: "example", State: c.state, UpdatedAt: c.updated, Decisions: c.decisions}, now)
			if lane.State != c.want || hidden != c.hidden {
				t.Fatalf("state=%q hidden=%+v; want %q %+v", lane.State, hidden, c.want, c.hidden)
			}
		})
	}
}

func TestOnlyOwnedNativeAsksAreAnswerable(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	ask := LaneRecordAsk{Form: "choice", Key: "route", Question: "Route?", Reason: "Pick", Effort: "quick", Asked: now, Choices: []LaneRecordChoice{{Label: "A", Effect: "a"}, {Label: "B", Effect: "b"}}}
	owned, _ := stationLane(Lane{ID: "owned", OwnerDir: "/home", State: "needs you", Record: &LaneRecord{Asks: []LaneRecordAsk{ask}}}, now)
	local, _ := stationLane(Lane{ID: "local/dropin", Home: "local", OwnerDir: "", State: "needs you", Record: &LaneRecord{Asks: []LaneRecordAsk{ask}}}, now)
	if len(owned.Asks) != 1 || len(local.Asks) != 1 {
		t.Fatalf("asks owned=%d local=%d, want 1 each", len(owned.Asks), len(local.Asks))
	}
	for _, a := range owned.Asks {
		if !a.Answerable {
			t.Fatalf("owned native ask %q not answerable", a.Key)
		}
	}
	for _, a := range local.Asks {
		if a.Answerable {
			t.Fatalf("drop-in ask %q answerable without an owning home", a.Key)
		}
	}
}

func TestStatusLineAsksGoBackToTheCrewAsACount(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	ask := LaneRecordAsk{Form: "choice", Key: "route", Question: "Route?", Reason: "Pick", Effort: "quick", Asked: now, Choices: []LaneRecordChoice{{Label: "A", Effect: "a"}, {Label: "B", Effect: "b"}}}
	cases := []struct {
		name  string
		lane  Lane
		asks  int
		count int
		state string
	}{
		{"free text", Lane{State: "needs-decision", Events: []Event{{Verb: "needs-decision", Key: "route", At: now, Text: "Pick north or south?"}}, Decisions: []Decision{{Key: "route", Verb: "needs-decision", At: now, Text: "Pick north or south?"}}}, 0, 1, "needs you"},
		{"undated", Lane{State: "needs-decision", Decisions: []Decision{{Key: "route", Verb: "needs-decision"}}}, 0, 1, "needs you"},
		{"keyless block", Lane{State: "blocked", Decisions: []Decision{{Key: "default", Verb: "blocked", At: now}}}, 0, 1, "needs you"},
		{"captain hold", Lane{State: "needs-decision", Hold: "Pick the bump", Decisions: []Decision{{Key: "example", Verb: "captain-hold", Text: "Pick the bump"}}}, 0, 1, "needs you"},
		{"older than seven days", Lane{State: "needs-decision", Decisions: []Decision{{Key: "route", Verb: "needs-decision", At: now.Add(-8 * 24 * time.Hour)}}}, 0, 0, "holding"},
		{"record keeps fixed forms", Lane{State: "needs you", InvalidAsks: 2, Record: &LaneRecord{Asks: []LaneRecordAsk{ask}}}, 1, 2, "needs you"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			c.lane.ID, c.lane.OwnerDir = "example", "/home"
			row, _ := stationLane(c.lane, now)
			if len(row.Asks) != c.asks || row.InvalidAsks != c.count || row.State != c.state {
				t.Fatalf("asks=%d count=%d state=%q; want %d %d %q", len(row.Asks), row.InvalidAsks, row.State, c.asks, c.count, c.state)
			}
			for _, d := range c.lane.Decisions {
				if d.Text != "" && !slices.ContainsFunc(row.History, func(h StationChange) bool { return h.Text == d.Text }) {
					t.Fatalf("status text %q not kept in the log: %+v", d.Text, row.History)
				}
			}
		})
	}
}

func TestZeroTimeReceiptHidesNothing(t *testing.T) {
	r := &Reader{}
	if err := r.acknowledge("/home", "owned", "route", time.Time{}); err != nil {
		t.Fatal(err)
	}
	lanes := []Lane{{ID: "owned", OwnerDir: "/home", Decisions: []Decision{{Key: "route", Verb: "needs-decision"}}}}
	r.removeAccepted(lanes)
	if len(lanes[0].Decisions) != 1 {
		t.Fatal("zero-time receipt hid a re-held undated ask")
	}
	stale := &Reader{accepted: map[string]time.Time{receiptID("/home", "owned", "route"): {}}}
	stale.removeAccepted(lanes)
	if len(lanes[0].Decisions) != 1 {
		t.Fatal("persisted zero-time receipt hid a re-held undated ask")
	}
}

func TestRegisteredHomeNamedLocalStaysAnswerable(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	ask := LaneRecordAsk{Form: "discussion", Key: "route", Topic: "Route", MustDecide: []string{"Route"}, Reason: "Pick", Effort: "read", Asked: now}
	row, _ := stationLane(Lane{ID: "local/build", Home: "local", SecondMate: "local", OwnerDir: "/home", State: "needs you", Record: &LaneRecord{Asks: []LaneRecordAsk{ask}}}, now)
	if len(row.Asks) != 1 || !row.Asks[0].Answerable {
		t.Fatalf("second mate aliased local lost answerability: %+v", row.Asks)
	}
}

func TestStationFleetOrdersNeedsYouByOldestAskThenStates(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	decided := func(id string, at time.Time) Lane {
		ask := LaneRecordAsk{Form: "discussion", Key: id, Topic: id, MustDecide: []string{id}, Reason: "Pick", Effort: "read", Asked: at}
		return Lane{ID: id, OwnerDir: "/home", State: "needs you", UpdatedAt: now, Record: &LaneRecord{Asks: []LaneRecordAsk{ask}}}
	}
	lanes := []Lane{
		{ID: "holding", State: "paused", UpdatedAt: now},
		decided("needs-new", now.Add(-24*time.Hour)),
		{ID: "working", State: "working", UpdatedAt: now.Add(-time.Hour)},
		{ID: "undated", OwnerDir: "/home", State: "needs-decision", UpdatedAt: now, Decisions: []Decision{{Key: "undated", Verb: "needs-decision"}}},
		{ID: "done", State: "done", UpdatedAt: now},
		decided("needs-old", now.Add(-72*time.Hour)),
		{ID: "waiting", State: "waiting", UpdatedAt: now},
		{ID: "quiet", State: "needs you", UpdatedAt: now, Record: &LaneRecord{}},
		decided("needs-mixed", time.Time{}),
	}
	mixed := &lanes[len(lanes)-1].Record.Asks
	*mixed = append(*mixed, LaneRecordAsk{Form: "discussion", Key: "dated", Topic: "dated", MustDecide: []string{"dated"}, Reason: "Pick", Effort: "read", Asked: now.Add(-48 * time.Hour)})
	rows, _, _ := stationFleet(lanes, now)
	got := make([]string, len(rows))
	for i, row := range rows {
		got[i] = row.ID
	}
	// A lane with no known wait (a returned ask with no time) follows every lane whose wait is known.
	if want := []string{"needs-old", "needs-mixed", "needs-new", "quiet", "undated", "waiting", "working", "done", "holding"}; !slices.Equal(got, want) {
		t.Fatalf("order = %v, want %v", got, want)
	}
}

func TestStationFleetWaitsBlockedLaneFromItsUpdateBeforeUndatedReturn(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	lanes := []Lane{
		{ID: "alpha", OwnerDir: "/home", State: "needs-decision", UpdatedAt: now, Decisions: []Decision{{Key: "alpha", Verb: "needs-decision"}}},
		{ID: "zeta", State: "needs you", UpdatedAt: now.Add(-48 * time.Hour), Record: &LaneRecord{}},
	}
	rows, _, _ := stationFleet(lanes, now)
	got := []string{rows[0].ID, rows[1].ID}
	if want := []string{"zeta", "alpha"}; !slices.Equal(got, want) {
		t.Fatalf("order = %v, want %v", got, want)
	}
}

func collisionFixture(t *testing.T, dropInName string) (string, *Reader) {
	t.Helper()
	home := t.TempDir()
	for _, dir := range []string{"state", "data", "mate/state", "mate/data"} {
		if err := os.MkdirAll(filepath.Join(home, dir), 0700); err != nil {
			t.Fatal(err)
		}
	}
	dropIn := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dropIn, "lanes"), 0700); err != nil {
		t.Fatal(err)
	}
	files := map[string]string{
		filepath.Join(home, "data", "secondmates.md"):           "- local - Local crew (home: mate)\n",
		filepath.Join(home, "mate", "state", "build.status"):    "working [at=1768046400]: Building example",
		filepath.Join(dropIn, "lanes", dropInName+".lane.json"): `{"name":"Drop-in lane","state":"working","now":"Synthetic","start":"2026-01-10T12:00:00Z"}`,
	}
	for path, content := range files {
		if err := os.WriteFile(path, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	reader := NewReader()
	reader.DropIn = dropIn
	return home, reader
}

func TestCanonicalLaneIDCollisionFailsWholeFleet(t *testing.T) {
	home, reader := collisionFixture(t, "build")
	if _, err := reader.LoadFleet(home); err == nil || !strings.Contains(err.Error(), "local/build") {
		t.Fatalf("colliding lane IDs loaded: err=%v", err)
	}
}

func TestLocalAliasWithoutCollisionStillLoads(t *testing.T) {
	home, reader := collisionFixture(t, "scratch")
	lanes, err := reader.LoadFleet(home)
	if err != nil {
		t.Fatal(err)
	}
	homes := map[string]string{}
	for _, lane := range lanes {
		homes[lane.ID] = lane.Home
	}
	if homes["local/build"] != "local" || homes["local/scratch"] != "local" {
		t.Fatalf("aliased and drop-in lanes not both loaded: %v", homes)
	}
}

func TestRegisteredHomeLanes(t *testing.T) {
	home := t.TempDir()
	for _, dir := range []string{"state", "data", "mate/state", "mate/data"} {
		if err := os.MkdirAll(filepath.Join(home, dir), 0700); err != nil {
			t.Fatal(err)
		}
	}
	for name, content := range map[string]string{
		"state/build.status":      "working [at=1768046400]: Building example",
		"data/secondmates.md":     "- design - Design crew (home: mate)\n",
		"mate/state/build.status": "done [at=1768046400]: Example shipped",
	} {
		if err := os.WriteFile(filepath.Join(home, name), []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	lanes, err := NewReader().LoadFleet(home)
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]Lane{}
	for _, l := range lanes {
		found[l.ID] = l
	}
	if found["build"].Home != "main" || found["design/build"].SecondMate != "design" || found["design/build"].State != "done" {
		t.Fatalf("registered homes not represented: %#v", found)
	}
}

func TestAutonomyIncludesStructuredAskHistory(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	lanes := []Lane{
		{ID: "automatic", State: "done"},
		{ID: "answered", State: "done", HadRecordAsks: true},
		{ID: "past-help", State: "done", Events: []Event{{Verb: "needs you", At: now.Add(-time.Hour)}}},
		{ID: "status-help", State: "done", Events: []Event{{Verb: "blocked", At: now.Add(-time.Hour)}}},
	}
	if got := BuildFleet(lanes, now).AutonomyShare; got != 0.25 {
		t.Fatalf("autonomy=%v, want one untouched lane out of four", got)
	}
}

func TestCaptainHoldTextStaysInLaneViewOfLongLog(t *testing.T) {
	home := t.TempDir()
	for _, dir := range []string{"state", "data"} {
		if err := os.MkdirAll(filepath.Join(home, dir), 0700); err != nil {
			t.Fatal(err)
		}
	}
	start := time.Date(2026, 1, 4, 12, 0, 0, 0, time.UTC)
	var status strings.Builder
	for i := 0; i < 6; i++ {
		fmt.Fprintf(&status, "working: early step %d\n", i)
	}
	status.WriteString("needs-decision [key=old]: early question\nresolved [key=old]: early answer\n")
	for i := 0; i < 20; i++ {
		fmt.Fprintf(&status, "working [at=%d]: recent step %d\n", start.Add(time.Duration(i)*time.Minute).Unix(), i)
	}
	files := map[string]string{
		filepath.Join(home, "data", "backlog.md"):     "## In flight\n- [ ] legacy - Legacy lane (kind: ship) (hold: Owner picks the route) (hold-kind: captain)\n",
		filepath.Join(home, "state", "legacy.status"): status.String(),
	}
	for path, content := range files {
		if err := os.WriteFile(path, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	lanes, err := NewReader().Load(home)
	if err != nil {
		t.Fatal(err)
	}
	m := model{fleet: BuildFleet(lanes, start.Add(time.Hour)), view: 3, w: 100, h: 30}
	if view := m.View(); !strings.Contains(view, "Owner picks the route") || !strings.Contains(view, "recent step 18") || strings.Contains(view, "early step 0") {
		t.Fatalf("captain hold text or recent status missing from the Lane view:\n%s", view)
	}
}

func TestUndatedCaptainHoldKeepsDatedDecisionWait(t *testing.T) {
	home := t.TempDir()
	for _, dir := range []string{"state", "data"} {
		if err := os.MkdirAll(filepath.Join(home, dir), 0700); err != nil {
			t.Fatal(err)
		}
	}
	decidedAt := time.Date(2026, 1, 4, 12, 0, 0, 0, time.UTC)
	files := map[string]string{
		filepath.Join(home, "data", "backlog.md"):     "## In flight\n- [ ] legacy - Legacy lane (kind: ship) (hold: Owner picks the route) (hold-kind: captain)\n",
		filepath.Join(home, "state", "legacy.status"): fmt.Sprintf("needs-decision [key=route] [at=%d]: Pick north or south?\n", decidedAt.Unix()),
	}
	for path, content := range files {
		if err := os.WriteFile(path, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	lanes, err := NewReader().Load(home)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	var legacy Lane
	for _, lane := range lanes {
		if lane.ID == "legacy" {
			legacy = lane
		}
	}
	row, _ := stationLane(legacy, now)
	if row.ReturnedSince == nil || !row.ReturnedSince.Equal(decidedAt) {
		t.Fatalf("returned since %v, want the dated decision %v", row.ReturnedSince, decidedAt)
	}
}

func TestReturnedAsksWaitFromTheirOwnDecision(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	oldAt := now.Add(-72 * time.Hour)
	events := ParseLog(fmt.Sprintf("needs-decision [key=route] [at=%d]: Pick north or south?\nworking [key=other] [at=%d]: Unrelated note", oldAt.Unix(), now.Add(-time.Minute).Unix()))
	old := Lane{ID: "old", OwnerDir: "/home", State: "needs-decision", UpdatedAt: now.Add(-time.Minute), Events: events, Decisions: OpenDecisions(events, "ship")}
	newer := Lane{ID: "newer", OwnerDir: "/home", State: "needs-decision", UpdatedAt: now.Add(-2 * time.Hour), Decisions: []Decision{{Key: "fresh", Verb: "needs-decision", At: now.Add(-time.Hour)}}}
	rows, _, _ := stationFleet([]Lane{newer, old}, now)
	got := make([]string, len(rows))
	for i, row := range rows {
		got[i] = row.ID
	}
	if !slices.Equal(got, []string{"old", "newer"}) {
		t.Fatalf("returned asks must order by their own decision time, got %v", got)
	}
	row := rows[0]
	if row.ReturnedSince == nil || !row.ReturnedSince.Equal(oldAt) {
		t.Fatalf("returned since %v, want the decision time %v", row.ReturnedSince, oldAt)
	}
	if row.State != "needs you" || len(row.Asks) != 0 || row.InvalidAsks != 1 {
		t.Fatalf("returned-only lane state=%q asks=%d count=%d; want needs you, no cards, one returned", row.State, len(row.Asks), row.InvalidAsks)
	}
	if !slices.ContainsFunc(row.History, func(h StationChange) bool { return h.Text == "Pick north or south?" }) {
		t.Fatalf("returned text not kept in the log: %+v", row.History)
	}
}
func TestExpiredAsksRemainVisibleOnlyForCurrentCaptainHolds(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	asked := now.Add(-8 * 24 * time.Hour)
	activeHold := "## In flight\n- [ ] route - Choose route (kind: ship) (hold: Choose route) (hold-kind: captain)\n"
	plainTask := "## In flight\n- [ ] route - Choose route (kind: ship)\n"
	status := fmt.Sprintf("needs-decision [key=route] [at=%d]: Choose route\n", asked.Unix())
	cases := []struct {
		name, backlog, status string
		asked                 time.Time
		accepted              bool
		wantVisible           bool
		wantHidden            int
	}{
		{"old active hold", activeHold, "", asked, false, true, 0},
		{"fresh active hold", activeHold, "", now, false, true, 0},
		{"old open but unheld", plainTask, status, asked, false, false, 1},
		{"old answered ask", plainTask, status + fmt.Sprintf("resolved [key=route] [at=%d]: Route chosen\n", now.Unix()), asked, true, false, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			home, err := filepath.EvalSymlinks(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			for _, dir := range []string{"state", "data"} {
				if err := os.Mkdir(filepath.Join(home, dir), 0700); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.WriteFile(filepath.Join(home, "data", "backlog.md"), []byte(tc.backlog), 0600); err != nil {
				t.Fatal(err)
			}
			record := fmt.Sprintf(`{"name":"Route","state":"waiting","now":"Awaiting route","start":"2026-01-01T00:00:00Z","asks":[{"form":"choice","key":"route","question":"Choose route?","reason":"A route is required","choices":[{"label":"North","effect":"Use the north route"},{"label":"South","effect":"Use the south route"}],"effort":"quick","asked":%q}]}`, tc.asked.Format(time.RFC3339))
			if err := os.WriteFile(filepath.Join(home, "state", "route.lane.json"), []byte(record), 0600); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(home, "state", "route.status"), []byte(tc.status), 0600); err != nil {
				t.Fatal(err)
			}
			reader := NewReader()
			if tc.accepted {
				reader.receiptPath = filepath.Join(home, "accepted.json")
				if err := reader.acknowledge(home, "route", "route", tc.asked); err != nil {
					t.Fatal(err)
				}
			}
			lanes, err := reader.LoadFleet(home)
			if err != nil {
				t.Fatal(err)
			}
			fleet := BuildFleet(lanes, now)
			row := fleet.Stations[0]
			if visible := len(row.Asks) == 1; visible != tc.wantVisible || fleet.HiddenAsks != tc.wantHidden {
				t.Fatalf("visible=%t, state=%q, hidden=%d; want visible=%t hidden=%d", visible, row.State, fleet.HiddenAsks, tc.wantVisible, tc.wantHidden)
			}
		})
	}
}

// A pending-reply delivery marker is bookkeeping: alone it neither needs you nor counts as a
// decision, and it does not hide a real decision or a real block on the same lane.
func TestDeliveryMarkerIsNotADecision(t *testing.T) {
	now := time.Now()
	cases := []struct {
		name, source, state string
		lines               []string
		count               int
	}{
		{"marker only", "working", "working", []string{statusLine(now, "working", "Ship cargo", 3*time.Minute), pendingMarker(now, time.Minute)}, 0},
		{"marker and decision", "needs-decision", "needs you", []string{pendingMarker(now, 2*time.Minute), fmt.Sprintf("needs-decision [key=route] [at=%d]: north or south?\n", now.Add(-time.Minute).Unix())}, 1},
		{"real block", "blocked", "needs you", []string{statusLine(now, "working", "Ship cargo", 3*time.Minute), fmt.Sprintf("blocked [key=host] [at=%d]: no free host\n", now.Add(-time.Minute).Unix())}, 1},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			row, _ := stationLane(ledgerEventLane("cargo", "ship", "", c.lines...), now)
			if row.SourceState != c.source || row.State != c.state || row.InvalidAsks != c.count {
				t.Fatalf("source=%q state=%q count=%d; want %q %q %d", row.SourceState, row.State, row.InvalidAsks, c.source, c.state, c.count)
			}
		})
	}
}

func TestBacklogHoldIsHeldWithItsSinceDateAndNote(t *testing.T) {
	now := time.Date(2026, 1, 20, 12, 0, 0, 0, time.UTC)
	dir := t.TempDir()
	must := func(err error) {
		if err != nil {
			t.Fatal(err)
		}
	}
	must(os.MkdirAll(filepath.Join(dir, "state"), 0o755))
	must(os.MkdirAll(filepath.Join(dir, "data"), 0o755))
	backlog := "## In flight\n" +
		"- [ ] dated - Example one (kind: ship) (since 2026-01-10) (hold: Pick the route) (hold-kind: captain)\n" +
		"- [ ] undated - Example two (kind: ship) (hold: Wait for the owner) (hold-kind: captain)\n" +
		"- [ ] both - Example three (kind: ship) (since 2026-01-18) (hold: Pick the bump) (hold-kind: captain)\n"
	must(os.WriteFile(filepath.Join(dir, "data", "backlog.md"), []byte(backlog), 0o644))
	must(os.WriteFile(filepath.Join(dir, "state", "both.status"), []byte("needs-decision [at=1768780800]: Which port?\n"), 0o644))
	lanes, err := NewReader().Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]StationLane{}
	for _, l := range lanes {
		s, _ := stationLane(l, now)
		got[l.ID] = s
	}
	day := func(p *time.Time) string {
		switch {
		case p == nil:
			return "none"
		case p.IsZero():
			return "unknown"
		}
		return p.UTC().Format("2006-01-02")
	}
	view := func(d StationLane) string {
		return fmt.Sprintf("held=%d asks=%d note=%q heldSince=%s returnedSince=%s wait=%s", d.Held, d.InvalidAsks, d.HoldNote, day(d.HeldSince), day(d.ReturnedSince), day(&[]time.Time{d.waitSince()}[0]))
	}
	for id, want := range map[string]string{
		"dated":   `held=1 asks=1 note="Pick the route" heldSince=2026-01-10 returnedSince=none wait=2026-01-10`,
		"undated": `held=1 asks=1 note="Wait for the owner" heldSince=unknown returnedSince=none wait=unknown`,
		"both":    `held=1 asks=2 note="Pick the bump" heldSince=2026-01-18 returnedSince=2026-01-19 wait=2026-01-19`,
	} {
		if got := view(got[id]); got != want {
			t.Errorf("%s: %s, want %s", id, got, want)
		}
	}
}

func TestReturnedWordsNameHoldsApart(t *testing.T) {
	for _, c := range []struct {
		n, held int
		want    string
	}{
		{1, 0, "1 open status-line decision held by the crew."},
		{2, 0, "2 open status-line decisions held by the crew."},
		{1, 1, "1 open hold waits on you."},
		{2, 2, "2 open holds wait on you."},
		{2, 1, "1 open status-line decision held by the crew and 1 open hold waits on you."},
	} {
		if w := returnedWords(c.n, c.held); w != c.want {
			t.Errorf("returnedWords(%d, %d) = %q, want %q", c.n, c.held, w, c.want)
		}
	}
}

func TestHiddenWordsSplitAsksFromDecisions(t *testing.T) {
	for _, c := range []struct {
		asks, decisions int
		want            string
	}{
		{3, 0, "3 asks older than 7 days hidden"},
		{0, 114, "114 status-line decisions older than 7 days hidden"},
		{1, 1, "1 ask and 1 status-line decision older than 7 days hidden"},
		{3, 114, "3 asks and 114 status-line decisions older than 7 days hidden"},
		{0, 0, ""},
	} {
		if got := hiddenWords(c.asks, c.decisions); got != c.want {
			t.Errorf("hiddenWords(%d, %d) = %q; want %q", c.asks, c.decisions, got, c.want)
		}
	}
}

func TestStationLaneListsOpenDecisionsWithTheirText(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	lane := Lane{ID: "example", State: "needs-decision", Decisions: []Decision{
		{Key: "route", Verb: "needs-decision", At: now.Add(-time.Hour), Text: "Pick north or south?"},
		{Key: "pending-reply-x", Verb: "needs-decision", At: now, Text: "delivery marker"},
		{Key: "stale", Verb: "needs-decision", At: now.Add(-8 * 24 * time.Hour), Text: "too old"},
	}}
	row, hidden := stationLane(lane, now)
	want := []StationDecision{{Key: "route", At: now.Add(-time.Hour), Text: "Pick north or south?"}}
	if !slices.Equal(row.Decisions, want) || row.InvalidAsks != 1 || hidden.Decisions != 1 || row.State != "needs you" {
		t.Fatalf("decisions=%+v count=%d hidden=%d state=%q", row.Decisions, row.InvalidAsks, hidden.Decisions, row.State)
	}
	encoded, err := json.Marshal(row)
	if err != nil || !strings.Contains(string(encoded), `"decisions":[{"key":"route"`) {
		t.Fatalf("decisions missing from the lane JSON: %s %v", encoded, err)
	}
	quiet, _ := stationLane(Lane{ID: "quiet", State: "done"}, now)
	if encoded, _ := json.Marshal(quiet); strings.Contains(string(encoded), `"decisions"`) {
		t.Fatalf("a lane with no decision carries the field: %s", encoded)
	}
	held, _ := stationLane(Lane{ID: "example", State: "holding", Decisions: []Decision{{Key: "bump", Verb: "captain-hold", At: now, Text: "Pick the bump"}}}, now)
	if len(held.Decisions) != 1 || !held.Decisions[0].Hold || row.Decisions[0].Hold {
		t.Fatalf("hold flag wrong: held=%+v needs=%+v", held.Decisions, row.Decisions)
	}
}
