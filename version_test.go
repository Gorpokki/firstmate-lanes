package main

import (
	"os/exec"
	"path/filepath"
	"testing"
)

func TestVersionFlagReportsInjectedVersion(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "fmlanes")
	build := exec.Command("go", "build", "-ldflags", "-X main.version=9.9.9", "-o", bin, ".")
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("go build: %v\n%s", err, out)
	}
	out, err := exec.Command(bin, "--version").Output()
	if err != nil {
		t.Fatalf("fmlanes --version: %v", err)
	}
	if got, want := string(out), "fmlanes 9.9.9\n"; got != want {
		t.Fatalf("fmlanes --version stdout = %q, want %q", got, want)
	}
}
