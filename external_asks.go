package main

// External asks: questions that another tool keeps, mirrored onto the board through a directory.
// The other tool writes one ask record per question in <dir>/asks/<key>.json. The board shows each
// record whose <dir>/answers/<key>.json does not exist, and writes that answer file when the
// question is answered here. Either side can write the answer file, so an answer from either side
// closes the question on both.

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// AskPicture is one picture an external ask shows. URL is the board's own route to the file.
type AskPicture struct {
	URL     string `json:"url"`
	Caption string `json:"caption,omitempty"`
}

// externalAskFile is the part of an ask record that a lane record ask does not have.
type externalAskFile struct {
	Lane     string `json:"lane"`
	Pictures []struct {
		File    string `json:"file"`
		Caption string `json:"caption"`
	} `json:"pictures"`
}

// ExternalAnswer is the answer file the board writes.
type ExternalAnswer struct {
	Key        string    `json:"key"`
	Kind       string    `json:"kind"`
	Choice     *int      `json:"choice,omitempty"`
	Text       string    `json:"text"`
	Asked      time.Time `json:"asked"`
	AnsweredAt time.Time `json:"answered_at"`
}

const maxAskPictures = 8

var (
	pictureTypes = map[string]string{".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml"}
	laneSlugRe   = regexp.MustCompile(`[^a-z0-9]+`)
)

// readExternalAsk reads one open ask record and the files of its pictures, relative to dir.
func readExternalAsk(dir, key string) (LaneRecordAsk, string, []string, error) {
	data, err := os.ReadFile(filepath.Join(dir, "asks", key+".json"))
	if err != nil {
		return LaneRecordAsk{}, "", nil, err
	}
	var extra externalAskFile
	if err = json.Unmarshal(data, &extra); err != nil {
		return LaneRecordAsk{}, "", nil, err
	}
	extra.Lane = strings.TrimSpace(clean(extra.Lane))
	ask, ok := decodeLaneRecordAsk(data)
	if !ok || ask.Key != key || extra.Lane == "" || len(extra.Lane) > 80 || len(extra.Pictures) > maxAskPictures {
		return ask, extra.Lane, nil, errors.New("invalid ask record")
	}
	files := make([]string, 0, len(extra.Pictures))
	for i, picture := range extra.Pictures {
		if pictureTypes[strings.ToLower(filepath.Ext(picture.File))] == "" || filepath.IsAbs(picture.File) {
			return ask, extra.Lane, nil, errors.New("invalid ask picture")
		}
		files = append(files, picture.File)
		ask.Pictures = append(ask.Pictures, AskPicture{URL: "/external-asks/picture?key=" + key + "&n=" + strconv.Itoa(i), Caption: clean(picture.Caption)})
	}
	return ask, extra.Lane, files, nil
}

func externalAnswered(dir, key string) bool {
	_, err := os.Lstat(filepath.Join(dir, "answers", key+".json"))
	return err == nil
}

// LoadExternalAsks reads every open ask in dir into one lane per lane ID. Lane names that give the same
// ID share one lane, titled by the first name read. A record that cannot be read is left out; when its
// lane name can be read it is counted on that lane. An empty dir reads none.
func LoadExternalAsks(dir string) ([]Lane, error) {
	if dir == "" {
		return nil, nil
	}
	entries, err := os.ReadDir(filepath.Join(dir, "asks"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("external asks: %w", err)
	}
	byID := map[string]*Lane{}
	var order []string
	for _, entry := range entries {
		key, ok := strings.CutSuffix(entry.Name(), ".json")
		if !ok || entry.IsDir() || !nativeTaskKey(key) || externalAnswered(dir, key) {
			continue
		}
		ask, name, _, err := readExternalAsk(dir, key)
		if name == "" {
			continue
		}
		id := externalLaneID(name)
		lane := byID[id]
		if lane == nil {
			lane = externalLane(dir, name)
			byID[id] = lane
			order = append(order, id)
		}
		if err != nil {
			lane.InvalidAsks++
			continue
		}
		lane.Record.Asks = append(lane.Record.Asks, ask)
		if lane.Record.Start.IsZero() || ask.Asked.Before(lane.Record.Start) {
			lane.Record.Start = ask.Asked
		}
	}
	lanes := make([]Lane, 0, len(order))
	for _, id := range order {
		lane := byID[id]
		lane.Title, lane.State, lane.UpdatedAt = lane.Record.Name, "needs you", lane.Record.Start
		lane.HadRecordAsks = len(lane.Record.Asks) > 0
		lanes = append(lanes, *lane)
	}
	return lanes, nil
}

func externalLaneID(name string) string {
	return "external/" + first(strings.Trim(laneSlugRe.ReplaceAllString(strings.ToLower(name), "-"), "-"), "lane")
}

func externalLane(dir, name string) *Lane {
	return &Lane{ID: externalLaneID(name), Kind: "external", Home: "external", External: dir, Logged: true, Record: &LaneRecord{Name: name, State: "needs you", Now: "Questions from an outside ask feed."}}
}

// writeExternalAnswer writes the answer file once. A second answer to the same key is refused.
func writeExternalAnswer(dir string, answer ExternalAnswer) error {
	answers := filepath.Join(dir, "answers")
	if err := os.MkdirAll(answers, 0700); err != nil {
		return err
	}
	data, err := json.Marshal(answer)
	if err != nil {
		return err
	}
	temporary, err := os.CreateTemp(answers, ".answer-*")
	if err != nil {
		return err
	}
	defer os.Remove(temporary.Name())
	if _, err = temporary.Write(append(data, '\n')); err != nil {
		temporary.Close()
		return err
	}
	if err = temporary.Close(); err != nil {
		return err
	}
	// A link, unlike a rename, fails when the answer file already exists.
	return os.Link(temporary.Name(), filepath.Join(answers, answer.Key+".json"))
}

// externalPictureHandler serves one picture of an open external ask, from inside the feed directory only.
func externalPictureHandler(dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key := r.URL.Query().Get("key")
		n, err := strconv.Atoi(r.URL.Query().Get("n"))
		if dir == "" || err != nil || !nativeTaskKey(key) || externalAnswered(dir, key) {
			http.NotFound(w, r)
			return
		}
		_, _, files, err := readExternalAsk(dir, key)
		if err != nil || n < 0 || n >= len(files) {
			http.NotFound(w, r)
			return
		}
		root, err := filepath.EvalSymlinks(dir)
		if err == nil {
			var path string
			if path, err = containedFile(root, filepath.Join(root, files[n])); err == nil {
				w.Header().Set("Content-Type", pictureTypes[strings.ToLower(filepath.Ext(path))])
				w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
				w.Header().Set("X-Content-Type-Options", "nosniff")
				w.Header().Set("Cache-Control", "no-store")
				http.ServeFile(w, r, path)
				return
			}
		}
		http.NotFound(w, r)
	}
}
