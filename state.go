package main

import (
	"bufio"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Event struct {
	Verb string
	Key  string
	At   time.Time
	Text string
}

type Decision struct {
	Key, Verb, Text string
	At              time.Time
}

type Lane struct {
	ID, Kind, Title    string
	Home, SecondMate   string
	OwnerDir           string
	Record             *LaneRecord
	InvalidAsks        int
	HadRecordAsks      bool
	State              string
	UpdatedAt          time.Time
	Events             []Event
	Decisions          []Decision
	Hold               string
	CurrentCaptainHold bool
	Bead, PR           string
	MergeRecorded      bool
	Logged             bool
	External           string
	MediaDir           string
}

func (l Lane) Latest() (Event, bool) {
	if len(l.Events) == 0 {
		return Event{}, false
	}
	return l.Events[len(l.Events)-1], true
}

func parseLine(s string) (Event, bool) {
	verb := verbRe.FindString(s)
	if verb == "" {
		return Event{}, false
	}
	e := Event{Verb: verb, Key: "default"}
	rest, keyed := s[len(verb):], false
	if m := tokenHeadRe.FindStringSubmatch(rest); m != nil && strings.Contains(m[1], "[") {
		rest = strings.Join(bracketRe.FindAllString(m[1], -1), "") + rest[len(m[1]):]
	}
	tags := func() {
		for rest = strings.TrimLeft(rest, " "); strings.HasPrefix(rest, "["); rest = strings.TrimLeft(rest, " ") {
			end := strings.IndexByte(rest, ']')
			if end < 0 {
				return
			}
			name, val, _ := strings.Cut(rest[1:end], "=")
			switch name {
			case "key":
				e.Key, keyed = val, true
			case "at":
				if n, err := strconv.ParseInt(val, 10, 64); err == nil {
					e.At = time.Unix(n, 0)
				}
			}
			rest = rest[end+1:]
		}
	}
	tags()
	switch {
	case strings.HasPrefix(rest, ":") && !strings.HasPrefix(rest, "://"):
		rest = rest[1:]
		tags()
	case !keyed:
		return Event{}, false
	}
	e.Text = strings.TrimSpace(rest)
	return e, true
}

func clean(s string) string {
	return strings.Map(func(r rune) rune {
		if r < 0x20 || 0x7f <= r && r < 0xa0 {
			return ' '
		}
		return r
	}, s)
}

func cleanLines(s string) string {
	lines := strings.Split(strings.ReplaceAll(s, "\r\n", "\n"), "\n")
	for i := range lines {
		lines[i] = clean(lines[i])
	}
	return strings.Join(lines, "\n")
}

func ParseLog(text string) []Event {
	var events []Event
	for _, line := range strings.Split(text, "\n") {
		line = clean(line)
		if e, ok := parseLine(line); ok {
			events = append(events, e)
		} else if n := len(events); n > 0 && strings.TrimSpace(line) != "" {
			events[n-1].Text += " " + strings.TrimSpace(line)
		}
	}
	return events
}

func OpenDecisions(events []Event, kind string) []Decision {
	var open []Decision
	drop := func(key string) {
		kept := open[:0]
		for _, d := range open {
			if d.Key != key {
				kept = append(kept, d)
			}
		}
		open = kept
	}
	for _, e := range events {
		if !slugRe.MatchString(e.Key) && e.Verb != "done" && e.Verb != "failed" {
			continue
		}
		if strings.HasPrefix(e.Key, "pending-reply-") && !(strings.HasPrefix(e.Text, "pending-reply-") && strings.Contains(e.Text, ":")) {
			continue
		}
		switch e.Verb {
		case "needs-decision", "blocked":
			drop(e.Key)
			open = append(open, Decision{e.Key, e.Verb, e.Text, e.At})
		case "resolved", "captain-held":
			drop(e.Key)
		case "done", "failed":
			if kind == "ship" || kind == "scout" {
				open = nil
			}
		}
	}
	return open
}

func deliveryMarker(d Decision) bool {
	return strings.HasPrefix(d.Key, "pending-reply-")
}

func laneState(events []Event, open []Decision) string {
	blocked := false
	for _, d := range open {
		if deliveryMarker(d) {
			continue
		}
		if d.Verb != "blocked" {
			return "needs-decision"
		}
		blocked = true
	}
	if blocked {
		return "blocked"
	}
	if e, ok := latestStateEvent(events); ok {
		return e.Verb
	}
	return "unknown"
}

func latestStateEvent(events []Event) (Event, bool) {
	for i := len(events) - 1; i >= 0; i-- {
		switch events[i].Verb {
		case "working", "waiting", "paused", "parked", "holding", "done", "failed":
			return events[i], true
		}
	}
	return Event{}, false
}

var stateRank = map[string]int{"needs-decision": 0, "blocked": 1, "working": 2, "paused": 3, "unknown": 4, "failed": 5, "done": 6}

type entry struct {
	Section, Title, Kind, Hold, HoldKind string
	Since                                time.Time
}

var (
	backlogRe   = regexp.MustCompile(`^- \[[ xX]\] (\S+) - (.*)$`)
	tagRe       = regexp.MustCompile(`\(([a-z-]+): ([^)]*)\)`)
	titleEnd    = regexp.MustCompile(` \([a-z-]+: | blocked-by: `)
	sinceRe     = regexp.MustCompile(`\(since (\d{4}-\d{2}-\d{2})\)`)
	mateRe      = regexp.MustCompile(`^- (\S+) - (.*)$`)
	verbRe      = regexp.MustCompile(`^[a-z][a-z0-9-]*`)
	slugRe      = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)
	bracketRe   = regexp.MustCompile(`\[[^\]]*\]`)
	tokenHeadRe = regexp.MustCompile(`^((?: *\[[^\]]*\]| +[A-Za-z][\w.-]*=[^\s\[\]]+)+ *):(?: |$)`)
)

func lines(path string) []string {
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	var out []string
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 1<<24)
	for sc.Scan() {
		out = append(out, clean(sc.Text()))
	}
	return out
}

func ReadBacklog(path string) map[string]entry {
	out, section := map[string]entry{}, ""
	for _, line := range lines(path) {
		if strings.HasPrefix(line, "## ") {
			section = strings.TrimSpace(line[3:])
		}
		m := backlogRe.FindStringSubmatch(line)
		if m == nil || !slugRe.MatchString(m[1]) {
			continue
		}
		e := entry{Section: section, Title: m[2]}
		if loc := titleEnd.FindStringIndex(m[2]); loc != nil {
			e.Title = m[2][:loc[0]]
		}
		for _, t := range tagRe.FindAllStringSubmatch(m[2], -1) {
			switch t[1] {
			case "kind":
				e.Kind = t[2]
			case "hold":
				e.Hold = t[2]
			case "hold-kind":
				e.HoldKind = t[2]
			}
		}
		if s := sinceRe.FindStringSubmatch(m[2]); s != nil {
			e.Since, _ = time.Parse("2006-01-02", s[1])
		}
		out[m[1]] = e
	}
	return out
}

func ReadSecondmates(path string) map[string]entry {
	out := map[string]entry{}
	for _, line := range lines(path) {
		m := mateRe.FindStringSubmatch(line)
		if m == nil || !slugRe.MatchString(m[1]) {
			continue
		}
		e := entry{Kind: "secondmate", Title: m[2]}
		e.Title, _, _ = strings.Cut(e.Title, " (home: ")
		if i := strings.Index(e.Title, ". "); i > 0 {
			e.Title = e.Title[:i]
		}
		out[m[1]] = e
	}
	return out
}

func readMeta(path string) map[string]string {
	out := map[string]string{}
	for _, line := range lines(path) {
		if k, v, ok := strings.Cut(line, "="); ok {
			out[k] = v
		}
	}
	return out
}

func first(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

type cachedLog struct {
	mod    time.Time
	size   int64
	events []Event
}

type Reader struct {
	mu          sync.Mutex
	cache       map[string]cachedLog
	accepted    map[string]time.Time
	receiptPath string
	reads       map[string]time.Time
	readPath    string
	pacePath    string
	paceMu      sync.Mutex
	seen        map[string]seenAsk
	paceDirty   bool
	DropIn      string
	External    string
	Beads       string
	ledgerMu    sync.Mutex
	ledgerAt    time.Time
	ledgerHomes map[string]string
	ledgerErr   error
}

func NewReader() *Reader { return &Reader{cache: map[string]cachedLog{}} }

func (r *Reader) events(path string) ([]Event, time.Time) {
	fi, err := os.Stat(path)
	if err != nil {
		return nil, time.Time{}
	}
	if c, ok := r.cache[path]; ok && c.mod.Equal(fi.ModTime()) && c.size == fi.Size() {
		return c.events, c.mod
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fi.ModTime()
	}
	c := cachedLog{fi.ModTime(), fi.Size(), ParseLog(string(data))}
	r.cache[path] = c
	return c.events, c.mod
}

func (r *Reader) Load(home string) ([]Lane, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	stateDir := filepath.Join(home, "state")
	if _, err := os.Stat(stateDir); err != nil {
		return nil, err
	}
	backlog := ReadBacklog(filepath.Join(home, "data", "backlog.md"))
	mates := ReadSecondmates(filepath.Join(home, "data", "secondmates.md"))
	ids := map[string]bool{}
	paths, _ := filepath.Glob(filepath.Join(stateDir, "*.status"))
	for _, p := range paths {
		if id := strings.TrimSuffix(filepath.Base(p), ".status"); !strings.HasPrefix(id, ".") {
			ids[id] = true
		}
	}
	records, _ := filepath.Glob(filepath.Join(stateDir, "*.lane.json"))
	for _, path := range records {
		id := strings.TrimSuffix(filepath.Base(path), ".lane.json")
		if slugRe.MatchString(id) && !strings.HasPrefix(id, ".") {
			ids[id] = true
		}
	}
	for id, e := range backlog {
		if e.Section == "In flight" {
			ids[id] = true
		}
	}
	for id := range mates {
		ids[id] = true
	}
	lanes := make([]Lane, 0, len(ids))
	for id := range ids {
		lane := r.lane(home, id, backlog[id], mates[id])
		lane.OwnerDir, lane.MediaDir = home, filepath.Join(home, "data", id)
		if err := loadLaneRecord(home, id, &lane); err != nil {
			return nil, err
		}
		lanes = append(lanes, lane)
	}
	sort.Slice(lanes, func(i, j int) bool {
		a, b := lanes[i], lanes[j]
		if stateRank[a.State] != stateRank[b.State] {
			return stateRank[a.State] < stateRank[b.State]
		}
		if !a.UpdatedAt.Equal(b.UpdatedAt) {
			return a.UpdatedAt.After(b.UpdatedAt)
		}
		return a.ID < b.ID
	})
	return lanes, nil
}

func (r *Reader) lane(home, id string, b, mate entry) Lane {
	meta := readMeta(filepath.Join(home, "state", id+".meta"))
	_, logErr := os.Stat(filepath.Join(home, "state", id+".status"))
	l := Lane{ID: id, Kind: first(meta["kind"], b.Kind, mate.Kind, "unknown"), Title: first(b.Title, mate.Title, id), Hold: b.Hold, CurrentCaptainHold: b.HoldKind == "captain" && b.Section != "Done", Bead: meta["bead"], PR: meta["pr"], Logged: logErr == nil}
	l.MergeRecorded = mergeRecorded(filepath.Join(home, "state", id+".pr-poll-merge-notified"), l.PR)
	l.Events, l.UpdatedAt = r.events(filepath.Join(home, "state", id+".status"))
	l.Decisions = OpenDecisions(l.Events, l.Kind)
	if l.CurrentCaptainHold && !hasHoldAsk(l.Decisions, id) {
		l.Decisions = append(l.Decisions, Decision{Key: id, Verb: "captain-hold", Text: b.Hold, At: b.Since})
	}
	l.State = laneState(l.Events, l.Decisions)
	if e, ok := l.Latest(); ok && !e.At.IsZero() {
		l.UpdatedAt = e.At
	}
	return l
}

func mergeRecorded(marker, pr string) bool {
	data, err := os.ReadFile(marker)
	if err != nil {
		return false
	}
	fields := strings.Split(string(data), "\n")
	if len(fields) < 5 || fields[0] != "fm-pr-poll-merge-notified-v1" {
		return false
	}
	u, err := url.Parse(pr)
	return err == nil && u.Host == fields[2] && strings.HasPrefix(u.Path, "/"+fields[3]+"/") && strings.HasSuffix(u.Path, "/"+fields[4])
}

func nativeTaskKey(key string) bool {
	return slugRe.MatchString(key) && len(key) <= 128 && key != "default" && key != "captain-hold"
}

func hasHoldAsk(ds []Decision, id string) bool {
	for _, d := range ds {
		if d.Key == id || strings.HasPrefix(d.Key, "captain-hold") {
			return true
		}
	}
	return false
}
