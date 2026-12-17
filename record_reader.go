package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
)

func loadLaneRecord(home, id string, lane *Lane) error {
	name := id + ".lane.json"
	data, err := os.ReadFile(filepath.Join(home, "state", name))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("read lane record %s: %w", name, err)
	}
	record, invalid, err := ParseLaneRecord(data)
	if err != nil {
		return fmt.Errorf("invalid lane record %s: %w", name, err)
	}
	applyLaneRecord(lane, &record, invalid)
	return nil
}

func applyLaneRecord(lane *Lane, record *LaneRecord, invalid int) {
	lane.Record = record
	lane.InvalidAsks = invalid
	lane.HadRecordAsks = len(record.Asks) > 0
	lane.Title = record.Name
	lane.State = record.State
	lane.UpdatedAt = record.Start
	lane.Events = nil
	// The status-file decisions stay beside the record, so their text can show. A decision that
	// carries a record ask's key is that ask, and the record already counts it.
	lane.Decisions = slices.DeleteFunc(lane.Decisions, func(d Decision) bool {
		return slices.ContainsFunc(record.Asks, func(a LaneRecordAsk) bool { return a.Key == d.Key })
	})
	for _, change := range record.History {
		lane.Events = append(lane.Events, Event{Verb: change.State, At: change.At, Text: change.Text})
		if change.At.After(lane.UpdatedAt) {
			lane.UpdatedAt = change.At
		}
	}
}
