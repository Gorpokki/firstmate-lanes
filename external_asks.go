package main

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

type AskPicture struct {
	URL     string `json:"url"`
	Caption string `json:"caption,omitempty"`
}

type externalAskFile struct {
	Lane     string `json:"lane"`
	Pictures []struct {
		File    string `json:"file"`
		Caption string `json:"caption"`
	} `json:"pictures"`
}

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

func externalClosedAt(dir, id string, asked, reading time.Time) time.Time {
	part := strings.Split(id, "\x00")
	if dir == "" || len(part) != 3 || !strings.HasPrefix(part[0], "external/") || !nativeTaskKey(part[1]) {
		return reading
	}
	var answer ExternalAnswer
	data, err := os.ReadFile(filepath.Join(dir, "answers", part[1]+".json"))
	if err != nil || json.Unmarshal(data, &answer) != nil || answer.Key != part[1] || !answer.Asked.IsZero() && !answer.Asked.Equal(asked) {
		return reading
	}
	if answer.AnsweredAt.Before(asked) || answer.AnsweredAt.After(reading) {
		return reading
	}
	return answer.AnsweredAt
}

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
	return os.Link(temporary.Name(), filepath.Join(answers, answer.Key+".json"))
}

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
