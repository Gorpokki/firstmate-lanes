package main

import (
	"encoding/json"
	"regexp"
	"strings"
	"time"
)

// AskDiagram is an ask's optional drawing (ADR 0007): boxes and arrows the card draws itself.
type AskDiagram struct {
	Kind        string           `json:"kind"`
	Title       string           `json:"title,omitempty"`
	Nodes       []AskDiagramNode `json:"nodes"`
	Links       []AskDiagramLink `json:"links"`
	ChoicePaths [][]string       `json:"choice_paths,omitempty"`
}

type AskDiagramNode struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Note  string `json:"note,omitempty"`
	Role  string `json:"role,omitempty"`
	Group string `json:"group,omitempty"`
	// the rows of a table box: a table's columns, or a class's members
	Fields []AskDiagramField `json:"fields,omitempty"`
	// a timeline event's time: RFC 3339, or a date as YYYY-MM-DD
	At string `json:"at,omitempty"`
	// a waterfall span, in milliseconds from the start of the trace
	Start float64 `json:"start,omitempty"`
	End   float64 `json:"end,omitempty"`
}

type AskDiagramField struct {
	Name string `json:"name"`
	Type string `json:"type,omitempty"`
	Key  string `json:"key,omitempty"`
}

type AskDiagramLink struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Label string `json:"label,omitempty"`
	Role  string `json:"role,omitempty"`
}

const (
	askDiagramMaxNodes = 12
	askDiagramMaxLinks = 24
	askDiagramMaxText  = 80
	askDiagramMaxRows  = 8
	askDiagramMaxField = 32
)

var (
	askDiagramIDRe     = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,31}$`)
	askDiagramNodeRole = map[string]bool{"": true, "start": true, "step": true, "check": true, "risk": true, "end": true, "outside": true}
	askDiagramLinkRole = map[string]bool{"": true, "main": true, "branch": true, "error": true, "back": true}
	// each kind the card draws, with the node roles it adds to the shared ones
	askDiagramKinds = map[string]map[string]bool{
		"flow":         {},
		"sequence":     {},
		"architecture": {"store": true},
		"dataflow":     {"store": true},
		"lifecycle":    {"wait": true},
		"erd":          {},
		"class":        {"interface": true, "abstract": true},
		"tree":         {},
		"timeline":     {},
		"waterfall":    {},
	}
	// kinds whose boxes are placed by time, so a drawing needs no links
	askDiagramTimed = map[string]bool{"timeline": true, "waterfall": true}
	// the link roles a kind adds: how many rows each end joins, or how two types relate
	askDiagramKindLinks = map[string]map[string]bool{
		"erd":   {"one-one": true, "one-many": true, "many-many": true},
		"class": {"inherits": true, "realizes": true, "composes": true, "uses": true},
	}
	askDiagramKeys = map[string]bool{"": true, "pk": true, "fk": true, "uk": true, "pk fk": true}
)

// parseAskDiagram returns nil for an absent or malformed drawing, so the ask renders as it does without one.
func parseAskDiagram(raw json.RawMessage, choices int) *AskDiagram {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	var d AskDiagram
	if err := json.Unmarshal(raw, &d); err != nil {
		return nil
	}
	d.Title = clean(d.Title)
	for i := range d.Nodes {
		d.Nodes[i].Label, d.Nodes[i].Note, d.Nodes[i].Group = clean(d.Nodes[i].Label), clean(d.Nodes[i].Note), clean(d.Nodes[i].Group)
		if t, ok := askDiagramTime(d.Nodes[i].At); ok {
			d.Nodes[i].At = t.UTC().Format(time.RFC3339Nano)
		}
		for j := range d.Nodes[i].Fields {
			f := &d.Nodes[i].Fields[j]
			f.Name, f.Type = clean(f.Name), clean(f.Type)
		}
	}
	for i := range d.Links {
		d.Links[i].Label = clean(d.Links[i].Label)
	}
	if !validAskDiagram(d, choices) {
		return nil
	}
	return &d
}

func validAskDiagram(d AskDiagram, choices int) bool {
	extra, known := askDiagramKinds[d.Kind]
	if !known || (len(d.Links) < 1 && !askDiagramTimed[d.Kind]) || len(d.Links) > askDiagramMaxLinks || len(d.ChoicePaths) > choices || !shortText(d.Title, true) {
		return false
	}
	ids := askDiagramNodeIDs(d.Nodes, extra)
	return ids != nil && validAskDiagramLinks(d.Links, ids, askDiagramKindLinks[d.Kind]) && validAskDiagramPaths(d.ChoicePaths, ids) && validAskDiagramShape(d)
}

// validAskDiagramShape checks what one kind needs beyond boxes and links.
func validAskDiagramShape(d AskDiagram) bool {
	switch d.Kind {
	case "tree":
		return len(d.Links) == len(d.Nodes)-1 && askDiagramIsForest(d)
	case "timeline":
		for _, n := range d.Nodes {
			if _, ok := askDiagramTime(n.At); !ok {
				return false
			}
		}
	case "waterfall":
		for _, n := range d.Nodes {
			if n.Start < 0 || n.End <= n.Start {
				return false
			}
		}
		// a link nests a span under its parent span
		return askDiagramIsForest(d)
	}
	return true
}

// askDiagramTime reads a timeline event's time: RFC 3339, or a bare date.
func askDiagramTime(at string) (time.Time, bool) {
	for _, layout := range []string{time.RFC3339, time.DateOnly} {
		if t, err := time.Parse(layout, at); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

// askDiagramIsForest: no box has two parents, and no box is its own ancestor. With one link fewer than boxes,
// a forest is a single tree.
func askDiagramIsForest(d AskDiagram) bool {
	parent := map[string]string{}
	for _, l := range d.Links {
		if _, twice := parent[l.To]; twice || l.From == l.To {
			return false
		}
		parent[l.To] = l.From
	}
	for _, n := range d.Nodes {
		for at, hops := n.ID, 0; ; hops++ {
			up, ok := parent[at]
			if !ok {
				break
			}
			if hops >= len(d.Nodes) {
				return false
			}
			at = up
		}
	}
	return true
}

func validAskDiagramFields(fields []AskDiagramField) bool {
	if len(fields) > askDiagramMaxRows {
		return false
	}
	for _, f := range fields {
		if strings.TrimSpace(f.Name) == "" || len([]rune(f.Name)) > askDiagramMaxField || len([]rune(f.Type)) > askDiagramMaxField || !askDiagramKeys[f.Key] {
			return false
		}
	}
	return true
}

func askDiagramNodeIDs(nodes []AskDiagramNode, extraRoles map[string]bool) map[string]bool {
	if len(nodes) < 2 || len(nodes) > askDiagramMaxNodes {
		return nil
	}
	ids := make(map[string]bool, len(nodes))
	for _, n := range nodes {
		if !askDiagramIDRe.MatchString(n.ID) || ids[n.ID] || !(askDiagramNodeRole[n.Role] || extraRoles[n.Role]) || !shortText(n.Label, false) || !shortText(n.Note, true) || !shortText(n.Group, true) || !validAskDiagramFields(n.Fields) {
			return nil
		}
		ids[n.ID] = true
	}
	return ids
}

func validAskDiagramLinks(links []AskDiagramLink, ids map[string]bool, extraRoles map[string]bool) bool {
	for _, l := range links {
		if !ids[l.From] || !ids[l.To] || !(askDiagramLinkRole[l.Role] || extraRoles[l.Role]) || !shortText(l.Label, true) {
			return false
		}
	}
	return true
}

func validAskDiagramPaths(paths [][]string, ids map[string]bool) bool {
	for _, path := range paths {
		for _, id := range path {
			if !ids[id] {
				return false
			}
		}
	}
	return true
}

func shortText(s string, optional bool) bool {
	trimmed := strings.TrimSpace(s)
	return (optional || trimmed != "") && len([]rune(s)) <= askDiagramMaxText
}
