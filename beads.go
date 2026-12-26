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

const beadsReadWindow = 5 * time.Second

func (r *Reader) readLedger() (map[string]string, error) {
	r.ledgerMu.Lock()
	defer r.ledgerMu.Unlock()
	if r.ledgerAt.IsZero() || time.Since(r.ledgerAt) >= beadsReadWindow {
		r.ledgerHomes, r.ledgerErr = readBeads(r.Beads)
		r.ledgerAt = time.Now()
	}
	return r.ledgerHomes, r.ledgerErr
}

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
				l.ShipState = "stale"
			}
			l.Shipping = shipsNow(l.ShipState)
		case l.SecondMate != "":
			l.Shipping = false
		}
	}
}

func isMate(l StationLane) bool { return l.Kind == "secondmate" && l.Home == "main" }

func shipEvidence(lanes []StationLane, homes map[string]string) map[string]bool {
	evidence := map[string]bool{}
	for mate, states := range homes {
		for _, state := range strings.Fields(states) {
			if state != "working" {
				evidence[mate+"\x00"+state] = true
			}
		}
	}
	for _, l := range lanes {
		switch {
		case isMate(l) && l.logged && l.live == "working":
			evidence[l.ID+"\x00working"] = true
		case isMate(l) && l.logged && l.blocked:
			evidence[l.ID+"\x00blocked"] = true
		case !isMate(l) && l.SecondMate != "" && l.ShipState != "unknown":
			evidence[l.SecondMate+"\x00"+l.ShipState] = true
		}
	}
	return evidence
}
