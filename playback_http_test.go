package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func playbackHandler(t *testing.T, recordings string) http.Handler {
	t.Helper()
	home := t.TempDir()
	reader := NewReader()
	handler, err := boardHandler(home, runtimeConfig{Recordings: recordings}, reader, newLastLook(filepath.Join(t.TempDir(), "last-look.json")), &AnswerService{Reader: reader, Home: home}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return handler
}

func get(h http.Handler, path string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "http://127.0.0.1"+path, nil))
	return rec
}

func TestPlaybackServesPageAndBuiltInSamples(t *testing.T) {
	h := playbackHandler(t, "")
	if rec := get(h, "/playback"); rec.Code != 200 || !strings.Contains(rec.Body.String(), `id="root"`) {
		t.Fatalf("playback page: %d", rec.Code)
	}
	var index struct{ Recordings []string }
	if err := json.Unmarshal(get(h, "/recordings/index.json").Body.Bytes(), &index); err != nil || len(index.Recordings) < 3 {
		t.Fatalf("built-in index: %v %v", index, err)
	}
	for _, name := range index.Recordings {
		if rec := get(h, "/recordings/"+name); rec.Code != 200 {
			t.Errorf("sample %s: %d", name, rec.Code)
		}
	}
}

func TestPlaybackRecordingsFlagReplacesSamples(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "mine.json"), []byte(`{"lane":{"name":"mine"},"runs":[]}`), 0o644)
	os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("not a recording"), 0o644)
	os.WriteFile(filepath.Join(dir, ".hidden.json"), []byte(`{"secret":true}`), 0o644)
	os.Mkdir(filepath.Join(dir, "graphs"), 0o755)
	os.WriteFile(filepath.Join(dir, "graphs", "g.json"), []byte(`{"root":{}}`), 0o644)
	h := playbackHandler(t, dir)
	var index struct{ Recordings []string }
	json.Unmarshal(get(h, "/recordings/index.json").Body.Bytes(), &index)
	if len(index.Recordings) != 1 || index.Recordings[0] != "mine.json" {
		t.Fatalf("index lists %v", index.Recordings)
	}
	if rec := get(h, "/recordings/mine.json"); rec.Code != 200 || !strings.Contains(rec.Body.String(), "mine") {
		t.Fatalf("own recording: %d", rec.Code)
	}
	if rec := get(h, "/recordings/clean-lane.json"); rec.Code != 404 {
		t.Fatalf("a built-in sample leaked through --recordings: %d", rec.Code)
	}
	if rec := get(h, "/recordings/graphs/g.json"); rec.Code != 200 {
		t.Fatalf("a graph in DIR/graphs: %d", rec.Code)
	}
	for _, p := range []string{"/recordings/", "/recordings/notes.txt", "/recordings/.hidden.json", "/recordings/graphs/", "/recordings/graphs/notes.txt"} {
		if rec := get(h, p); rec.Code != 404 {
			t.Errorf("%s served through --recordings: %d", p, rec.Code)
		}
	}
}

func TestAskCardsServesThePage(t *testing.T) {
	if rec := get(playbackHandler(t, ""), "/ask-cards"); rec.Code != 200 || !strings.Contains(rec.Body.String(), `id="root"`) {
		t.Fatalf("ask cards page: %d", rec.Code)
	}
}
