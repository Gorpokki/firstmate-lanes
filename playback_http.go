package main

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
)

// mountPlaybackRoutes serves the playback page and its recordings (docs/playback-recordings.md). Without --recordings the
// checked-in synthetic samples (web/recordings) are served by the site file server; with it, the files of that directory
// replace them, and recordings/index.json lists its *.json files.
func mountPlaybackRoutes(mux *http.ServeMux, config runtimeConfig) {
	mux.HandleFunc("GET /playback", indexPage)
	if config.Recordings == "" {
		return
	}
	mux.HandleFunc("GET /recordings/{file...}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		name := r.PathValue("file")
		if name != "index.json" {
			if !isRecordingFile(name) {
				http.NotFound(w, r)
				return
			}
			f, err := os.Open(filepath.Join(config.Recordings, filepath.FromSlash(name)))
			if err != nil {
				http.NotFound(w, r)
				return
			}
			defer f.Close()
			info, err := f.Stat()
			if err != nil || !info.Mode().IsRegular() {
				http.NotFound(w, r)
				return
			}
			http.ServeContent(w, r, name, info.ModTime(), f)
			return
		}
		names, err := filepath.Glob(filepath.Join(config.Recordings, "*.json"))
		if err != nil {
			http.Error(w, "cannot list recordings", http.StatusInternalServerError)
			return
		}
		list := []string{}
		for _, name := range names {
			if base := filepath.Base(name); base != "index.json" && !strings.HasPrefix(base, ".") {
				list = append(list, base)
			}
		}
		sort.Strings(list)
		writeJSON(w, map[string][]string{"recordings": list})
	})
}

// isRecordingFile: a recording is <name>.json, or graphs/<name>.json for its graph; no dot-prefixed names.
func isRecordingFile(name string) bool {
	dir, base := path.Split(name)
	return (dir == "" || dir == "graphs/") && strings.HasSuffix(base, ".json") && !strings.HasPrefix(base, ".")
}

func indexPage(w http.ResponseWriter, r *http.Request) {
	data, err := webFiles.ReadFile("web/index.html")
	if err != nil {
		http.Error(w, "page unavailable", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write(data)
}
