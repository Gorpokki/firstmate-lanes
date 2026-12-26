package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

type Pace struct {
	New         int        `json:"new"`
	Closed      int        `json:"closed"`
	OldestAsked *time.Time `json:"oldestAsked,omitempty"`
}

type seenAsk struct {
	Asked  time.Time  `json:"asked"`
	Closed *time.Time `json:"closed,omitempty"`
}

const paceWeek = 7 * 24 * time.Hour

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

func notePace(seen map[string]seenAsk, open map[string]time.Time, external string, at time.Time) (Pace, bool) {
	changed := false
	for id, asked := range open {
		if s, ok := seen[id]; !ok || s.Closed != nil {
			seen[id] = seenAsk{Asked: asked}
			changed = true
		}
	}
	var p Pace
	week := at.Add(-paceWeek)
	for id, s := range seen {
		if _, ok := open[id]; !ok && s.Closed == nil {
			closed := externalClosedAt(external, id, s.Asked, at)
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

func (r *Reader) pace(lanes []Lane, at time.Time) (Pace, error) {
	r.paceMu.Lock()
	defer r.paceMu.Unlock()
	if r.seen == nil {
		seen, err := loadSeenAsks(r.pacePath)
		if err != nil {
			p, _ := notePace(map[string]seenAsk{}, openAsks(lanes), r.External, at)
			return p, err
		}
		r.seen = seen
	}
	p, changed := notePace(r.seen, openAsks(lanes), r.External, at)
	r.paceDirty = r.paceDirty || changed
	if r.paceDirty && r.pacePath != "" {
		if err := writePrivateJSON(r.pacePath, r.seen); err != nil {
			return p, fmt.Errorf("ask pace %s: %w", filepath.Base(r.pacePath), err)
		}
		r.paceDirty = false
	}
	return p, nil
}
