package main

// laneLabels gives each lane its shown name, made unique like the web board:
// lanes that share a name add their id, and a second mate's own lane adds its tag.
func laneLabels(lanes []StationLane) map[string]string {
	count := map[string]int{}
	for _, l := range lanes {
		count[l.Name]++
	}
	out := make(map[string]string, len(lanes))
	for _, l := range lanes {
		label := l.Name
		if count[l.Name] > 1 {
			label += " · " + l.ID
		}
		if l.Kind == "secondmate" {
			label += " · second mate"
		}
		out[l.ID] = label
	}
	return out
}
