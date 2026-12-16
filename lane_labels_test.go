package main

import (
	"slices"
	"testing"
)

func TestLaneLabelsDisambiguateSharedNames(t *testing.T) {
	mk := func(id, name, mate string) StationLane { return StationLane{ID: id, Name: name, SecondMate: mate} }
	labels := func(lanes ...StationLane) []string {
		m := laneLabels(lanes)
		out := []string{}
		for _, l := range lanes {
			out = append(out, m[laneKey(l)])
		}
		return out
	}
	for _, c := range []struct {
		name  string
		lanes []StationLane
		want  []string
	}{
		{"unique names stay", []StationLane{mk("a1", "Alpha", "m1"), mk("b2", "Beta", "m1")}, []string{"Alpha", "Beta"}},
		{"same name, different ids", []StationLane{mk("a1", "Alpha", "m1"), mk("a2", "Alpha", "m1"), mk("b2", "Beta", "m1")}, []string{"Alpha · a1", "Alpha · a2", "Beta"}},
		{"same id under different second mates", []StationLane{mk("a1", "Alpha", "m1"), mk("a1", "Alpha", "m2")}, []string{"Alpha · a1 · m1", "Alpha · a1 · m2"}},
		{"second mate and its lane share an id", []StationLane{mk("m1", "m1", ""), mk("m1", "m1", "m1")}, []string{"m1 · m1 · no second mate", "m1 · m1 · m1"}},
	} {
		if got := labels(c.lanes...); !slices.Equal(got, c.want) {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}
