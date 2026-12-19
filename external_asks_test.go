package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// externalTestFeed builds an empty home, a feed directory beside it and one open ask per key.
func externalTestFeed(t *testing.T, asked time.Time, records map[string]string) (home, feed string) {
	t.Helper()
	root := t.TempDir()
	home, feed = filepath.Join(root, "home"), filepath.Join(root, "feed")
	for _, dir := range []string{filepath.Join(home, "state"), filepath.Join(feed, "asks"), filepath.Join(feed, "pictures")} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	for key, body := range records {
		body = strings.ReplaceAll(body, "ASKED", asked.Format(time.RFC3339))
		if err := os.WriteFile(filepath.Join(feed, "asks", key+".json"), []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(feed, "pictures", "route.svg"), []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`), 0600); err != nil {
		t.Fatal(err)
	}
	return home, feed
}

const externalTestChoice = `{"lane":"Route planning","form":"choice","key":"route-1","question":"Which route?","reason":"The trip waits on it.","detail":"Synthetic context.","effort":"read","asked":"ASKED",
 "choices":[{"label":"North","effect":"Shorter."},{"label":"South","effect":"Sheltered."}],"pick":1,"pick_reason":"Recommended by the sender.",
 "pictures":[{"file":"pictures/route.svg","caption":"South route"}]}`

func TestExternalAsksShowAnswerAndClose(t *testing.T) {
	asked := time.Now().UTC().Add(-30 * 24 * time.Hour).Truncate(time.Second) // older than the board's 7 days, still shown
	home, feed := externalTestFeed(t, asked, map[string]string{
		"route-1":  externalTestChoice,
		"route-2":  strings.Replace(strings.Replace(externalTestChoice, "route-1", "route-2", 1), `"pictures":[{"file":"pictures/route.svg"`, `"pictures":[{"file":"../outside.svg"`, 1),
		"misnamed": strings.Replace(externalTestChoice, `"lane":"Route planning"`, `"lane":"Other"`, 1),
	})
	reader := NewReader()
	reader.External = feed
	fleet, err := readFleet(reader, home, nil)
	if err != nil {
		t.Fatal(err)
	}
	lane, other := externalTestLane(fleet, "external/route-planning"), externalTestLane(fleet, "external/other")
	if lane.Name != "Route planning" || len(lane.Asks) != 2 || lane.State != "needs you" || fleet.HiddenAsks != 0 {
		t.Fatalf("external lane: %#v hidden=%d", lane, fleet.HiddenAsks)
	}
	// "misnamed" carries key route-1 in a file of another name: it is counted, not shown.
	if len(other.Asks) != 0 || other.InvalidAsks != 1 {
		t.Fatalf("mismatched key shown: %#v", other)
	}
	ask := lane.Asks[0]
	if !ask.Answerable || ask.Detail != "Synthetic context." || len(ask.Pictures) != 1 || ask.Pictures[0].Caption != "South route" {
		t.Fatalf("external ask: %#v", ask)
	}
	externalTestPictures(t, feed, ask.Pictures[0].URL)
	externalTestAnswer(t, reader, home, feed, SittingAnswer{Lane: lane.ID, Key: "route-1", Kind: "choice", Choice: 1, Asked: asked})
	// An answer file from the other side closes route-2 the same way.
	if err = os.WriteFile(filepath.Join(feed, "answers", "route-2.json"), []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	if fleet, err = readFleet(reader, home, nil); err != nil {
		t.Fatal(err)
	}
	if row := externalTestLane(fleet, lane.ID); row.ID != "" {
		t.Fatalf("answered lane still shown: %#v", row)
	}
}

func TestExternalAskNamesWithOneLaneIDShareLane(t *testing.T) {
	asked := time.Now().UTC().Add(-30 * 24 * time.Hour).Truncate(time.Second)
	home, feed := externalTestFeed(t, asked, map[string]string{
		"route-1": externalTestChoice,
		"route-2": strings.Replace(strings.Replace(externalTestChoice, "route-1", "route-2", 1), `"lane":"Route planning"`, `"lane":"Route Planning"`, 1),
	})
	reader := NewReader()
	reader.External = feed
	fleet, err := readFleet(reader, home, nil)
	if err != nil {
		t.Fatalf("fleet with two names for one lane: %v", err)
	}
	lane := externalTestLane(fleet, "external/route-planning")
	if lane.Name != "Route planning" || len(lane.Asks) != 2 {
		t.Fatalf("shared external lane: %#v", lane)
	}
}

func externalTestLane(fleet Fleet, id string) StationLane {
	for _, row := range fleet.Stations {
		if row.ID == id {
			return row
		}
	}
	return StationLane{}
}

func externalTestPictures(t *testing.T, feed, served string) {
	t.Helper()
	handler := externalPictureHandler(feed)
	for url, want := range map[string]int{served: http.StatusOK, "/external-asks/picture?key=route-2&n=0": http.StatusNotFound, "/external-asks/picture?key=route-1&n=1": http.StatusNotFound, "/external-asks/picture?key=..&n=0": http.StatusNotFound} {
		response := httptest.NewRecorder()
		handler(response, httptest.NewRequest(http.MethodGet, url, nil))
		if response.Code != want {
			t.Fatalf("%s: status %d, want %d", url, response.Code, want)
		}
		if want == http.StatusOK && (response.Header().Get("Content-Type") != "image/svg+xml" || !strings.Contains(response.Header().Get("Content-Security-Policy"), "sandbox")) {
			t.Fatalf("picture headers: %v", response.Header())
		}
	}
}

func externalTestAnswer(t *testing.T, reader *Reader, home, feed string, answer SittingAnswer) {
	t.Helper()
	service := AnswerService{Reader: reader, Home: home, Command: filepath.Join(home, "no-such-command")}
	results, err := service.Send(context.Background(), true, []SittingAnswer{answer})
	if err != nil || len(results) != 1 || !results[0].Accepted {
		t.Fatalf("answer: %#v %v", results, err)
	}
	data, err := os.ReadFile(filepath.Join(feed, "answers", answer.Key+".json"))
	if err != nil {
		t.Fatal(err)
	}
	var written ExternalAnswer
	if err = json.Unmarshal(data, &written); err != nil || written.Text != "South: Sheltered." || written.Choice == nil || *written.Choice != 1 || !written.Asked.Equal(answer.Asked) {
		t.Fatalf("answer file: %s %v", data, err)
	}
	if results, _ = service.Send(context.Background(), true, []SittingAnswer{answer}); results[0].Accepted {
		t.Fatal("a closed ask took a second answer")
	}
	if err = writeExternalAnswer(feed, ExternalAnswer{Key: answer.Key}); !os.IsExist(err) {
		t.Fatalf("second answer file: %v", err)
	}
}

func TestAskTextKeepsLineBreaks(t *testing.T) {
	ask, ok := decodeLaneRecordAsk([]byte(`{"form":"discussion","key":"k","topic":"T","must_decide":["x"],"reason":"one\r\ntwo\u001b[2J","effort":"read","asked":"2026-01-01T00:00:00Z","detail":"Intro:\n- first\n- <b>second</b>"}`))
	if !ok || ask.Reason != "one\ntwo [2J" || ask.Detail != "Intro:\n- first\n- <b>second</b>" {
		t.Fatalf("reason %q detail %q", ask.Reason, ask.Detail)
	}
}

func TestLaneRecordPicturesAreDropped(t *testing.T) {
	ask, ok := decodeLaneRecordAsk([]byte(`{"form":"discussion","key":"k","topic":"T","must_decide":["x"],"reason":"r","effort":"read","asked":"2026-01-01T00:00:00Z","pictures":[{"url":"https://example.test/p.png"}]}`))
	if !ok || ask.Pictures != nil {
		t.Fatalf("lane record pictures kept: %#v", ask)
	}
}

func TestExternalAskDirectoryStaysOutsideHomes(t *testing.T) {
	home := t.TempDir()
	if err := os.MkdirAll(filepath.Join(home, "state"), 0700); err != nil {
		t.Fatal(err)
	}
	config := runtimeConfig{StateDir: t.TempDir(), External: filepath.Join(home, "data", "feed")}
	if err := config.protectHomes(home); err == nil {
		t.Fatal("feed directory inside a home accepted")
	}
}
