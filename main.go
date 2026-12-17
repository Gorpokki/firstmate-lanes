package main

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/charmbracelet/lipgloss"
	"github.com/charmbracelet/x/ansi"
)

const (
	cOrange, cPeach, cLav, cBlue, cSky = "#FF9900", "#FFCC99", "#CC99CC", "#9999FF", "#99CCFF"
	cGold, cTan, cRed, cGray, cText    = "#FFCC66", "#DDAA77", "#FF5555", "#777799", "#FFE6CC"
	cDim, cInk                         = "#B8A898", "#000000"
)

func fg(c string) lipgloss.Style { return lipgloss.NewStyle().Foreground(lipgloss.Color(c)) }
func pill(label, c string) string {
	return lipgloss.NewStyle().Background(lipgloss.Color(c)).Foreground(lipgloss.Color(cInk)).Bold(true).Render(" " + strings.ToUpper(label) + " ")
}

var (
	text = fg(cText)
	dim  = fg(cDim)
	lab  = func(c string) lipgloss.Style { return fg(c).Bold(true) }
)

type view struct{ key, label, color string }

var views = []view{{"ask", "Ask", cPeach}, {"list", "List", cSky}, {"fleet", "Fleet", cOrange}, {"lane", "Lane", cLav}}

const (
	fleetGrid = iota
	fleetShipyard
	fleetShipping
)

type model struct {
	r             *Reader
	home          string
	fleet         Fleet
	err           error
	view          int
	selID         string
	w, h          int
	every         time.Duration
	tick          int
	selected      map[string]bool
	sitting       sitting
	pendingSend   bool
	answers       []SittingAnswer
	answerService *AnswerService
	look          *lastLook
	spinPaused    bool
	mateFilter    string
	fleetDisplay  int
	fleetFilter   string
	shipping      []int // indices in fleet.Stations, in fleet order
	shipIndex     int
}

func (m model) key(k string) (model, bool) {
	if k == "ctrl+c" {
		return m, true
	}
	if m.pendingSend {
		return m, false
	}
	if m.view == 0 && m.sitting.ownMode {
		m.sitting.key(&m, k, m.askLanes())
		return m, false
	}
	if k == "q" {
		return m, true
	}
	if m.view == 2 && m.keyShipping(k) {
		return m, false
	}
	m.keyApply(k)
	m.clampSelection()
	return m, false
}

// keySitting forwards a key to the sitting when the Ask station is showing.
func (m *model) keySitting(k string) {
	if m.view == 0 {
		m.sitting.key(m, k, m.askLanes())
	}
}

func (m *model) keyApply(k string) {
	switch k {
	case "a":
		m.enterView(0)
	case "l":
		m.view = 1
	case "f":
		m.view = 2
	case "enter":
		m.view = 3
	case "tab", "right":
		m.enterView((m.view + 1) % len(views))
	case "shift+tab", "left":
		m.enterView((m.view + len(views) - 1) % len(views))
	case "o":
		m.keyOpenAnswer()
	case " ", "space":
		m.keySpace()
	case "m":
		m.cycleMate()
	case "s":
		m.keyShipyard(k)
	case "1", "2", "3", "4", "5":
		m.keyFleetFilter(k)
	case "b":
		m.keySaveLook()
	case "up", "k":
		m.keyMove(k, -1)
	case "down", "j":
		m.keyMove(k, 1)
	default:
		m.keySitting(k)
	}
}

func (m *model) keyOpenAnswer() {
	if m.view != 0 {
		return
	}
	if len(m.sitting.items) == 0 {
		m.openSitting()
	}
	m.sitting.key(m, "o", m.askLanes())
}

func (m *model) keySpace() {
	if m.view == 1 {
		m.toggleSelected()
	} else if m.view == 0 || m.view == 3 {
		m.spinPaused = !m.spinPaused
	}
}

func (m *model) keyShipyard(k string) {
	switch {
	case m.view != 2:
		m.keySitting(k)
	case m.fleetDisplay == fleetGrid:
		m.fleetDisplay = fleetShipyard
	default:
		m.fleetDisplay = fleetGrid
	}
}

func (m *model) takeFleet(fleet Fleet) {
	var selected string
	if len(m.shipping) > 0 {
		selected = m.fleet.Stations[m.shipping[m.shipIndex]].ID
	}
	m.fleet, m.shipping, m.shipIndex = fleet, nil, 0
	for i := range fleet.Stations {
		lane := &fleet.Stations[i]
		if !lane.Shipping {
			continue
		}
		if lane.ID == selected {
			m.shipIndex = len(m.shipping)
		}
		m.shipping = append(m.shipping, i)
	}
}

func (m *model) keyShipping(k string) bool {
	if k == "r" {
		m.fleetDisplay = fleetShipping
		return true
	}
	if m.fleetDisplay != fleetShipping {
		return false
	}
	n := len(m.shipping)
	switch k {
	case "left":
		if n > 0 {
			m.shipIndex = (m.shipIndex + n - 1) % n
		}
	case "right":
		if n > 0 {
			m.shipIndex = (m.shipIndex + 1) % n
		}
	case "enter":
		if n > 0 {
			m.selID = m.fleet.Stations[m.shipping[m.shipIndex]].ID
			m.view = 3
		}
	case " ", "space":
		m.spinPaused = !m.spinPaused
	case "1", "2", "3", "4", "5", "up", "down", "j", "k", "m":
		// Grid and shipyard controls do not change the carousel.
	default:
		return false
	}
	return true
}

func (m *model) keyFleetFilter(k string) {
	if m.view != 2 {
		m.keySitting(k)
		return
	}
	states := []string{"needs you", "waiting", "working", "holding", "done"}
	state := states[int(k[0]-'1')]
	if m.fleetFilter == state {
		m.fleetFilter = ""
	} else {
		m.fleetFilter = state
	}
	m.setSel(0)
}

func (m *model) keySaveLook() {
	if m.look == nil {
		return
	}
	m.err = m.look.save(m.fleet)
	if m.err == nil {
		m.fleet.ChangedLanes = nil
	}
}

func (m *model) keyMove(k string, delta int) {
	if m.view == 0 {
		m.sitting.key(m, k, m.askLanes())
	} else {
		m.setSel(m.selIndex() + delta)
	}
}
func (m *model) clampSelection() { m.setSel(m.selIndex()) }
func (m model) selIndex() int {
	for i, l := range m.listLanes() {
		if l.ID == m.selID {
			return i
		}
	}
	return 0
}
func (m *model) setSel(i int) {
	lanes := m.listLanes()
	m.selID = ""
	if len(lanes) > 0 {
		m.selID = lanes[min(max(0, i), len(lanes)-1)].ID
	}
}
func (m model) lanes() []StationLane { return m.fleet.Stations }
func (m model) mateHidden(l StationLane) bool {
	return m.mateFilter != "" && l.SecondMate != m.mateFilter
}
func (m model) listLanes() []StationLane {
	var out []StationLane
	for _, l := range m.lanes() {
		if m.mateHidden(l) && !(m.view == 3 && l.ID == m.selID) {
			continue
		}
		if m.view == 2 && m.fleetFilter != "" && l.State != m.fleetFilter {
			continue
		}
		out = append(out, l)
	}
	return out
}
func (m model) selectedLane() (StationLane, bool) {
	lanes := m.listLanes()
	if len(lanes) == 0 {
		return StationLane{}, false
	}
	return lanes[m.selIndex()], true
}
func (m *model) toggleSelected() {
	l, ok := m.selectedLane()
	if !ok {
		return
	}
	if m.selected == nil {
		m.selected = map[string]bool{}
	}
	if m.selected[l.ID] {
		delete(m.selected, l.ID)
	} else {
		m.selected[l.ID] = true
	}
}
func (m *model) openSitting() { m.sitting = sitting{}; m.sitting.load(m.askLanes()) }
func (m *model) enterView(v int) {
	m.view = v
	if v == 0 && (m.sitting.finished || m.sitting.untouched()) {
		m.openSitting()
	}
}
func (m model) askLanes() []StationLane {
	var out []StationLane
	for _, l := range m.lanes() {
		if len(m.selected) == 0 || m.selected[l.ID] {
			out = append(out, l)
		}
	}
	return out
}
func (m model) hiddenSelected() int {
	n := 0
	for _, l := range m.lanes() {
		if m.selected[l.ID] && m.mateHidden(l) {
			n++
		}
	}
	return n
}
func (m *model) cycleMate() {
	mates := []string{""}
	seen := map[string]bool{}
	for _, l := range m.lanes() {
		if l.SecondMate != "" && !seen[l.SecondMate] {
			seen[l.SecondMate] = true
			mates = append(mates, l.SecondMate)
		}
	}
	for i, mate := range mates {
		if mate == m.mateFilter {
			m.mateFilter = mates[(i+1)%len(mates)]
			m.setSel(0)
			return
		}
	}
	m.mateFilter = ""
}

func fit(s string, w int) string {
	if w <= 0 {
		return ""
	}
	s = ansi.Truncate(s, w, "…")
	return s + strings.Repeat(" ", max(0, w-ansi.StringWidth(s)))
}
func wrap(s string, w int) []string {
	return strings.Split(ansi.Wrap(oneLine(s), max(1, w), " "), "\n")
}
func frame(title, color, tag string, body []string, w, h int) []string {
	c := fg(color)
	head := c.Render("▄▄▄▄") + " " + lab(color).Render(strings.ToUpper(title)) + " "
	tagS := ""
	if tag != "" {
		tagS = " " + dim.Render(strings.ToUpper(tag))
	}
	fill := w - ansi.StringWidth(head) - ansi.StringWidth(tagS)
	out := []string{fit(head+c.Render(strings.Repeat("▄", max(0, fill)))+tagS, w)}
	for i := 1; i < h; i++ {
		line := ""
		if i-1 < len(body) {
			line = body[i-1]
		}
		bar := "██"
		if i == h-1 {
			bar = "▀▀"
		}
		out = append(out, c.Render(bar)+"  "+fit(line, w-4))
	}
	return out
}
func (m model) header() []string {
	needs, asks, returned := 0, 0, 0
	for _, lane := range m.fleet.Stations {
		if lane.State == "needs you" {
			needs++
		}
		asks += len(lane.Asks)
		returned += lane.InvalidAsks
	}
	top := fmt.Sprintf("FLEET BOARD · %d needs you · %d asks · %d not in form · %.0f%% autonomy · %d changed", needs, asks, returned, m.fleet.AutonomyShare*100, len(m.fleet.ChangedLanes))
	if m.err != nil {
		top += " · " + clean(m.err.Error())
	}
	keys := []string{"a", "l", "f", "enter"}
	var tabs []string
	for i, v := range views {
		label := keys[i] + " " + v.label
		p := pill(label, v.color)
		if i == m.view {
			p = lipgloss.NewStyle().Reverse(true).Bold(true).Render(" " + label + " ")
		}
		tabs = append(tabs, p)
	}
	reading := "not read"
	if !m.fleet.UpdatedAt.IsZero() {
		reading = m.fleet.UpdatedAt.Local().Format("15:04")
	}
	line := " · read " + reading
	if w := hiddenWords(m.fleet.HiddenAsks, m.fleet.HiddenDecisions); w != "" {
		line += " · " + w
	}
	return []string{fit(top, m.w), fit(strings.Join(tabs, " ")+dim.Render(line), m.w)}
}
func (m model) footer() string {
	return fit(fg(cOrange).Render("▀▀▀▀▀▀")+dim.Render(" a Ask · l List · f Fleet · enter Lane · ↑↓ select · m mate · o answer · space select/spin · q quit "), m.w)
}
func (m model) View() string {
	if m.w < 40 || m.h < 10 {
		return "fmlanes needs at least 40x10. q quits."
	}
	if m.view == 0 {
		return strings.Join(m.askView(m.w, m.h), "\n")
	}
	height := m.h - 3
	var body []string
	switch m.view {
	case 1:
		body = m.listView(m.w, height)
	case 2:
		body = m.fleetView(m.w, height)
	case 3:
		body = m.laneView(m.w, height)
	}
	return strings.Join(append(append(m.header(), body...), m.footer()), "\n")
}
func (m model) listView(w, h int) []string {
	lanes := m.listLanes()
	mate := "all"
	if m.mateFilter != "" {
		mate = m.mateFilter
	}
	rows := []string{dim.Render(fmt.Sprintf("%d lanes · %d selected · %d quick · %d read · mate %s", len(lanes), len(m.selected), askCount(lanes, "quick"), askCount(lanes, "read"), mate)), ""}
	state := ""
	focusRow := 0
	sel := m.selIndex()
	for i, l := range lanes {
		if l.State != state {
			state = l.State
			rows = append(rows, lab(stateColor(state)).Render(strings.ToUpper(state)))
		}
		check, cursor := "□", " "
		if m.selected[l.ID] {
			check = "✓"
		}
		if i == sel {
			cursor = "›"
			focusRow = len(rows)
		}
		rows = append(rows, text.Render(cursor+" "+check+" "+l.Name)+dim.Render(mateSuffix(l.SecondMate)), dim.Render("    "+oneLine(displayText(l.Now))))
		for _, ask := range l.Asks {
			rows = append(rows, "    "+pill(ask.Effort, cGold)+" "+oneLine(askQuestion(ask)))
		}
		if l.InvalidAsks > 0 {
			rows = append(rows, dim.Render("    "+returnedWords(l.InvalidAsks, l.Held)))
		}
	}
	if len(lanes) == 0 {
		rows = append(rows, dim.Render("NO LANES ON RECORD"))
	}
	start := max(0, focusRow-max(1, h-5))
	return frame("List", cSky, "space selects · a starts sitting", rows[start:], w, h)
}
func (m model) fleetView(w, h int) []string {
	if m.fleetDisplay == fleetShipping {
		return m.shippingView(w, h)
	}
	lanes := m.listLanes()
	selected, _ := m.selectedLane()
	sel := m.selIndex()
	labels := laneLabels(m.fleet.Stations)
	rows := []string{dim.Render("1 needs you · 2 waiting · 3 working · 4 holding · 5 done"), dim.Render("r Shipping now · s heat / shipyard · ↑↓ select"), dim.Render("filter " + m.fleetFilter + " · " + labels[selected.ID])}
	if m.fleetDisplay == fleetShipyard {
		cellWidth := min(32, max(24, w/2))
		cols := max(1, w/cellWidth)
		cellHeight := max(5, min(10, h-4))
		start := 0
		if sel >= cols {
			start = (sel / cols) * cols
		}
		for first := start; first < len(lanes) && len(rows) < h-1; first += cols {
			cells := []string{}
			for i := first; i < min(first+cols, len(lanes)); i++ {
				lane := lanes[i]
				title := labels[lane.ID]
				if i == sel {
					title = "› " + title
				}
				body := shipLines(lane, m.tick, cellWidth-4, cellHeight-3)
				body = append(body, dim.Render(shipFor(lane.ID)))
				cells = append(cells, strings.Join(frame(title, stateColor(lane.State), lane.State, body, cellWidth, cellHeight), "\n"))
			}
			rows = append(rows, strings.Split(lipgloss.JoinHorizontal(lipgloss.Top, cells...), "\n")...)
		}
	} else {
		cellWidth := max(20, min(28, w))
		cols := max(1, w/cellWidth)
		start := 0
		if sel >= cols*max(1, (h-5)/2) {
			start = (sel / cols) * cols
		}
		for first := start; first < len(lanes); first += cols {
			names, states := []string{}, []string{}
			for i := first; i < min(first+cols, len(lanes)); i++ {
				lane := lanes[i]
				mark := " "
				if i == sel {
					mark = "›"
				}
				if lane.State == "working" && m.tick%2 == 0 {
					mark = "*"
				}
				names = append(names, fit(fg(stateColor(lane.State)).Render(mark+" "+labels[lane.ID]), cellWidth))
				states = append(states, fit(dim.Render("  "+lane.State), cellWidth))
			}
			rows = append(rows, strings.Join(names, ""), strings.Join(states, ""))
		}
	}
	if len(lanes) == 0 {
		rows = append(rows, dim.Render("NO LANES MATCH"))
	}
	return frame("Fleet", cOrange, labels[selected.ID], rows, w, h)
}

func (m model) shippingView(w, h int) []string {
	const title = "Fleet · Shipping now"
	rows := []string{dim.Render("← → ships · enter Lane · s heat grid")}
	if m.fleet.BeadsError != "" {
		rows = append(rows, fg(cOrange).Render(m.fleet.BeadsError))
	}
	n := len(m.shipping)
	if n == 0 {
		return frame(title, cOrange, "", append(rows, "No lanes are shipping now."), w, h)
	}
	lane := m.fleet.Stations[m.shipping[m.shipIndex]]
	rows = append(rows, fg(stateColor(lane.State)).Render(laneLabels(m.fleet.Stations)[lane.ID]), pill(lane.ShipState, shipStateColor[lane.ShipState])+dim.Render(" "+strings.Join(slices.DeleteFunc([]string{lane.Bead, lane.Home, shipFor(lane.ID)}, func(s string) bool { return s == "" }), " · ")))
	rows = append(rows, shipLines(lane, m.tick, min(w-4, 80), min(h-4, 18))...)
	return frame(title, cOrange, fmt.Sprintf("%d of %d", m.shipIndex+1, n), rows, w, h)
}
func (m model) laneView(w, h int) []string {
	l, ok := m.selectedLane()
	if !ok {
		return frame("Lane", cGray, "", []string{dim.Render("NO LANE SELECTED")}, w, h)
	}
	rows := []string{pill(l.State, stateColor(l.State)) + " " + lab(cPeach).Render(l.Name) + dim.Render(" · "+shipFor(l.ID))}
	if l.Title != "" {
		rows = append(rows, dim.Render(oneLine(l.Title)))
	}
	if l.ShipState == "paused" || l.ShipState == "stale" {
		rows = append(rows, pill(l.ShipState, shipStateColor[l.ShipState])+dim.Render(" not shipping"))
	}
	rows = append(rows, shipLines(l, m.tick, max(1, w-4), max(2, h/3))...)
	rows = append(rows, text.Render("CREW'S LAST WORD  "+oneLine(displayText(l.Now))), lab(cLav).Render("HISTORY"))
	history := make([]StationChange, 0, len(l.History))
	for _, event := range l.History {
		if event.State != "captain-hold" {
			history = append(history, event)
		}
	}
	for _, event := range l.History {
		if event.State == "captain-hold" {
			history = append(history, event)
		}
	}
	for _, event := range tail(history, max(1, (h-len(rows)-4)/2)) {
		when := "time unknown"
		if !event.At.IsZero() {
			when = event.At.Format("Jan 2 15:04")
		}
		rows = append(rows, dim.Render(when)+" "+pill(event.State, stateColor(event.State))+" "+oneLine(event.Text))
	}
	rows = append(rows, lab(cPeach).Render(fmt.Sprintf("ASKS %d · a starts sitting", len(l.Asks))))
	for _, ask := range l.Asks {
		line := pill(ask.Effort, cGold) + " " + oneLine(askQuestion(ask))
		if !ask.Answerable {
			line += dim.Render(" · " + readOnlyReason(l))
		}
		rows = append(rows, line)
	}
	if l.InvalidAsks > 0 {
		rows = append(rows, dim.Render(returnedWords(l.InvalidAsks, l.Held)))
	}
	return frame("Lane", stateColor(l.State), "space spins / pauses", rows, w, h)
}

// returnedWords counts n open items; held of them are backlog holds, the rest status-line decisions.
func returnedWords(n, held int) string {
	var parts []string
	if s := n - held; s > 0 {
		parts = append(parts, plural(s, "open status-line decision")+" went back to the crew")
	}
	if held > 0 {
		verb := "wait"
		if held == 1 {
			verb = "waits"
		}
		parts = append(parts, plural(held, "open hold")+" "+verb+" on you")
	}
	return strings.Join(parts, " and ") + "."
}

func (m model) askView(w, h int) []string {
	if w < 90 {
		return m.sitting.view(w, h, m.hiddenSelected())
	}
	it, ok := m.sitting.current()
	if !ok {
		return m.sitting.view(w, h, m.hiddenSelected())
	}
	left := strings.Join(m.sitting.view(w*2/3, h, m.hiddenSelected()), "\n")
	ship := frame(shipFor(it.lane.ID), stateColor(it.lane.State), "space spins / pauses", shipLines(it.lane, m.tick, w-w*2/3-4, max(1, h-3)), w-w*2/3, h)
	return strings.Split(lipgloss.JoinHorizontal(lipgloss.Top, left, strings.Join(ship, "\n")), "\n")
}

// The ship state pill: a word in its colour, so the colour never carries the state alone.
var shipStateColor = map[string]string{"working": cSky, "paused": cGold, "blocked": cOrange, "pr ready": cBlue, "stale": cGray}

func stateColor(s string) string {
	switch s {
	case "needs you":
		return cOrange
	case "waiting":
		return cGold
	case "working":
		return cSky
	case "done":
		return cBlue
	default:
		return cGray
	}
}
func askCount(lanes []StationLane, effort string) int {
	n := 0
	for _, l := range lanes {
		for _, a := range l.Asks {
			if a.Effort == effort {
				n++
			}
		}
	}
	return n
}

// mateSuffix is the " · <second mate>" tail of a row; a lane with no second mate gets none.
func mateSuffix(mate string) string {
	if mate == "" {
		return ""
	}
	return " · " + mate
}
