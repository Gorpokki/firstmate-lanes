package main

import (
	"net/http"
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
	files := http.FileServer(http.Dir(config.Recordings))
	mux.HandleFunc("GET /recordings/{file...}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.PathValue("file") != "index.json" {
			http.StripPrefix("/recordings", files).ServeHTTP(w, r)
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

func indexPage(w http.ResponseWriter, r *http.Request) {
	data, err := webFiles.ReadFile("web/index.html")
	if err != nil {
		http.Error(w, "page unavailable", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write(data)
}
