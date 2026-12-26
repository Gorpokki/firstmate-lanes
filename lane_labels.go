package main

import "strings"

func laneLabels(lanes []StationLane) map[string]string {
	count := map[string]int{}
	for _, l := range lanes {
		count[sameName(l.Name)]++
	}
	out := make(map[string]string, len(lanes))
	for _, l := range lanes {
		label := l.Name
		if count[sameName(l.Name)] > 1 {
			label += " · " + l.ID
		}
		if l.Kind == "secondmate" {
			label += " · second mate"
		}
		out[l.ID] = label
	}
	return out
}

func sameName(name string) string {
	return strings.NewReplacer(" ", "", "-", "", "_", "").Replace(strings.ToLower(name))
}
