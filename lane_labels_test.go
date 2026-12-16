package main

import (
	"slices"
	"testing"
)

func TestLaneLabelsDisambiguateSharedNames(t *testing.T) {
	lane := func(id, name, home, secondMate, kind string) StationLane {
		return StationLane{ID: id, Name: name, Home: home, SecondMate: secondMate, Kind: kind}
	}
	labels := func(lanes ...StationLane) []string {
		m := laneLabels(lanes)
		out := []string{}
		for _, l := range lanes {
			out = append(out, m[l.ID])
		}
		return out
	}
	for _, c := range []struct {
		name  string
		lanes []StationLane
		want  []string
	}{
		{"unique names stay", []StationLane{lane("m1/a", "Alpha", "m1", "m1", ""), lane("m1/b", "Beta", "m1", "m1", "")}, []string{"Alpha", "Beta"}},
		{"same name under one second mate, different ids", []StationLane{lane("m1/a", "Alpha", "m1", "m1", ""), lane("m1/b", "Alpha", "m1", "m1", ""), lane("m1/c", "Alpha", "m1", "m1", ""), lane("m1/d", "Beta", "m1", "m1", "")}, []string{"Alpha · m1/a", "Alpha · m1/b", "Alpha · m1/c", "Beta"}},
		{"names that differ only in case or hyphen match", []StationLane{lane("m1/a", "Runner farm", "m1", "m1", ""), lane("m1/b", "runner-farm", "m1", "m1", ""), lane("m1/c", "Beta", "m1", "m1", "")}, []string{"Runner farm · m1/a", "runner-farm · m1/b", "Beta"}},
		{"second mate and a lane inside it share a name", []StationLane{lane("m1", "Alpha", "main", "", "secondmate"), lane("m1/m1", "Alpha", "m1", "m1", "")}, []string{"Alpha · m1 · second mate", "Alpha · m1/m1"}},
		{"second mate's own lane alone", []StationLane{lane("m1", "Alpha", "main", "", "secondmate")}, []string{"Alpha · second mate"}},
	} {
		if got := labels(c.lanes...); !slices.Equal(got, c.want) {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}
