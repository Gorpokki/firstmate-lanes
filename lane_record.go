package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"slices"
	"strings"
	"time"
)

// LaneRecord is the record-specific input contract; the station owner converts it to StationLane.
type LaneRecord struct {
	Name    string             `json:"name"`
	State   string             `json:"state"`
	Now     string             `json:"now"`
	Start   time.Time          `json:"start"`
	Ticket  *LaneRecordLink    `json:"ticket,omitempty"`
	History []LaneRecordChange `json:"history"`
	Asks    []LaneRecordAsk    `json:"asks"`
	Reports []LaneReport       `json:"reports,omitempty"`
}

type LaneRecordChange struct {
	At    time.Time `json:"at"`
	State string    `json:"state"`
	Text  string    `json:"text,omitempty"`
}

type LaneRecordLink struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	URL   string `json:"url"`
}

type LaneRecordChoice struct {
	Label  string `json:"label"`
	Effect string `json:"effect"`
}

// LaneRecordAsk holds the three fixed ask forms: choice, discussion and to-do. Only fields for its Form are populated.
type LaneRecordAsk struct {
	Form                  string             `json:"form"`
	Key                   string             `json:"key"`
	Question              string             `json:"question,omitempty"`
	Topic                 string             `json:"topic,omitempty"`
	Step                  string             `json:"step,omitempty"` // a to-do ask (form "step"): the step only the user can do
	How                   string             `json:"how,omitempty"`  // a to-do ask (form "step"): how to do the step
	MustDecide            []string           `json:"must_decide,omitempty"`
	Reason                string             `json:"reason"`
	Choices               []LaneRecordChoice `json:"choices,omitempty"`
	Pick                  *int               `json:"pick,omitempty"`
	PickReason            string             `json:"pick_reason,omitempty"`
	NoPickReason          string             `json:"no_pick_reason,omitempty"`
	Effort                string             `json:"effort"`
	Detail                string             `json:"detail,omitempty"`
	Tickets               []LaneRecordLink   `json:"tickets,omitempty"`
	PullRequests          []LaneRecordLink   `json:"pull_requests,omitempty"`
	GrillPages            []LaneRecordLink   `json:"grill_pages,omitempty"`
	WaitsOnThis           string             `json:"waits_on_this,omitempty"`
	CrewCanDo             bool               `json:"crew_can_do,omitempty"`             // the crew could do this itself (a signed-in browser or keys): a quick sitting leaves it out
	RunUnchecked          bool               `json:"run_unchecked,omitempty"`           // a runnable step not pre-checked where the user runs it: a quick sitting leaves it out
	NeedsExperimentDesign bool               `json:"needs_experiment_design,omitempty"` // a result that needs reading an experiment design: a quick sitting leaves it out
	Close                 string             `json:"close,omitempty"`                   // how the intake closes the held task: "done" (the default when absent) or "release"
	Diagram               *AskDiagram        `json:"diagram,omitempty"`
	Pictures              []AskPicture       `json:"pictures,omitempty"`  // set only for external asks, whose pictures the board serves
	Media                 []AskMedia         `json:"media,omitempty"`     // pictures, videos and pages from the lane's media folder (ADR 0009)
	Explainer             string             `json:"explainer,omitempty"` // the key of a report of the same record, shown as the card's body
	Asked                 time.Time          `json:"asked"`
	Answerable            bool               `json:"answerable"`
}

// ParseLaneRecord validates a lane record. Invalid asks are omitted and counted;
// invalid record-level data returns an error so callers can distinguish it from absence.
func ParseLaneRecord(data []byte) (LaneRecord, int, error) {
	var record LaneRecord
	type recordFields LaneRecord
	input := struct {
		*recordFields
		Asks    []json.RawMessage `json:"asks"`
		Reports []json.RawMessage `json:"reports"`
	}{recordFields: (*recordFields)(&record)}
	dec := json.NewDecoder(bytes.NewReader(data))
	if err := dec.Decode(&input); err != nil {
		return LaneRecord{}, 0, fmt.Errorf("decode lane record: %w", err)
	}
	var extra any
	if err := dec.Decode(&extra); err == nil {
		return LaneRecord{}, 0, errors.New("decode lane record: multiple JSON values")
	} else if !errors.Is(err, io.EOF) {
		return LaneRecord{}, 0, fmt.Errorf("decode lane record: %w", err)
	}
	cleanLaneRecordFields(&record)
	if err := checkLaneRecordFields(record); err != nil {
		return LaneRecord{}, 0, err
	}
	valid := make([]LaneRecordAsk, 0, len(input.Asks))
	invalid := 0
	keys := make(map[string]struct{}, len(input.Asks))
	for _, raw := range input.Asks {
		ask, ok := decodeLaneRecordAsk(raw)
		if !ok {
			invalid++
			continue
		}
		if _, exists := keys[ask.Key]; exists {
			invalid++
			continue
		}
		keys[ask.Key] = struct{}{}
		valid = append(valid, ask)
	}
	record.Asks = valid
	record.Reports = parseReports(input.Reports)
	for i := range record.Asks { // an explainer must name a report of this record
		if !slices.ContainsFunc(record.Reports, func(r LaneReport) bool { return r.Key == record.Asks[i].Explainer }) {
			record.Asks[i].Explainer = ""
		}
	}
	return record, invalid, nil
}

func cleanLaneRecordFields(record *LaneRecord) {
	record.Name, record.Now = clean(record.Name), clean(record.Now)
	if record.Ticket != nil {
		record.Ticket.ID = clean(record.Ticket.ID)
		record.Ticket.Title = clean(record.Ticket.Title)
	}
	for i := range record.History {
		record.History[i].Text = clean(record.History[i].Text)
	}
}

func checkLaneRecordFields(record LaneRecord) error {
	if strings.TrimSpace(record.Name) == "" || strings.TrimSpace(record.Now) == "" || record.Start.IsZero() {
		return errors.New("lane record requires name, now, and start")
	}
	if !laneRecordState(record.State) {
		return fmt.Errorf("invalid lane record state %q", record.State)
	}
	if record.Ticket != nil && !validLaneRecordLink(*record.Ticket) {
		return errors.New("invalid lane record ticket link")
	}
	for _, change := range record.History {
		if change.At.IsZero() || !laneRecordState(change.State) {
			return errors.New("invalid lane record history entry")
		}
	}
	return nil
}

// decodeLaneRecordAsk unmarshals, cleans, and validates one raw ask.
func decodeLaneRecordAsk(raw json.RawMessage) (LaneRecordAsk, bool) {
	var ask LaneRecordAsk
	type askFields LaneRecordAsk
	// The diagram is read on its own: a malformed drawing drops the drawing, never the ask.
	input := struct {
		*askFields
		Diagram json.RawMessage `json:"diagram"`
		Media   json.RawMessage `json:"media"`
	}{askFields: (*askFields)(&ask)}
	if err := json.Unmarshal(raw, &input); err != nil {
		return ask, false
	}
	// A supplied close (even "" or null) must be done or release; only a missing key keeps the default.
	var supplied struct {
		Close json.RawMessage `json:"close"`
	}
	if err := json.Unmarshal(raw, &supplied); err != nil || (len(supplied.Close) > 0 && ask.Close != "done" && ask.Close != "release") {
		return ask, false
	}
	for _, value := range []*string{&ask.Question, &ask.Topic, &ask.Step, &ask.PickReason, &ask.NoPickReason, &ask.WaitsOnThis} {
		*value = clean(*value)
	}
	ask.Reason, ask.Detail, ask.How = cleanLines(ask.Reason), cleanLines(ask.Detail), cleanLines(ask.How) // a card keeps their lines and lists
	for i := range ask.MustDecide {
		ask.MustDecide[i] = clean(ask.MustDecide[i])
	}
	for i := range ask.Choices {
		ask.Choices[i].Label = clean(ask.Choices[i].Label)
		ask.Choices[i].Effect = clean(ask.Choices[i].Effect)
	}
	for _, links := range [][]LaneRecordLink{ask.Tickets, ask.PullRequests, ask.GrillPages} {
		for i := range links {
			links[i].ID = clean(links[i].ID)
			links[i].Title = clean(links[i].Title)
		}
	}
	ask.Diagram = parseAskDiagram(input.Diagram, len(ask.Choices))
	ask.Media = parseMedia(input.Media, len(ask.Choices)) // a malformed item drops that item, never the ask
	ask.Pictures = nil                                    // a lane record has no picture directory
	return ask, validLaneRecordAsk(ask)
}

func laneRecordState(state string) bool {
	switch state {
	case "needs you", "waiting", "working", "done", "holding":
		return true
	default:
		return false
	}
}

func validLaneRecordAsk(a LaneRecordAsk) bool {
	if !slugRe.MatchString(a.Key) || strings.TrimSpace(a.Reason) == "" || a.Asked.IsZero() || (a.Effort != "quick" && a.Effort != "read") {
		return false
	}
	for _, links := range [][]LaneRecordLink{a.Tickets, a.PullRequests, a.GrillPages} {
		for _, link := range links {
			if !validLaneRecordLink(link) {
				return false
			}
		}
	}
	switch a.Form {
	case "choice":
		return validLaneRecordChoiceAsk(a)
	case "discussion":
		return validLaneRecordDiscussionAsk(a)
	case "step":
		return strings.TrimSpace(a.Step) != "" && strings.TrimSpace(a.How) != "" && len(a.Choices) == 0
	default:
		return false
	}
}

func validLaneRecordChoiceAsk(a LaneRecordAsk) bool {
	if strings.TrimSpace(a.Question) == "" || len(a.Choices) < 2 || len(a.Choices) > 4 || !validLaneRecordPick(a) {
		return false
	}
	for _, choice := range a.Choices {
		if strings.TrimSpace(choice.Label) == "" || strings.TrimSpace(choice.Effect) == "" {
			return false
		}
	}
	return true
}

func validLaneRecordPick(a LaneRecordAsk) bool {
	return a.Pick == nil || (*a.Pick >= 0 && *a.Pick < len(a.Choices) && strings.TrimSpace(a.PickReason) != "")
}

func validLaneRecordDiscussionAsk(a LaneRecordAsk) bool {
	if strings.TrimSpace(a.Topic) == "" || len(a.MustDecide) == 0 {
		return false
	}
	for _, decision := range a.MustDecide {
		if strings.TrimSpace(decision) == "" {
			return false
		}
	}
	return true
}

func validLaneRecordLink(link LaneRecordLink) bool {
	if strings.TrimSpace(link.ID) == "" || strings.TrimSpace(link.Title) == "" {
		return false
	}
	u, err := url.Parse(link.URL)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Hostname() != "" && u.User == nil && !strings.ContainsAny(link.URL, "\r\n\t ")
}
