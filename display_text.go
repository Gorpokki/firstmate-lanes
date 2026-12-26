package main

import (
	"regexp"
	"strings"
)

var machineToken = regexp.MustCompile(`(^|\s)[a-z0-9_-]+=\S+`)

func displayText(s string) string {
	parts := strings.Split(s, "`")
	if len(parts)%2 == 0 {
		parts = []string{s}
	}
	for i := 0; i < len(parts); i += 2 {
		parts[i] = machineToken.ReplaceAllString(parts[i], "$1")
	}
	out := strings.Join(strings.Fields(strings.Join(parts, "`")), " ")
	if out == "" && strings.TrimSpace(s) != "" {
		return "no message"
	}
	return out
}
