package main

// laneLabels gives each lane its shown name, made unique like the web board:
// lanes that share a name add their id, and their second mate when ids repeat too.
func laneLabels(lanes []StationLane) map[string]string {
	count := map[string]int{}
	for _, l := range lanes {
		count[l.Name]++
	}
	idCount := map[[2]string]int{}
	for _, l := range lanes {
		idCount[[2]string{l.Name, l.ID}]++
	}
	out := make(map[string]string, len(lanes))
	for _, l := range lanes {
		label := l.Name
		if count[l.Name] > 1 {
			label += " · " + l.ID
			if idCount[[2]string{l.Name, l.ID}] > 1 {
				label += " · " + mateName(l)
			}
		}
		out[laneKey(l)] = label
	}
	return out
}

func mateName(l StationLane) string {
	if l.SecondMate == "" {
		return "no second mate"
	}
	return l.SecondMate
}

func laneKey(l StationLane) string { return l.ID + "\x00" + l.SecondMate }
