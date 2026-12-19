package main

// Card media and lane reports (ADR 0009). A lane record names files by paths relative to the lane's
// media folder, <home>/data/<lane id>/. The board serves a file only from inside that folder, only while
// the record still names it, and only when its type is a picture, a video or a page.

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// AskMedia is one picture, video or page that an ask or a report shows.
type AskMedia struct {
	File    string `json:"file"`
	Caption string `json:"caption,omitempty"`
	Choice  *int   `json:"choice,omitempty"` // the choice this picture shows; absent for the whole ask
	Side    string `json:"side,omitempty"`   // "before" or "after": the two halves of one comparison
	Kind    string `json:"kind,omitempty"`   // picture, video or page, from the file's type
	URL     string `json:"url,omitempty"`    // the board's route to the file; set when the lane has a media folder
}

// LaneReport is one finished-work report or explainer on a lane's reports shelf.
type LaneReport struct {
	Key     string      `json:"key"`
	Title   string      `json:"title"`
	Summary string      `json:"summary"`
	At      time.Time   `json:"at"`
	Media   []AskMedia  `json:"media,omitempty"`
	Diagram *AskDiagram `json:"diagram,omitempty"`
	Read    bool        `json:"read"` // set by the board: the user marked this version of the report read
}

const (
	maxMedia   = 8
	maxReports = 20
)

var (
	mediaKinds = map[string]string{".png": "picture", ".jpg": "picture", ".jpeg": "picture", ".gif": "picture", ".webp": "picture", ".svg": "picture", ".mp4": "video", ".webm": "video", ".html": "page", ".htm": "page"}
	mediaTypes = map[string]string{".mp4": "video/mp4", ".webm": "video/webm", ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8"}
)

// parseMedia reads a media list. A malformed item is dropped and the rest are kept; the list never drops its ask.
func parseMedia(raw json.RawMessage, choices int) []AskMedia {
	var items []json.RawMessage
	if len(raw) == 0 || json.Unmarshal(raw, &items) != nil {
		return nil
	}
	var out []AskMedia
	for _, rawItem := range items {
		if item, ok := parseMediaItem(rawItem, choices); ok && len(out) < maxMedia {
			out = append(out, item)
		}
	}
	return out
}

// parseMediaItem reads one media item; ok is false for a malformed item.
func parseMediaItem(raw json.RawMessage, choices int) (item AskMedia, ok bool) {
	if json.Unmarshal(raw, &item) != nil {
		return item, false
	}
	item.File, item.Caption, item.URL = path.Clean(filepath.ToSlash(strings.TrimSpace(item.File))), clean(item.Caption), ""
	item.Kind = mediaKinds[strings.ToLower(filepath.Ext(item.File))]
	if item.Kind == "" || !filepath.IsLocal(item.File) || strings.ContainsAny(item.File, "\\?#") {
		return item, false
	}
	badChoice := item.Choice != nil && (*item.Choice < 0 || *item.Choice >= choices || item.Kind != "picture")
	badSide := item.Side != "" && ((item.Side != "before" && item.Side != "after") || item.Kind == "page")
	return item, !badChoice && !badSide
}

// parseReports reads a record's reports. A malformed report, or one past the limit, is left out.
func parseReports(raws []json.RawMessage) []LaneReport {
	var out []LaneReport
	for _, raw := range raws {
		var report LaneReport
		input := struct {
			*LaneReport
			Media   json.RawMessage `json:"media"`
			Diagram json.RawMessage `json:"diagram"`
		}{LaneReport: &report}
		if json.Unmarshal(raw, &input) != nil || len(out) == maxReports {
			continue
		}
		report.Title, report.Summary, report.Read = clean(report.Title), cleanLines(report.Summary), false
		report.Media, report.Diagram = parseMedia(input.Media, 0), parseAskDiagram(input.Diagram, 0)
		if !slugRe.MatchString(report.Key) || strings.TrimSpace(report.Title) == "" || strings.TrimSpace(report.Summary) == "" || report.At.IsZero() || slices.ContainsFunc(out, func(r LaneReport) bool { return r.Key == report.Key }) {
			continue
		}
		out = append(out, report)
	}
	return out
}

// mediaURLs gives each item its route on the board; a lane with no media folder shows none.
func mediaURLs(items []AskMedia, lane string, folder bool) []AskMedia {
	if !folder || len(items) == 0 {
		return nil
	}
	out := slices.Clone(items)
	for i := range out {
		parts := strings.Split(out[i].File, "/")
		for j := range parts {
			parts[j] = url.PathEscape(parts[j])
		}
		out[i].URL = "/lane-media/" + url.PathEscape(lane) + "/" + strings.Join(parts, "/")
	}
	return out
}

// shelfReports is the lane's reports shelf, each report with the routes of its media.
func shelfReports(l Lane) []LaneReport {
	var out []LaneReport
	for _, report := range l.Record.Reports {
		report.Media = mediaURLs(report.Media, l.ID, l.MediaDir != "")
		out = append(out, report)
	}
	return out
}

// names reports whether the lane's record still shows file.
func (l Lane) names(file string) bool {
	if l.Record == nil {
		return false
	}
	shows := func(items []AskMedia) bool {
		return slices.ContainsFunc(items, func(m AskMedia) bool { return m.File == file })
	}
	return slices.ContainsFunc(l.Record.Asks, func(a LaneRecordAsk) bool { return shows(a.Media) }) ||
		slices.ContainsFunc(l.Record.Reports, func(r LaneReport) bool { return shows(r.Media) })
}

// mediaCSP keeps a served file from reaching anything: a picture or video runs nothing, and a page runs only
// its own inline script, in a sandbox, with no network, no form and no other origin.
func mediaCSP(kind string) string {
	if kind == "page" {
		return "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; media-src 'self'; font-src data:; connect-src 'none'; form-action 'none'; frame-ancestors 'self'"
	}
	return "default-src 'none'; style-src 'unsafe-inline'; sandbox"
}

// laneMediaHandler serves one file that a lane record names, from inside that lane's media folder only.
func laneMediaHandler(reader *Reader, home string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		path, err := laneMediaPath(reader, home, r.PathValue("lane"), r.PathValue("file"))
		if err != nil {
			http.NotFound(w, r)
			return
		}
		file, err := os.Open(path)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil {
			http.NotFound(w, r)
			return
		}
		ext := strings.ToLower(filepath.Ext(path))
		w.Header().Set("Content-Type", first(mediaTypes[ext], pictureTypes[ext]))
		w.Header().Set("Content-Security-Policy", mediaCSP(mediaKinds[ext]))
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		http.ServeContent(w, r, "", info.ModTime(), file) // ServeContent, not ServeFile: a page named index.html is not redirected
	}
}

func laneMediaPath(reader *Reader, home, laneID, file string) (string, error) {
	lanes, err := reader.LoadFleet(home)
	if err != nil {
		return "", err
	}
	i := slices.IndexFunc(lanes, func(l Lane) bool { return l.ID == laneID && l.MediaDir != "" })
	if i < 0 || !lanes[i].names(file) {
		return "", errors.New("not a file of this lane")
	}
	root, err := filepath.EvalSymlinks(lanes[i].MediaDir)
	if err != nil {
		return "", err
	}
	return containedFile(root, filepath.Join(root, filepath.FromSlash(file)))
}

// markReports sets each report's read flag from the board's read receipts. A report the crew rewrites
// with a new time comes back unread.
func (r *Reader) markReports(lanes []Lane) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, lane := range lanes {
		if lane.Record == nil {
			continue
		}
		for i := range lane.Record.Reports {
			report := &lane.Record.Reports[i]
			at, ok := r.reads[receiptID(lane.OwnerDir, lane.ID, report.Key)]
			report.Read = ok && at.Equal(report.At)
		}
	}
}

// markReportRead keeps the read receipt for one report that the lane still shows.
func (r *Reader) markReportRead(home, laneID, key string, at time.Time) error {
	lanes, err := r.LoadFleet(home)
	if err != nil {
		return err
	}
	i := slices.IndexFunc(lanes, func(l Lane) bool { return l.ID == laneID && l.Record != nil })
	if i < 0 || !slices.ContainsFunc(lanes[i].Record.Reports, func(rp LaneReport) bool { return rp.Key == key && rp.At.Equal(at) }) {
		return errors.New("no such report")
	}
	if r.readPath == "" {
		return errors.New("no state folder for read reports")
	}
	reads, err := storeReceipt(r.readPath, receiptID(lanes[i].OwnerDir, laneID, key), at)
	if err != nil {
		return err
	}
	r.mu.Lock()
	r.reads = reads
	r.mu.Unlock()
	return nil
}

func reportReadHandler(reader *Reader, home string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Fleet-Action") != "read" || !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
			http.Error(w, "explicit JSON read action required", http.StatusBadRequest)
			return
		}
		var request struct {
			Lane string    `json:"lane"`
			Key  string    `json:"key"`
			At   time.Time `json:"at"`
		}
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10))
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&request); err != nil {
			http.Error(w, "invalid report", http.StatusBadRequest)
			return
		}
		if err := reader.markReportRead(home, request.Lane, request.Key, request.At); err != nil {
			http.Error(w, "cannot mark the report read: "+err.Error(), http.StatusBadRequest)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
