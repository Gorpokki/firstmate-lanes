package main

import (
	"regexp"
	"strings"
)

// machineToken is a bare name=value token whose name is a lowercase machine key.
var machineToken = regexp.MustCompile(`(^|\s)[a-z0-9_-]+=\S+`)

// displayText is the text a surface shows for a status line: bare machine tokens
// (mode=direct-PR, corr=..., pr=...) are dropped, backtick spans and prose with " = " stay.
// A line that is only tokens shows "no message"; an empty line stays empty. The stored text is not changed.
// web/display-text.tsx holds the same rule for the web surfaces.
func displayText(s string) string {
	parts := strings.Split(s, "`")
	if len(parts)%2 == 0 { // unbalanced backticks: no code spans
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
