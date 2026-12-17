package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"slices"
	"strings"
	"time"
)

// beadsReadWindow is how long one ledger read serves every board request that asks meanwhile.
const beadsReadWindow = 5 * time.Second

// readLedger returns the Beads ledger reading, running the command at most once per window.
// The lock makes the read single-flight: concurrent requests wait for it and share its result.
func (r *Reader) readLedger() (map[string]string, error) {
	r.ledgerMu.Lock()
	defer r.ledgerMu.Unlock()
	if r.ledgerAt.IsZero() || time.Since(r.ledgerAt) >= beadsReadWindow {
		r.ledgerHomes, r.ledgerErr = readBeads(r.Beads)
		r.ledgerAt = time.Now()
	}
	return r.ledgerHomes, r.ledgerErr
}

// readBeads runs the configured read-only Beads ledger command as
// `<command> list --json --brief --limit 0` and keeps only each open item's
// live state under its one exact `home:<lane>` label: working when any item
// is in progress and blocked when any is blocked, both when both are. An item with no or several
// home labels names no lane and is skipped. An empty command reads nothing.
func readBeads(command string) (map[string]string, error) {
	argv := strings.Fields(command)
	if len(argv) == 0 {
		return nil, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, argv[0], append(argv[1:], "list", "--json", "--brief", "--limit", "0")...)
	cmd.WaitDelay = time.Second
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("Beads list failed: %w: %s", err, oneLine(stderr.String()))
	}
	return beadsHomes(out)
}

func beadsHomes(data []byte) (map[string]string, error) {
	var items []struct {
		Status string   `json:"status"`
		Labels []string `json:"labels"`
	}
	if err := json.Unmarshal(data, &items); err != nil {
		return nil, fmt.Errorf("Beads list is not a JSON list: %w", err)
	}
	homes := map[string]string{}
	for _, item := range items {
		home := ""
		for _, label := range item.Labels {
			if name, ok := strings.CutPrefix(label, "home:"); ok {
				if home != "" {
					home = ""
					break
				}
				home = name
			}
		}
		if home == "" {
			continue
		}
		// A home's value holds every live state its items show, so a blocked item stays visible beside an in-progress one.
		switch item.Status {
		case "in_progress", "blocked":
			state := map[string]string{"in_progress": "working", "blocked": "blocked"}[item.Status]
			if !slices.Contains(strings.Fields(homes[home]), state) {
				homes[home] = strings.TrimSpace(homes[home] + " " + state)
			}
		}
	}
	return homes, nil
}

// admitShips picks the Shipping now set: one ship per second mate, keyed by its
// id, which is the ledger's exact home label, and one per main-home task. A
// second mate's ship state is the first of working, pr ready and blocked that its
// Beads items, its own status log or its tasks show; its tasks then ship only
// through it, so two sources never make two ships. An in-progress Beads item is
// working only with fresh evidence, a live crew or a status line inside the
// two-hour window; without it the mate reads stale and does not ship. A ledger error is reported as
// such, and the fleet's own evidence still counts.
func admitShips(fleet *Fleet, homes map[string]string, err error) {
	if err != nil {
		fleet.BeadsError = err.Error()
	}
	evidence := shipEvidence(fleet.Stations, homes)
	for i := range fleet.Stations {
		l := &fleet.Stations[i]
		switch {
		case isMate(*l):
			l.ShipState = "unknown"
			for _, state := range []string{"working", "pr ready", "blocked", "paused"} {
				if evidence[l.ID+"\x00"+state] {
					l.ShipState = state
					break
				}
			}
			if l.ShipState == "unknown" && slices.Contains(strings.Fields(homes[l.ID]), "working") {
				l.ShipState = "stale" // in progress in the ledger, with no fresh evidence
			}
			l.Shipping = shipsNow(l.ShipState)
		case l.SecondMate != "":
			l.Shipping = false // it ships through its second mate
		}
	}
}

func isMate(l StationLane) bool { return l.Kind == "secondmate" && l.Home == "main" }

// shipEvidence keys each second mate's live states as "<id>\x00<state>".
func shipEvidence(lanes []StationLane, homes map[string]string) map[string]bool {
	evidence := map[string]bool{}
	for mate, states := range homes {
		for _, state := range strings.Fields(states) {
			if state != "working" { // an in-progress item alone is not fresh: a status line or a crew must show it
				evidence[mate+"\x00"+state] = true
			}
		}
	}
	for _, l := range lanes {
		switch {
		case isMate(l) && l.logged && l.live == "working": // a working line older than two hours is not live
			evidence[l.ID+"\x00working"] = true
		case isMate(l) && l.logged && l.blocked:
			evidence[l.ID+"\x00blocked"] = true
		case !isMate(l) && l.SecondMate != "" && l.ShipState != "unknown":
			evidence[l.SecondMate+"\x00"+l.ShipState] = true
		}
	}
	return evidence
}
