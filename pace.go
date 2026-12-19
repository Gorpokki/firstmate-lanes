package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// Pace is the board's pace line: the asks asked in the last seven days, the asks that left the board in
// them, and when the oldest open ask was asked. It counts every open ask, also the ones hidden for age.
type Pace struct {
	New         int        `json:"new"`
	Closed      int        `json:"closed"`
	OldestAsked *time.Time `json:"oldestAsked,omitempty"` // absent when no ask is open
}

// seenAsk is one ask the board has seen open; Closed is the first reading it was gone from.
type seenAsk struct {
	Asked  time.Time  `json:"asked"`
	Closed *time.Time `json:"closed,omitempty"`
}

const paceWeek = 7 * 24 * time.Hour

// openAsks keys every open ask by its lane, key and asked time: an ask asked again is a new ask.
func openAsks(lanes []Lane) map[string]time.Time {
	open := map[string]time.Time{}
	for _, l := range lanes {
		if l.Record == nil {
			continue
		}
		for _, a := range l.Record.Asks {
			if !a.Asked.IsZero() {
				open[l.ID+"\x00"+a.Key+"\x00"+a.Asked.UTC().Format(time.RFC3339Nano)] = a.Asked
			}
		}
	}
	return open
}

// notePace folds one reading into the seen log and counts the pace at time at.
// ponytail: an ask is closed at the first reading it is gone from, so an ask closed while no board
// reads counts at the next reading; record a close time in the lane record if that ever matters.
func notePace(seen map[string]seenAsk, open map[string]time.Time, at time.Time) (Pace, bool) {
	changed := false
	for id, asked := range open {
		if s, ok := seen[id]; !ok || s.Closed != nil {
			seen[id] = seenAsk{Asked: asked} // first seen, or open again after a reading that missed it
			changed = true
		}
	}
	var p Pace
	week := at.Add(-paceWeek)
	for id, s := range seen {
		if _, ok := open[id]; !ok && s.Closed == nil {
			closed := at
			s.Closed = &closed
			seen[id] = s
			changed = true
		}
		if s.Closed != nil && s.Closed.Before(week) {
			delete(seen, id)
			changed = true
			continue
		}
		if !s.Asked.Before(week) {
			p.New++
		}
		if s.Closed != nil {
			p.Closed++
		} else if p.OldestAsked == nil || s.Asked.Before(*p.OldestAsked) {
			asked := s.Asked
			p.OldestAsked = &asked
		}
	}
	return p, changed
}

// loadSeenAsks reads the seen log at path; a missing log is empty and a damaged one restarts the count rather than stopping the board.
func loadSeenAsks(path string) (map[string]seenAsk, error) {
	seen := map[string]seenAsk{}
	if path == "" {
		return seen, nil
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return seen, nil
	}
	if err != nil {
		return nil, fmt.Errorf("ask pace %s: %w", filepath.Base(path), err)
	}
	if json.Unmarshal(data, &seen) != nil || seen == nil {
		return map[string]seenAsk{}, nil
	}
	return seen, nil
}

// pace counts the pace line for one reading and keeps the seen log in the dashboard's state folder.
// A log that cannot be read leaves this reading counted from memory and is read again next time; a log that
// cannot be written is written again on the next reading.
func (r *Reader) pace(lanes []Lane, at time.Time) (Pace, error) {
	r.paceMu.Lock()
	defer r.paceMu.Unlock()
	if r.seen == nil {
		seen, err := loadSeenAsks(r.pacePath)
		if err != nil {
			p, _ := notePace(map[string]seenAsk{}, openAsks(lanes), at)
			return p, err
		}
		r.seen = seen
	}
	p, changed := notePace(r.seen, openAsks(lanes), at)
	r.paceDirty = r.paceDirty || changed
	if r.paceDirty && r.pacePath != "" {
		if err := writePrivateJSON(r.pacePath, r.seen); err != nil {
			return p, fmt.Errorf("ask pace %s: %w", filepath.Base(r.pacePath), err)
		}
		r.paceDirty = false
	}
	return p, nil
}
