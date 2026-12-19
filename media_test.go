package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// mediaTestRecord is a lane record whose ask and report show files of the lane's media folder.
const mediaTestRecord = `{"name":"Route plan","state":"needs you","now":"Waiting on the route.","start":"ASKED","history":[],
 "asks":[{"form":"choice","key":"route-1","question":"Which route?","reason":"The trip waits on it.","effort":"read","asked":"ASKED",
  "choices":[{"label":"North","effect":"Shorter."},{"label":"South","effect":"Sheltered."}],"explainer":"route-report",
  "media":[{"file":"shots/north.png","choice":0,"caption":"North"},{"file":"shots/bad.png","choice":"0"},{"file":"shots/old.png","side":"before"},{"file":"shots/new.png","side":"after"},
   {"file":"clip.webm"},{"file":"mock/index.html","caption":"Clickable mock"},{"file":"mock/index.html","side":"after"},
   {"file":"../outside.png"},{"file":"/abs.png"},{"file":"notes.md"},{"file":"shots/north.png","choice":5},{"file":"clip.webm","choice":0}]}],
 "reports":[{"key":"route-report","title":"Route survey","summary":"Both routes, walked.\n- North is short","at":"ASKED","media":[{"file":"shots/new.png"},{"file":"./shots/report.png"},{"file":"shots/link.png"}]},
  {"key":"no-title","summary":"x","at":"ASKED"}]}`

func mediaTestHome(t *testing.T, asked time.Time) (home, media string) {
	t.Helper()
	root := t.TempDir()
	home, mate := filepath.Join(root, "home"), filepath.Join(root, "mate")
	media = filepath.Join(home, "data", "route")
	for _, dir := range []string{filepath.Join(home, "state"), filepath.Join(mate, "state"), filepath.Join(mate, "data", "route"), filepath.Join(media, "shots"), filepath.Join(media, "mock")} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	record := strings.ReplaceAll(mediaTestRecord, "ASKED", asked.Format(time.RFC3339))
	files := map[string]string{
		filepath.Join(home, "data", "secondmates.md"):     "- mate - A synthetic second mate. (home: ../mate)\n",
		filepath.Join(home, "state", "route.lane.json"):   record,
		filepath.Join(mate, "state", "route.lane.json"):   record,
		filepath.Join(media, "shots", "north.png"):        "png",
		filepath.Join(media, "shots", "old.png"):          "png",
		filepath.Join(media, "shots", "new.png"):          "png",
		filepath.Join(media, "shots", "unnamed.png"):      "png",
		filepath.Join(media, "shots", "report.png"):       "png",
		filepath.Join(media, "clip.webm"):                 "webm",
		filepath.Join(media, "mock", "index.html"):        "<p>mock</p>",
		filepath.Join(mate, "data", "route", "clip.webm"): "mate webm",
		filepath.Join(root, "outside.png"):                "secret",
	}
	for path, body := range files {
		if err := os.WriteFile(path, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(filepath.Join(root, "outside.png"), filepath.Join(media, "shots", "link.png")); err != nil {
		t.Fatal(err)
	}
	return home, media
}

func TestLaneRecordMediaAndReports(t *testing.T) {
	asked := time.Now().UTC().Truncate(time.Second)
	home, _ := mediaTestHome(t, asked)
	fleet, err := readFleet(NewReader(), home, nil)
	if err != nil {
		t.Fatal(err)
	}
	lane := externalTestLane(fleet, "route")
	if len(lane.Asks) != 1 || len(lane.Reports) != 1 {
		t.Fatalf("lane: %#v", lane)
	}
	ask, report := lane.Asks[0], lane.Reports[0]
	kinds := []string{}
	for _, m := range ask.Media {
		kinds = append(kinds, m.Kind+":"+m.File)
	}
	if got := strings.Join(kinds, " "); got != "picture:shots/north.png picture:shots/old.png picture:shots/new.png video:clip.webm page:mock/index.html" {
		t.Fatalf("kept media: %s", got)
	}
	if ask.Media[0].URL != "/lane-media/route/shots/north.png" || *ask.Media[0].Choice != 0 || ask.Media[1].Side != "before" {
		t.Fatalf("media fields: %#v", ask.Media[0])
	}
	if ask.Explainer != "route-report" || report.Title != "Route survey" || report.Summary != "Both routes, walked.\n- North is short" || report.Read {
		t.Fatalf("report: %#v explainer=%q", report, ask.Explainer)
	}
	if mate := externalTestLane(fleet, "mate/route"); len(mate.Asks) != 1 || mate.Asks[0].Media[3].URL != "/lane-media/mate%2Froute/clip.webm" {
		t.Fatalf("second mate media: %#v", mate.Asks)
	}
}

func TestLaneRecordExplainerNeedsReport(t *testing.T) {
	record, _, err := ParseLaneRecord([]byte(`{"name":"n","state":"working","now":"n","start":"2026-01-01T00:00:00Z","history":[],
 "asks":[{"form":"discussion","key":"k","topic":"T","must_decide":["x"],"reason":"r","effort":"read","asked":"2026-01-01T00:00:00Z","explainer":"missing","media":"not a list"}]}`))
	if err != nil || len(record.Asks) != 1 || record.Asks[0].Explainer != "" || record.Asks[0].Media != nil {
		t.Fatalf("record: %#v %v", record, err)
	}
}

func TestLaneMediaServesOnlyNamedFiles(t *testing.T) {
	asked := time.Now().UTC().Truncate(time.Second)
	home, _ := mediaTestHome(t, asked)
	handler, err := boardHandler(home, runtimeConfig{}, NewReader(), nil, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	for path, want := range map[string]int{
		"/lane-media/route/shots/north.png":    http.StatusOK,
		"/lane-media/route/shots/report.png":   http.StatusOK, // named as ./shots/report.png, which the record cleans
		"/lane-media/route/clip.webm":          http.StatusOK,
		"/lane-media/route/mock/index.html":    http.StatusOK,
		"/lane-media/mate%2Froute/clip.webm":   http.StatusOK,
		"/lane-media/route/shots/unnamed.png":  http.StatusNotFound,          // in the folder, but no record names it
		"/lane-media/route/shots/link.png":     http.StatusNotFound,          // named, but its link leaves the folder
		"/lane-media/route/../outside.png":     http.StatusTemporaryRedirect, // the router cleans it to a path outside the route
		"/lane-media/route/%2E%2E/outside.png": http.StatusNotFound,
		"/lane-media/other/clip.webm":          http.StatusNotFound,
	} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, localRequest(http.MethodGet, path, nil))
		if response.Code != want {
			t.Errorf("%s: %d, want %d", path, response.Code, want)
			continue
		}
		if want == http.StatusOK && (response.Header().Get("X-Content-Type-Options") != "nosniff" || !strings.Contains(response.Header().Get("Content-Security-Policy"), "sandbox")) {
			t.Errorf("%s headers: %v", path, response.Header())
		}
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, localRequest(http.MethodGet, "/lane-media/route/mock/index.html", nil))
	if csp := response.Header().Get("Content-Security-Policy"); !strings.Contains(csp, "connect-src 'none'") || !strings.HasPrefix(response.Header().Get("Content-Type"), "text/html") || response.Body.String() != "<p>mock</p>" {
		t.Fatalf("page: %v %q", response.Header(), response.Body.String())
	}
}

func TestReportReadPersistsUntilRewritten(t *testing.T) {
	asked := time.Now().UTC().Truncate(time.Second)
	home, _ := mediaTestHome(t, asked)
	state := t.TempDir()
	reader := func() *Reader {
		r := NewReader()
		r.receiptPath, r.readPath = filepath.Join(state, "accepted-asks.json"), filepath.Join(state, "read-reports.json")
		return r
	}
	handler, err := boardHandler(home, runtimeConfig{}, reader(), nil, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	post := func(body, action string) int {
		request := localRequest(http.MethodPost, "/reports/read", strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("X-Fleet-Action", action)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		return response.Code
	}
	stamp := asked.Format(time.RFC3339)
	if code := post(`{"lane":"route","key":"route-report","at":"`+stamp+`"}`, ""); code != http.StatusBadRequest {
		t.Fatalf("read without the action header: %d", code)
	}
	if code := post(`{"lane":"route","key":"nope","at":"`+stamp+`"}`, "read"); code != http.StatusBadRequest {
		t.Fatalf("unknown report: %d", code)
	}
	if code := post(`{"lane":"route","key":"route-report","at":"`+stamp+`"}`, "read"); code != http.StatusNoContent {
		t.Fatalf("mark read: %d", code)
	}
	read := func() bool {
		fleet, err := readFleet(reader(), home, nil) // a new reader: the receipt is on disk
		if err != nil {
			t.Fatal(err)
		}
		return externalTestLane(fleet, "route").Reports[0].Read && !externalTestLane(fleet, "mate/route").Reports[0].Read
	}
	if !read() {
		t.Fatal("read receipt not kept")
	}
	path := filepath.Join(home, "state", "route.lane.json")
	data, _ := os.ReadFile(path)
	rewritten := strings.Replace(string(data), `"at":"`+stamp+`"`, `"at":"`+asked.Add(time.Minute).Format(time.RFC3339)+`"`, 1)
	if err = os.WriteFile(path, []byte(rewritten), 0600); err != nil {
		t.Fatal(err)
	}
	if read() {
		t.Fatal("a rewritten report stayed read")
	}
}

// localRequest is a request to the board on this machine, which the host guard lets in.
func localRequest(method, target string, body io.Reader) *http.Request {
	request := httptest.NewRequest(method, target, body)
	request.Host = "127.0.0.1"
	return request
}
