package main

import (
	"encoding/json"
	"regexp"
	"strings"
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
	// an architecture draws one frame per group, side by side
	askDiagramMaxGroups = 6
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
	}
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
	if !known || len(d.Links) < 1 || len(d.Links) > askDiagramMaxLinks || len(d.ChoicePaths) > choices || !shortText(d.Title, true) {
		return false
	}
	ids, ok := askDiagramNodeIDs(d.Nodes, extra)
	return ok && validAskDiagramLinks(d.Links, ids) && validAskDiagramPaths(d.ChoicePaths, ids)
}

func askDiagramNodeIDs(nodes []AskDiagramNode, extraRoles map[string]bool) (map[string]bool, bool) {
	if len(nodes) < 2 || len(nodes) > askDiagramMaxNodes {
		return nil, false
	}
	ids, groups := make(map[string]bool, len(nodes)), map[string]bool{}
	for _, n := range nodes {
		if !askDiagramIDRe.MatchString(n.ID) || ids[n.ID] || !(askDiagramNodeRole[n.Role] || extraRoles[n.Role]) || !shortText(n.Label, false) || !shortText(n.Note, true) || !shortText(n.Group, true) {
			return nil, false
		}
		ids[n.ID], groups[n.Group] = true, true
	}
	delete(groups, "")
	return ids, len(groups) <= askDiagramMaxGroups
}

func validAskDiagramLinks(links []AskDiagramLink, ids map[string]bool) bool {
	for _, l := range links {
		if !ids[l.From] || !ids[l.To] || !askDiagramLinkRole[l.Role] || !shortText(l.Label, true) {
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
