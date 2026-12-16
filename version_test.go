package main

import "testing"

func TestVersionLineDefault(t *testing.T) {
	if got := versionLine(); got != "fmlanes dev" {
		t.Fatalf("versionLine() = %q, want %q", got, "fmlanes dev")
	}
}
