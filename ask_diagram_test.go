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

func TestAskDiagramKindsAndTheirRoles(t *testing.T) {
	two := func(kind, role, group string) string {
		return `{"kind":"` + kind + `","nodes":[{"id":"a","label":"A","role":"` + role + `","group":"` + group + `"},{"id":"b","label":"B"}],"links":[{"from":"a","to":"b"}]}`
	}
	for name, c := range map[string]struct {
		diagram string
		kept    bool
	}{
		"architecture with a group": {two("architecture", "store", "Back end"), true},
		"data flow with a store":    {two("dataflow", "store", ""), true},
		"lifecycle waiting state":   {two("lifecycle", "wait", ""), true},
		"store in a flow":           {two("flow", "store", ""), false},
		"waiting state in data":     {two("dataflow", "wait", ""), false},
		"long group name":           {two("architecture", "", strings.Repeat("g", askDiagramMaxText+1)), false},
	} {
		record, _, _ := ParseLaneRecord([]byte(diagramTestRecord(`,"diagram":` + c.diagram)))
		if got := record.Asks[0].Diagram != nil; got != c.kept {
			t.Fatalf("%s: kept=%v, want %v", name, got, c.kept)
		}
	}
	record, _, _ := ParseLaneRecord([]byte(diagramTestRecord(`,"diagram":` + two("architecture", "", "Back end"))))
	if record.Asks[0].Diagram.Nodes[0].Group != "Back end" {
		t.Fatalf("group lost: %#v", record.Asks[0].Diagram)
	}
}

func TestAskDiagramKeepsDistinctGroupsOfAnyKind(t *testing.T) {
	nodes := []string{}
	for i := 0; i < 7; i++ {
		id := string(rune('a' + i))
		nodes = append(nodes, `{"id":"`+id+`","label":"N","group":"G`+id+`"}`)
	}
	for _, kind := range []string{"architecture", "lifecycle"} {
		diagram := `{"kind":"` + kind + `","nodes":[` + strings.Join(nodes, ",") + `],"links":[{"from":"a","to":"b"}]}`
		record, _, _ := ParseLaneRecord([]byte(diagramTestRecord(`,"diagram":` + diagram)))
		if record.Asks[0].Diagram == nil || len(record.Asks[0].Diagram.Nodes) != 7 {
			t.Fatalf("%s with seven distinct groups dropped: %#v", kind, record.Asks[0].Diagram)
		}
	}
}

func TestAskDiagramTablesClassesAndTrees(t *testing.T) {
	table := func(key, role string) string {
		return `{"kind":"erd","nodes":[{"id":"a","label":"orders","fields":[{"name":"id","type":"int","key":"` + key + `"}]},{"id":"b","label":"lines"}],"links":[{"from":"a","to":"b","role":"` + role + `"}]}`
	}
	tree := func(links string) string {
		return `{"kind":"tree","nodes":[{"id":"r","label":"R"},{"id":"a","label":"A"},{"id":"b","label":"B"}],"links":[` + links + `]}`
	}
	rows := strings.Repeat(`{"name":"c"},`, askDiagramMaxRows)
	for name, c := range map[string]struct {
		diagram string
		kept    bool
	}{
		"table with a key":       {table("pk", "one-many"), true},
		"two-role key":           {table("pk fk", "many-many"), true},
		"unknown key":            {table("primary", ""), false},
		"table role in a flow":   {strings.Replace(table("", "one-many"), `"erd"`, `"flow"`, 1), false},
		"class link role":        {`{"kind":"class","nodes":[{"id":"a","label":"A","role":"interface"},{"id":"b","label":"B","role":"abstract"}],"links":[{"from":"b","to":"a","role":"realizes"}]}`, true},
		"class role in a table":  {strings.Replace(table("", ""), `"orders"`, `"orders","role":"interface"`, 1), false},
		"too many rows":          {`{"kind":"erd","nodes":[{"id":"a","label":"A","fields":[` + rows + `{"name":"x"}]},{"id":"b","label":"B"}],"links":[{"from":"a","to":"b"}]}`, false},
		"empty field name":       {`{"kind":"erd","nodes":[{"id":"a","label":"A","fields":[{"name":" "}]},{"id":"b","label":"B"}],"links":[{"from":"a","to":"b"}]}`, false},
		"long field type":        {`{"kind":"erd","nodes":[{"id":"a","label":"A","fields":[{"name":"x","type":"` + strings.Repeat("t", askDiagramMaxField+1) + `"}]},{"id":"b","label":"B"}],"links":[{"from":"a","to":"b"}]}`, false},
		"tree":                   {tree(`{"from":"r","to":"a"},{"from":"a","to":"b"}`), true},
		"tree, two parents":      {tree(`{"from":"r","to":"b"},{"from":"a","to":"b"}`), false},
		"tree, a loop":           {tree(`{"from":"a","to":"b"},{"from":"b","to":"a"}`), false},
		"tree, too many links":   {tree(`{"from":"r","to":"a"},{"from":"r","to":"b"},{"from":"a","to":"b"}`), false},
		"tree, a box loops back": {tree(`{"from":"r","to":"a"},{"from":"b","to":"b"}`), false},
	} {
		record, _, _ := ParseLaneRecord([]byte(diagramTestRecord(`,"diagram":` + c.diagram)))
		if got := record.Asks[0].Diagram != nil; got != c.kept {
			t.Fatalf("%s: kept=%v, want %v", name, got, c.kept)
		}
	}
	record, _, _ := ParseLaneRecord([]byte(diagramTestRecord(`,"diagram":` + table("fk", "one-one"))))
	if f := record.Asks[0].Diagram.Nodes[0].Fields; len(f) != 1 || f[0].Type != "int" || f[0].Key != "fk" {
		t.Fatalf("fields lost: %#v", f)
	}
}

func TestAskDiagramTimelinesAndWaterfalls(t *testing.T) {
	events := func(a, b, links string) string {
		return `{"kind":"timeline","nodes":[{"id":"a","label":"A","at":"` + a + `","group":"deploys"},{"id":"b","label":"B","at":"` + b + `"}],"links":[` + links + `]}`
	}
	spans := func(a, b, links string) string {
		return `{"kind":"waterfall","nodes":[{"id":"a","label":"request",` + a + `},{"id":"b","label":"query",` + b + `}],"links":[` + links + `]}`
	}
	for name, c := range map[string]struct {
		diagram string
		kept    bool
	}{
		"timeline with no links":    {events("2026-01-05", "2026-01-07T14:00:00Z", ""), true},
		"timeline with a link":      {events("2026-01-05T09:00:00+02:00", "2026-01-07", `{"from":"a","to":"b","label":"caused"}`), true},
		"timeline, no time":         {events("", "2026-01-07", ""), false},
		"timeline, bad time":        {events("next week", "2026-01-07", ""), false},
		"flow still needs a link":   {`{"kind":"flow","nodes":[{"id":"a","label":"A"},{"id":"b","label":"B"}],"links":[]}`, false},
		"waterfall, nested":         {spans(`"start":0,"end":120`, `"start":10,"end":70`, `{"from":"a","to":"b"}`), true},
		"waterfall, no links":       {spans(`"start":0,"end":120`, `"start":10,"end":70`, ""), true},
		"waterfall, no span":        {spans(`"start":0,"end":120`, `"start":10`, ""), false},
		"waterfall, ends too early": {spans(`"start":50,"end":20`, `"start":10,"end":70`, ""), false},
		"waterfall, before zero":    {spans(`"start":-5,"end":20`, `"start":10,"end":70`, ""), false},
		"waterfall, a loop":         {spans(`"start":0,"end":120`, `"start":10,"end":70`, `{"from":"a","to":"b"},{"from":"b","to":"a"}`), false},
	} {
		record, _, _ := ParseLaneRecord([]byte(diagramTestRecord(`,"diagram":` + c.diagram)))
		if got := record.Asks[0].Diagram != nil; got != c.kept {
			t.Fatalf("%s: kept=%v, want %v", name, got, c.kept)
		}
	}
}

func TestAskDiagramTimesAreKeptInOneForm(t *testing.T) {
	record, _, _ := ParseLaneRecord([]byte(diagramTestRecord(`,"diagram":{"kind":"timeline","nodes":[{"id":"a","label":"A","at":"2026-03-04T09:00:00,5Z"},{"id":"b","label":"B","at":"2026-03-04T9:00:00+02:00"}],"links":[]}`)))
	if record.Asks[0].Diagram == nil {
		t.Fatal("timeline with comma seconds and a one-digit hour was dropped")
	}
	want := []string{"2026-03-04T09:00:00.5Z", "2026-03-04T07:00:00Z"}
	for i, n := range record.Asks[0].Diagram.Nodes {
		if n.At != want[i] {
			t.Fatalf("node %s: at=%q, want %q", n.ID, n.At, want[i])
		}
	}
}
