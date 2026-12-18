package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// cardActionsHome writes a choice ask, three to-do asks and a second mate's lane, plus stand-ins for
// the answer intake (it records stdin) and the steering command (it records its home and arguments).
func cardActionsHome(t *testing.T, asked time.Time) (home, received, sendLog string, service AnswerService) {
	t.Helper()
	home = t.TempDir()
	for _, dir := range []string{"state", "data", "mate/state"} {
		if err := os.MkdirAll(filepath.Join(home, dir), 0700); err != nil {
			t.Fatal(err)
		}
	}
	when := `"reason":"Needed","effort":"quick","asked":"` + asked.Format(time.RFC3339) + `"`
	stepAsk := func(key string) string {
		return `{"form":"step","key":"` + key + `","step":"Sign in to the example console","how":"Open the console and sign in with your own account.",` + when + `}`
	}
	asks := map[string]string{
		"route":  `{"form":"choice","key":"route","question":"Route?",` + when + `,"choices":[{"label":"North","effect":"Go north"},{"label":"South","effect":"Go south"}]}`,
		"done":   stepAsk("done"),
		"cannot": stepAsk("cannot"),
		"skip":   stepAsk("skip"),
	}
	for lane, ask := range asks {
		record := `{"name":"Synthetic","state":"needs you","now":"Awaiting","start":"2026-01-01T00:00:00Z","asks":[` + ask + `]}`
		if err := os.WriteFile(filepath.Join(home, "state", lane+".lane.json"), []byte(record), 0600); err != nil {
			t.Fatal(err)
		}
	}
	plain := []byte(`{"name":"Mate lane","state":"working","now":"Building","start":"2026-01-01T00:00:00Z","asks":[]}`)
	for name, data := range map[string][]byte{"mate/state/build.lane.json": plain, "data/secondmates.md": []byte("- design - Design (home: mate)\n")} {
		if err := os.WriteFile(filepath.Join(home, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	received, sendLog = filepath.Join(home, "received.tsv"), filepath.Join(home, "send-log")
	intake, send := filepath.Join(home, "intake"), filepath.Join(home, "send")
	scripts := map[string]string{
		intake: "#!/bin/sh\ncat >> '" + received + "'\ncut -f1 '" + received + "' | sed 's/^/closed: /'\n",
		send:   "#!/bin/sh\n{ printf 'OWNER %s\\n' \"$FM_HOME\"; for a in \"$@\"; do printf 'ARG %s\\n' \"$a\"; done; } >> '" + sendLog + "'\n",
	}
	for path, script := range scripts {
		if err := os.WriteFile(path, []byte(script), 0700); err != nil {
			t.Fatal(err)
		}
	}
	return home, received, sendLog, AnswerService{Reader: NewReader(), Home: home, Command: intake, SendCommand: send}
}

func TestToDoAndNoteAnswersReachTheIntake(t *testing.T) {
	asked := time.Now().UTC().Truncate(time.Second)
	_, received, _, service := cardActionsHome(t, asked)
	results, err := service.Send(context.Background(), true, []SittingAnswer{
		{Lane: "route", Key: "route", Kind: "choice", Choice: 1, Note: "  after the bridge opens ", Asked: asked},
		{Lane: "done", Key: "done", Kind: "done", Asked: asked},
		{Lane: "cannot", Key: "cannot", Kind: "cannot", Text: "No access from this device", Asked: asked},
		{Lane: "skip", Key: "skip", Kind: "skip", Asked: asked},
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range results {
		if !r.Accepted {
			t.Fatalf("results: %#v", results)
		}
	}
	got, _ := os.ReadFile(received)
	want := "route\tSouth: Go south Note: after the bridge opens\tchoice\n" +
		"done\tDone: the user did this step: Sign in to the example console\tdone\n" +
		"cannot\tCan't do it: the user cannot do this step. Reason: No access from this device\tcannot\n" +
		"skip\tSkipped: the user will not do this step; the crew goes on without it and reports how in its next status line.\tskip\n"
	if string(got) != want {
		t.Fatalf("intake received:\n%q\nwant:\n%q", got, want)
	}
}

func TestCardActionAnswersRefusedWhenTheyDoNotFit(t *testing.T) {
	asked := time.Now().UTC().Truncate(time.Second)
	_, received, _, service := cardActionsHome(t, asked)
	results, err := service.Send(context.Background(), true, []SittingAnswer{
		{Lane: "route", Key: "route", Kind: "done", Asked: asked},
		{Lane: "done", Key: "done", Kind: "cannot", Text: "  ", Asked: asked},
		{Lane: "cannot", Key: "cannot", Kind: "skip", Note: "a note without a choice", Asked: asked},
		{Lane: "skip", Key: "skip", Kind: "choice", Choice: 0, Asked: asked},
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range results {
		if r.Accepted {
			t.Fatalf("a misfit answer was accepted: %#v", results)
		}
	}
	if _, err := os.Stat(received); !os.IsNotExist(err) {
		t.Fatal("a refused answer reached the intake")
	}
}

func TestLaneMessageGoesToTheOwningHomeOnce(t *testing.T) {
	asked := time.Now().UTC().Truncate(time.Second)
	home, _, sendLog, service := cardActionsHome(t, asked)
	result, err := service.Message(context.Background(), "design/build", "  Use the staging copy first.\r\nThen report.  ")
	if err != nil || !result.Accepted {
		t.Fatalf("result=%#v err=%v", result, err)
	}
	got, _ := os.ReadFile(sendLog)
	real, _ := filepath.EvalSymlinks(home)
	got = []byte(strings.Replace(string(got), real, home, 1))
	want := "OWNER " + filepath.Join(home, "mate") + "\nARG build\nARG Message from the user, sent from the Lanes dashboard as a new instruction for this lane:\nUse the staging copy first.\nThen report.\n"
	if string(got) != want {
		t.Fatalf("send got:\n%q\nwant:\n%q", got, want)
	}
	if missing, err := service.Message(context.Background(), "nowhere", "Hello"); err != nil || missing.Accepted {
		t.Fatalf("missing lane: %#v %v", missing, err)
	}
	for _, text := range []string{"   ", strings.Repeat("x", laneMessageLimit+1), "a\x00b"} {
		if _, err := service.Message(context.Background(), "route", text); err == nil {
			t.Fatalf("bad text accepted: %q", text)
		}
	}
	if again, _ := os.ReadFile(sendLog); strings.Replace(string(again), real, home, 1) != want {
		t.Fatalf("a refused message reached the steering command: %q", again)
	}
}

func TestLaneMessageLimitCountsCharacters(t *testing.T) {
	asked := time.Now().UTC().Truncate(time.Second)
	_, _, _, service := cardActionsHome(t, asked)
	text := strings.Repeat("字", laneMessageLimit)
	if result, err := service.Message(context.Background(), "design/build", text); err != nil || !result.Accepted {
		t.Fatalf("%d characters refused: %#v %v", laneMessageLimit, result, err)
	}
	if _, err := service.Message(context.Background(), "design/build", text+"字"); err == nil {
		t.Fatalf("%d characters accepted", laneMessageLimit+1)
	}
}

func TestLaneMessageHTTPNeedsConfirmation(t *testing.T) {
	asked := time.Now().UTC().Truncate(time.Second)
	_, _, _, service := cardActionsHome(t, asked)
	handler := hostGuard(laneMessageHandler(&service), nil)
	for _, c := range []struct {
		action, body string
		status       int
	}{
		{"", `{"lane":"route","text":"Hi"}`, http.StatusBadRequest},
		{"confirm", `{"lane":"route","text":"Hi","extra":1}`, http.StatusBadRequest},
		{"confirm", `{"lane":"route","text":""}`, http.StatusBadRequest},
		{"confirm", `{"lane":"route","text":"Hi"}`, http.StatusOK},
	} {
		req := httptest.NewRequest(http.MethodPost, "http://localhost/lane-message", strings.NewReader(c.body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Fleet-Action", c.action)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		if response.Code != c.status {
			t.Fatalf("action=%q body=%s status=%d want=%d", c.action, c.body, response.Code, c.status)
		}
	}
}

func TestToDoAskFormIsValidated(t *testing.T) {
	base := `"reason":"Needed","effort":"quick","asked":"2026-01-02T00:00:00Z"`
	input := `{"name":"Synthetic","state":"needs you","now":"Waiting","start":"2026-01-01T00:00:00Z","asks":[` +
		`{"form":"step","key":"k1",` + base + `,"step":"Plug in the key","how":"Use the left port."},` +
		`{"form":"step","key":"k2",` + base + `,"step":"No how"},` +
		`{"form":"step","key":"k3",` + base + `,"step":"S","how":"H","choices":[{"label":"A","effect":"B"},{"label":"C","effect":"D"}]}]}`
	record, invalid, err := ParseLaneRecord([]byte(input))
	if err != nil || invalid != 2 || len(record.Asks) != 1 || record.Asks[0].Step != "Plug in the key" || record.Asks[0].How != "Use the left port." {
		t.Fatalf("record=%#v invalid=%d err=%v", record, invalid, err)
	}
}
