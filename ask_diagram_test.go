package main

import (
	"strings"
	"testing"
)

const diagramTestFlow = `{"kind":"flow","title":"Two routes","nodes":[{"id":"start","label":"Request","role":"start"},{"id":"fast","label":"Fast path","note":"no cache"},{"id":"safe","label":"Safe path","role":"check"},{"id":"done","label":"Reply","role":"end"}],"links":[{"from":"start","to":"fast","role":"main"},{"from":"start","to":"safe","label":"on error","role":"branch"},{"from":"fast","to":"done"},{"from":"safe","to":"done"}],"choice_paths":[["start","fast","done"],["start","safe","done"]]}`

func diagramTestRecord(diagram string) string {
	return `{"name":"Synthetic","state":"needs you","now":"Waiting","start":"2026-01-01T00:00:00Z","asks":[{"form":"choice","key":"route","question":"Which route?","reason":"Reason","choices":[{"label":"Fast","effect":"Quicker."},{"label":"Safe","effect":"Checked."}],"effort":"quick","asked":"2026-01-02T00:00:00Z"` + diagram + `}]}`
}

func TestAskDiagramParsesAndStaysOptional(t *testing.T) {
	record, invalid, err := ParseLaneRecord([]byte(diagramTestRecord(`,"diagram":` + diagramTestFlow)))
	if err != nil || invalid != 0 || len(record.Asks) != 1 {
		t.Fatalf("err=%v invalid=%d", err, invalid)
	}
	d := record.Asks[0].Diagram
	if d == nil || d.Kind != "flow" || len(d.Nodes) != 4 || len(d.Links) != 4 || len(d.ChoicePaths) != 2 {
		t.Fatalf("diagram lost its parts: %#v", d)
	}
	if d.Nodes[1].Note != "no cache" || d.Links[1].Role != "branch" {
		t.Fatalf("diagram lost fields: %#v", d)
	}
}

func TestAskWithoutDiagramIsUnchanged(t *testing.T) {
	for _, absent := range []string{``, `,"diagram":null`} {
		record, invalid, err := ParseLaneRecord([]byte(diagramTestRecord(absent)))
		if err != nil || invalid != 0 || len(record.Asks) != 1 || record.Asks[0].Diagram != nil {
			t.Fatalf("absent %q: err=%v invalid=%d asks=%#v", absent, err, invalid, record.Asks)
		}
	}
}

func TestMalformedAskDiagramDropsOnlyTheDrawing(t *testing.T) {
	long := strings.Repeat("x", askDiagramMaxText+1)
	for name, diagram := range map[string]string{
		"not an object":   `"boxes"`,
		"unknown kind":    strings.Replace(diagramTestFlow, `"flow"`, `"pie"`, 1),
		"one node":        `{"kind":"flow","nodes":[{"id":"a","label":"A"}],"links":[{"from":"a","to":"a"}]}`,
		"no links":        `{"kind":"flow","nodes":[{"id":"a","label":"A"},{"id":"b","label":"B"}],"links":[]}`,
		"duplicate id":    `{"kind":"flow","nodes":[{"id":"a","label":"A"},{"id":"a","label":"B"}],"links":[{"from":"a","to":"a"}]}`,
		"bad id":          `{"kind":"flow","nodes":[{"id":"A B","label":"A"},{"id":"b","label":"B"}],"links":[{"from":"b","to":"b"}]}`,
		"empty label":     `{"kind":"flow","nodes":[{"id":"a","label":" "},{"id":"b","label":"B"}],"links":[{"from":"a","to":"b"}]}`,
		"long label":      `{"kind":"flow","nodes":[{"id":"a","label":"` + long + `"},{"id":"b","label":"B"}],"links":[{"from":"a","to":"b"}]}`,
		"unknown node":    `{"kind":"flow","nodes":[{"id":"a","label":"A"},{"id":"b","label":"B"}],"links":[{"from":"a","to":"c"}]}`,
		"unknown role":    `{"kind":"flow","nodes":[{"id":"a","label":"A","role":"cloud"},{"id":"b","label":"B"}],"links":[{"from":"a","to":"b"}]}`,
		"more paths":      strings.Replace(diagramTestFlow, `]]}`, `],["start"]]}`, 1),
		"path unknown id": strings.Replace(diagramTestFlow, `["start","fast","done"]`, `["nowhere"]`, 1),
	} {
		record, invalid, err := ParseLaneRecord([]byte(diagramTestRecord(`,"diagram":` + diagram)))
		if err != nil || invalid != 0 || len(record.Asks) != 1 || record.Asks[0].Diagram != nil {
			t.Fatalf("%s: err=%v invalid=%d asks=%#v", name, err, invalid, record.Asks)
		}
	}
}

func TestAskDiagramTextIsCleaned(t *testing.T) {
	record, _, _ := ParseLaneRecord([]byte(diagramTestRecord(`,"diagram":{"kind":"sequence","nodes":[{"id":"a","label":"A\u001b[2J"},{"id":"b","label":"B"}],"links":[{"from":"a","to":"b","label":"hi\u0007"}]}`)))
	d := record.Asks[0].Diagram
	if d == nil || strings.ContainsAny(d.Nodes[0].Label+d.Links[0].Label, "\x1b\x07") {
		t.Fatalf("control characters kept: %#v", d)
	}
}
