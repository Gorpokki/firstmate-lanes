package main

import "testing"

func TestDisplayText(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"PR ready pr=https://example.test/o/r/pull/1 mode=direct-PR yolo=on", "PR ready"},
		{"waiting corr=abc123 pending-reply-id=r_9 on review", "waiting on review"},
		{"set a = b and keep `x=1` here", "set a = b and keep `x=1` here"},
		{"mode=direct-PR yolo=on", "no message"},
		{"pr=https://github.com/o/r/pull/5", "no message"},
		{"", ""},
		{"plain words", "plain words"},
		{"odd ` tick mode=x", "odd ` tick"},
	} {
		if got := displayText(c.in); got != c.want {
			t.Errorf("displayText(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}
