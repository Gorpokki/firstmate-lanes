package main

import (
	"strings"
	"testing"
	"time"
)

func terminalFixture() []StationLane {
	asked := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	return []StationLane{
		{ID: "mate-a", Name: "Mate A", SecondMate: "mate", State: "needs you", Asks: []StationAsk{{Form: "choice", Key: "quick-a", Question: "Choose A?", Effort: "quick", Asked: asked, Answerable: true, Choices: []LaneRecordChoice{{Label: "Yes", Effect: "ship"}, {Label: "No", Effect: "wait"}}}}},
		{ID: "lane-b", Name: "Lane B", State: "working", Asks: []StationAsk{{Form: "discussion", Key: "read-b", Topic: "Discuss B?", MustDecide: []string{"Plan"}, Effort: "read", Asked: asked.Add(time.Minute), Answerable: true}}},
	}
}

func TestTerminalStationsAndSelectedAskSitting(t *testing.T) {
	m := model{fleet: BuildFleet(nil, time.Time{}), view: 1, w: 80, h: 24, selected: map[string]bool{}}
	m.fleet.Stations = terminalFixture()
	m, _ = m.key("a")
	if len(m.sitting.items) != 2 || m.sitting.items[0].ask.Key != "quick-a" {
		t.Fatalf("quick ask not first: %+v", m.sitting.items)
	}
	m.sitting.key(&m, "1", m.askLanes())
	if len(m.sitting.answers) != 1 || m.sitting.answers[0].Kind != "choice" || m.sitting.answers[0].Choice != 0 {
		t.Fatalf("choice answer: %+v", m.sitting.answers)
	}
	m, _ = m.key("o")
	for _, r := range "Use the default" {
		m, _ = m.key(string(r))
	}
	m, _ = m.key("enter")
	if len(m.sitting.answers) != 2 || m.sitting.answers[1].Kind != "own" || m.sitting.answers[1].Text != "Use the default" {
		t.Fatalf("own answer: %+v", m.sitting.answers)
	}
	m.sitting.key(&m, "r", m.askLanes())
	m.sitting.key(&m, "n", m.askLanes())
	if m.pendingSend {
		t.Fatal("review cancellation initiated a send")
	}
	m.sitting.key(&m, "r", m.askLanes())
	m.sitting.key(&m, "y", m.askLanes())
	if !m.pendingSend || len(m.answers) != 2 {
		t.Fatalf("confirmed send not exposed to CLI: pending=%t answers=%+v", m.pendingSend, m.answers)
	}
}

func TestTerminalSittingUndoDeferAndSearch(t *testing.T) {
	m := model{fleet: Fleet{Stations: terminalFixture()}, view: 0, w: 80, h: 24}
	m.openSitting()
	m.sitting.key(&m, "d", m.askLanes())
	if len(m.sitting.deferred) != 1 || m.sitting.items[m.sitting.index].ask.Key != "read-b" {
		t.Fatalf("defer did not move to next ask: %+v", m.sitting)
	}
	m.sitting.key(&m, "/", m.askLanes())
	for _, r := range "Lane B" {
		m.sitting.key(&m, string(r), m.askLanes())
	}
	m.sitting.key(&m, "enter", m.askLanes())
	if m.sitting.items[m.sitting.index].ask.Key != "read-b" {
		t.Fatalf("search did not select matching lane: %s", m.sitting.items[m.sitting.index].lane.Name)
	}
	m.sitting.key(&m, "s", m.askLanes())
	m.sitting.key(&m, "u", m.askLanes())
	if len(m.sitting.answers) != 0 || m.sitting.items[m.sitting.index].ask.Key != "read-b" {
		t.Fatalf("undo did not restore ask: %+v", m.sitting)
	}
}

func TestTerminalSittingSearchFindsFallbackSentence(t *testing.T) {
	stations := terminalFixture()
	stations[1].Name = "lane-b"
	stations[1].Title = "Compare three cache layers in the report"
	m := model{fleet: Fleet{Stations: stations}, view: 0, w: 80, h: 24}
	m.openSitting()
	m.sitting.key(&m, "/", m.askLanes())
	for _, r := range "cache layers" {
		m.sitting.key(&m, string(r), m.askLanes())
	}
	m.sitting.key(&m, "enter", m.askLanes())
	if m.sitting.items[m.sitting.index].ask.Key != "read-b" {
		t.Fatalf("search did not find the lane by its sentence: %s", m.sitting.items[m.sitting.index].ask.Key)
	}
}

func TestTerminalMultipleSelectionKeepsUncheckedLanesVisible(t *testing.T) {
	m := model{fleet: Fleet{Stations: terminalFixture()}, view: 1, w: 100, h: 30}
	m, _ = m.key("space")
	m, _ = m.key("down")
	m, _ = m.key("space")
	if len(m.selected) != 2 || len(m.listLanes()) != 2 {
		t.Fatalf("selection hid sibling lanes: selected=%v lanes=%v", m.selected, m.listLanes())
	}
	m, _ = m.key("a")
	if len(m.sitting.items) != 2 {
		t.Fatalf("selected sitting has %d asks", len(m.sitting.items))
	}
	m, _ = m.key("1")
	m, _ = m.key("g")
	for _, needle := range []string{"Mate A", "Choose A?", "Lane B", "Discuss B?"} {
		if !strings.Contains(m.View(), needle) {
			t.Fatalf("review omitted %q", needle)
		}
	}
	m, _ = m.key("o")
	m, _ = m.key("esc")
	if m.pendingSend {
		t.Fatal("editing review sent answers")
	}
}

func TestTerminalMateFilterScopesListOnlyNotSitting(t *testing.T) {
	asked := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	ask := func(key string) []StationAsk {
		return []StationAsk{{Form: "discussion", Key: key, Topic: key, MustDecide: []string{"Plan"}, Effort: "read", Asked: asked, Answerable: true}}
	}
	lanes := []StationLane{
		{ID: "design-lane", Name: "Design Lane", SecondMate: "design", State: "needs you", Asks: ask("design")},
		{ID: "build-lane", Name: "Build Lane", SecondMate: "build", State: "needs you", Asks: ask("build")},
	}
	m := model{fleet: Fleet{Stations: lanes}, view: 1, w: 120, h: 40, selected: map[string]bool{}, mateFilter: "design"}
	m.openSitting()
	if len(m.sitting.items) != 2 {
		t.Fatalf("unticked sitting under mate filter has %d asks, want both mates", len(m.sitting.items))
	}
	m.selected["build-lane"] = true
	m.openSitting()
	if len(m.sitting.items) != 1 || m.sitting.items[0].lane.ID != "build-lane" {
		t.Fatalf("ticked lane hidden by filter dropped from sitting: %+v", m.sitting.items)
	}
	m.view = 0
	if !strings.Contains(m.View(), "1 ticked lane(s) hidden by the mate filter are included") {
		t.Fatal("Ask did not count the hidden ticked lane")
	}
}

func TestTerminalListSelectionStartsUntouchedSittingOnEveryAskEntry(t *testing.T) {
	for _, entry := range []string{"a", "shift+tab"} {
		m := model{fleet: Fleet{Stations: terminalFixture()}, view: 1, w: 100, h: 30}
		m, _ = m.key("a")
		m, _ = m.key("l")
		m, _ = m.key("space")
		m, _ = m.key(entry)
		if m.view != 0 || len(m.sitting.items) != 1 || len(m.selected) != 1 {
			t.Fatalf("%s: view=%d items=%d selected=%v, want Ask with only the selected lane's ask", entry, m.view, len(m.sitting.items), m.selected)
		}
		if !m.selected[m.sitting.items[0].lane.ID] {
			t.Fatalf("%s: sitting holds lane %q, not the selected lane", entry, m.sitting.items[0].lane.ID)
		}
	}
}

func TestTerminalBoardSuggestionIsAttributedAndKeylessAskIsReadOnly(t *testing.T) {
	asked := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	choices := []LaneRecordChoice{{Label: "North", Effect: "go"}, {Label: "South", Effect: "wait"}}
	m := model{fleet: Fleet{Stations: []StationLane{
		{ID: "north-lane", Name: "North Lane", State: "needs you", Asks: []StationAsk{{Form: "choice", Key: "route", Question: "Route?", Reason: "Pick", Effort: "quick", Asked: asked, Answerable: true, NoPickReason: "both carry equal risk", Choices: choices}}},
		{ID: "keyless-lane", Name: "Keyless Lane", State: "needs you", Asks: []StationAsk{{Form: "choice", Key: "default", Question: "Keyless?", Reason: "Pick", Effort: "read", Asked: asked, Choices: choices}}},
	}}, view: 0, w: 120, h: 40, selected: map[string]bool{}}
	m.openSitting()
	lineWith := func(view, needle string) string {
		for _, line := range strings.Split(view, "\n") {
			if strings.Contains(line, needle) {
				return line
			}
		}
		return ""
	}
	view := m.View()
	if !strings.Contains(lineWith(view, "North — go"), "board suggestion") || strings.Contains(lineWith(view, "South — wait"), "board suggestion") {
		t.Fatalf("board suggestion not attributed to the first listed choice only:\n%s", view)
	}
	if !strings.Contains(view, "Crew gave no pick: both carry equal risk") || strings.Contains(lineWith(view, "North — go"), "both carry equal risk") {
		t.Fatalf("crew's no-pick reason not shown separately:\n%s", view)
	}
	if len(m.sitting.items) != 1 || m.sitting.items[0].lane.ID != "north-lane" {
		t.Fatalf("read-only keyless ask took a sitting slot: %+v", m.sitting.items)
	}
}

func TestTerminalReadOnlyAsksDoNotTakeSittingSlots(t *testing.T) {
	asked := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	var asks []StationAsk
	for i, key := range []string{"read-1", "read-2", "read-3", "read-4"} {
		asks = append(asks, StationAsk{Form: "discussion", Key: key, Topic: "Read only?", MustDecide: []string{"Plan"}, Effort: "quick", Asked: asked.Add(time.Duration(i) * time.Minute)})
	}
	asks = append(asks, StationAsk{Form: "discussion", Key: "answerable", Topic: "Answer me?", MustDecide: []string{"Plan"}, Effort: "read", Asked: asked.Add(time.Hour), Answerable: true})
	m := model{fleet: Fleet{Stations: []StationLane{{ID: "lane-c", Name: "Lane C", State: "needs you", Asks: asks}}}, view: 0, w: 120, h: 40, selected: map[string]bool{}}
	m.openSitting()
	if len(m.sitting.items) != 1 || m.sitting.items[0].ask.Key != "answerable" {
		t.Fatalf("read-only asks took sitting slots: %+v", m.sitting.items)
	}
}

func TestTerminalAllReadOnlySittingHasNoAsks(t *testing.T) {
	asked := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	lanes := []StationLane{{ID: "lane-d", Name: "Lane D", State: "needs you", Asks: []StationAsk{{Form: "discussion", Key: "default", Topic: "Keyless?", MustDecide: []string{"Plan"}, Effort: "quick", Asked: asked}}}}
	m := model{fleet: Fleet{Stations: lanes}, view: 0, w: 120, h: 40, selected: map[string]bool{}}
	m.openSitting()
	if len(m.sitting.items) != 0 || m.sitting.readOnly != 1 {
		t.Fatalf("read-only ask entered the sitting: items=%d readOnly=%d", len(m.sitting.items), m.sitting.readOnly)
	}
	if !strings.Contains(m.View(), "read-only") {
		t.Fatalf("empty read-only sitting not explained:\n%s", m.View())
	}
}

func TestTerminalStepAskHintHasNoChoiceKeys(t *testing.T) {
	asked := time.Date(2026, 11, 12, 9, 0, 0, 0, time.UTC)
	stations := []StationLane{{ID: "step-lane", Name: "Step Lane", State: "needs you", Asks: []StationAsk{{Form: "step", Key: "step-1", Step: "Sign in to the example console", How: "Open the console.", Effort: "quick", Asked: asked, Answerable: true}}}}
	m := model{fleet: Fleet{Stations: stations}, view: 0, w: 100, h: 30}
	m.openSitting()
	view := m.View()
	if !strings.Contains(view, "o own answer · s skip: you will not do this step") || strings.Contains(view, "1–4 choose") || strings.Contains(view, "crew decides") {
		t.Fatalf("step ask hint:\n%s", view)
	}
}

func TestTerminalLongAskCanBeReadBeforeAnswering(t *testing.T) {
	m := model{fleet: Fleet{Stations: terminalFixture()}, view: 0, w: 60, h: 16}
	m.fleet.Stations[0].Asks[0].Detail = strings.Repeat("synthetic context ", 100) + "end-of-detail"
	m.openSitting()
	m.sitting.details = true
	visible := false
	for range 20 {
		if strings.Contains(m.View(), "end-of-detail") {
			visible = true
			break
		}
		m, _ = m.key("pgdown")
	}
	if !visible {
		t.Fatal("long ask detail is unreachable")
	}
	if m.pendingSend || len(m.sitting.answers) != 0 {
		t.Fatal("reading detail answered or sent the ask")
	}
}

func TestFleetSelectionOpensTheLaneHighlighted(t *testing.T) {
	m := model{view: 2, w: 120, h: 34, fleet: Fleet{Stations: []StationLane{
		{ID: "alpha", Name: "Alpha", State: "needs you"},
		{ID: "bravo", Name: "Bravo", State: "working"},
		{ID: "charlie", Name: "Charlie", State: "working"},
	}}}
	m, _ = m.key("3")
	m, _ = m.key("down")
	if l, _ := m.selectedLane(); l.ID != "charlie" {
		t.Fatalf("filtered Fleet highlighted %s, want charlie", l.ID)
	}
	m, _ = m.key("enter")
	if l, _ := m.selectedLane(); l.ID != "charlie" {
		t.Fatalf("Lane opened %s, want the lane highlighted in Fleet", l.ID)
	}
	m, _ = m.key("l")
	if l, _ := m.selectedLane(); l.ID != "charlie" {
		t.Fatalf("List selected %s, want charlie", l.ID)
	}
}

func TestTerminalShippingCarouselRetainsLaneIdentity(t *testing.T) {
	main := StationLane{ID: "cargo", Home: "main", Name: "Main cargo", State: "working", Shipping: true, ShipState: "working", Bead: "sample-1"}
	wing := StationLane{ID: "wing/cargo", Home: "wing", SecondMate: "wing", Name: "Wing cargo", State: "done", Shipping: true, ShipState: "pr ready", Bead: "sample-2"}
	scout := StationLane{ID: "scout", Home: "main", Name: "Scout notes", State: "working"}
	m := model{view: 2, w: 100, h: 26, mateFilter: "wing"}
	load := func(lanes ...StationLane) {
		next, _ := m.Update(fleetMsg{f: Fleet{Stations: lanes}})
		m = next.(model)
	}
	press := func(key string) { m, _ = m.key(key) }
	showing := func(name, count string) {
		t.Helper()
		frame := m.View()
		if !strings.Contains(frame, "SHIPPING NOW") || !strings.Contains(frame, name) || !strings.Contains(frame, count) || strings.Contains(frame, scout.Name) {
			t.Fatalf("want %q, %q and no scout in the carousel:\n%s", name, count, frame)
		}
	}

	load(main, scout, wing)
	press("r")
	showing(main.Name, "1 OF 2")
	showing(" WORKING  sample-1", "1 OF 2")
	press("left")
	showing(wing.Name, "2 OF 2")
	showing(" PR READY  sample-2", "2 OF 2")
	press("right")
	showing(main.Name, "1 OF 2")
	load(wing, main, scout)
	showing(main.Name, "2 OF 2")
	press("enter")
	if lane, ok := m.selectedLane(); !ok || lane.ID != main.ID || !strings.Contains(m.View(), main.Name) {
		t.Fatal("the Lane station must open the selected ship even when the mate filter hides it in List")
	}
	press("f")
	load(wing, scout)
	showing(wing.Name, "1 OF 1")
	press("right")
	showing(wing.Name, "1 OF 1")
	load(scout)
	press("left")
	press("enter")
	showing("No lanes are shipping now.", "SHIPPING NOW")
	load(main, wing, scout)
	showing(main.Name, "1 OF 2")
	press("s")
	if frame := m.View(); !strings.Contains(frame, "1 needs you") || !strings.Contains(frame, wing.Name) {
		t.Fatalf("the heat grid must still show the filtered lanes:\n%s", frame)
	}
}

func TestTerminalSittingSendsOnlyACompleteBatch(t *testing.T) {
	m := model{fleet: Fleet{Stations: terminalFixture()}, view: 0, w: 100, h: 30}
	m.openSitting()
	send := func() bool {
		m.pendingSend, m.answers = false, nil
		m.sitting.review = true
		m.sitting.key(&m, "y", m.askLanes())
		m.sitting.review = false
		return m.pendingSend
	}
	m.sitting.key(&m, "1", m.askLanes())
	if send() {
		t.Fatal("sent with one of two asks answered")
	}
	m.sitting.index = 1
	m.sitting.key(&m, "s", m.askLanes())
	if !send() || len(m.answers) != 2 {
		t.Fatalf("complete batch not sent: %+v", m.answers)
	}
	m.sitting.key(&m, "u", m.askLanes())
	if send() {
		t.Fatal("sent after undo reopened an ask")
	}
	m.sitting.index = 1
	m.sitting.key(&m, "d", m.askLanes())
	if !send() || len(m.answers) != 1 || m.answers[0].Key != "quick-a" {
		t.Fatalf("deferred ask did not leave the batch: %+v", m.answers)
	}
	m.sitting.index = 0
	m.sitting.key(&m, "d", m.askLanes())
	if len(m.sitting.answers) != 0 || send() {
		t.Fatalf("deferring an answered ask kept its answer: %+v", m.sitting.answers)
	}
}

func TestTerminalDeliveryReportSurvivesRefreshAndRefusedAnswersCanBeResent(t *testing.T) {
	result := func(acceptedKeys ...string) answerResultMsg {
		var msg answerResultMsg
		for _, key := range []string{"quick-a", "read-b"} {
			ok := false
			for _, a := range acceptedKeys {
				ok = ok || a == key
			}
			lane := map[string]string{"quick-a": "mate-a", "read-b": "lane-b"}[key]
			msg.results = append(msg.results, DeliveryResult{Lane: lane, Key: key, Accepted: ok, Reason: "synthetic"})
		}
		return msg
	}
	answerBoth := func() model {
		m := model{fleet: Fleet{Stations: terminalFixture()}, view: 0, w: 100, h: 30}
		m.openSitting()
		m.sitting.key(&m, "1", m.askLanes())
		m.sitting.key(&m, "g", m.askLanes())
		m.sitting.key(&m, "y", m.askLanes())
		if !m.pendingSend {
			t.Fatal("complete batch not sent")
		}
		return m
	}
	m := answerBoth()
	m.applyAnswerResult(result("quick-a", "read-b"))
	m.cliApplyFleet(fleetMsg{f: Fleet{Stations: terminalFixture()}})
	if !m.sitting.finished || !strings.Contains(m.View(), "ACCEPTED") {
		t.Fatalf("fleet refresh replaced the delivery report:\n%s", m.View())
	}
	m = answerBoth()
	m.applyAnswerResult(result("quick-a"))
	m.pendingSend = false
	m.cliApplyFleet(fleetMsg{f: Fleet{Stations: terminalFixture()}})
	m.sitting.key(&m, "y", m.askLanes())
	if !m.pendingSend || len(m.answers) != 1 || m.answers[0].Key != "read-b" {
		t.Fatalf("refused answer could not be resent alone: pending=%t answers=%+v", m.pendingSend, m.answers)
	}
}

func TestReturnedAsksShowTheirCountInTheTerminalWithoutCards(t *testing.T) {
	now := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)
	row, _ := stationLane(Lane{ID: "example", Title: "Example", OwnerDir: "/home", State: "needs-decision", Decisions: []Decision{{Key: "route", Verb: "needs-decision", At: now.Add(-time.Hour), Text: "Pick north or south?"}}}, now)
	const count = "1 open status-line decision held by the crew."
	m := model{fleet: Fleet{Stations: []StationLane{row}}, view: 1, w: 120, h: 30, selected: map[string]bool{}}
	list := m.View()
	m.view = 3
	lane := m.View()
	for name, view := range map[string]string{"list": list, "lane": lane} {
		if !strings.Contains(view, count) {
			t.Fatalf("%s view does not show the returned count:\n%s", name, view)
		}
	}
	if !strings.Contains(list, "1 not in form") {
		t.Fatalf("board header does not show the returned count:\n%s", list)
	}
	m.openSitting()
	if len(m.sitting.items) != 0 {
		t.Fatalf("returned ask took a sitting place: %+v", m.sitting.items)
	}
}

func TestTerminalShippingShowsMateShipsAndBeadsSourceErrors(t *testing.T) {
	mate := StationLane{ID: "wing", Home: "main", Name: "wing", State: "waiting", Shipping: true, ShipState: "blocked"}
	m := model{view: 2, w: 100, h: 26}
	next, _ := m.Update(fleetMsg{f: Fleet{Stations: []StationLane{mate}, BeadsError: "Beads list failed: sample error"}})
	m = next.(model)
	m, _ = m.key("r")
	frame := m.View()
	if !strings.Contains(frame, " BLOCKED  main · ") || !strings.Contains(frame, "Beads list failed: sample error") || !strings.Contains(frame, "1 OF 1") {
		t.Fatalf("want the mate's blocked ship and the ledger error:\n%s", frame)
	}
}

func TestTerminalSittingGroupsByMateWithNoMateLast(t *testing.T) {
	at := func(d int) time.Time { return time.Date(2026, 1, d, 0, 0, 0, 0, time.UTC) }
	ask := func(key, effort string, d int) []StationAsk {
		return []StationAsk{{Form: "discussion", Key: key, Topic: key, MustDecide: []string{"Plan"}, Effort: effort, Asked: at(d), Answerable: true}}
	}
	lanes := []StationLane{
		{ID: "n", Name: "N", State: "needs you", Asks: ask("n", "quick", 1)},
		{ID: "b", Name: "B", SecondMate: "B", State: "needs you", Asks: ask("b", "quick", 2)},
		{ID: "a2", Name: "A2", SecondMate: "A", State: "needs you", Asks: ask("a2", "quick", 3)},
		{ID: "a1", Name: "A1", SecondMate: "A", State: "needs you", Asks: ask("a1", "read", 1)},
	}
	m := model{fleet: Fleet{Stations: lanes}, view: 1, w: 120, h: 40, selected: map[string]bool{}}
	m.openSitting()
	var got []string
	for _, it := range m.sitting.items {
		got = append(got, it.ask.Key)
	}
	if strings.Join(got, ",") != "a2,b,n,a1" {
		t.Fatalf("sitting order %v", got)
	}
}

func TestTerminalSittingGivesEachLaneNextAskBeforeItsSecond(t *testing.T) {
	at := func(d int) time.Time { return time.Date(2026, 1, d, 0, 0, 0, 0, time.UTC) }
	read := func(key string, d int) StationAsk {
		return StationAsk{Form: "discussion", Key: key, Topic: key, MustDecide: []string{"Plan"}, Effort: "read", Asked: at(d), Answerable: true}
	}
	lanes := []StationLane{
		{ID: "x", Name: "X", SecondMate: "M", State: "needs you", Asks: []StationAsk{read("x1", 1), read("x2", 2), read("x3", 3), read("x4", 4)}},
		{ID: "y", Name: "Y", SecondMate: "M", State: "needs you", Asks: []StationAsk{read("y1", 5)}},
	}
	m := model{fleet: Fleet{Stations: lanes}, view: 1, w: 120, h: 40, selected: map[string]bool{}}
	m.openSitting()
	var got []string
	for _, it := range m.sitting.items {
		got = append(got, it.ask.Key)
	}
	if strings.Join(got, ",") != "x1,y1,x2,x3" {
		t.Fatalf("sitting order %v", got)
	}
}

func TestMateSuffixDropsSeparatorWithoutMate(t *testing.T) {
	if mateSuffix("") != "" || mateSuffix("build") != " · build" {
		t.Fatal("mateSuffix wrong")
	}
}
