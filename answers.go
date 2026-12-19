package main

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type SittingAnswer struct {
	Lane   string    `json:"lane"`
	Key    string    `json:"key"`
	Kind   string    `json:"kind"`
	Choice int       `json:"choice,omitempty"`
	Text   string    `json:"text,omitempty"`
	Note   string    `json:"note,omitempty"` // an optional note beside a choice; it goes to the crew with the choice
	Asked  time.Time `json:"asked"`
}
type DeliveryResult struct {
	Lane     string `json:"lane"`
	Key      string `json:"key"`
	Accepted bool   `json:"accepted"`
	Reason   string `json:"reason"`
}
type AnswerService struct {
	Reader        *Reader
	Home, Command string
	SendCommand   string // the steering command for lane messages; empty means the home's bin/fm-send.sh
	mu            sync.Mutex
}

// Send validates a confirmed sitting against a fresh reading, then invokes the
// installed keyed-answer intake exactly once for each owning home. No retries.
func (s *AnswerService) Send(ctx context.Context, confirmed bool, answers []SittingAnswer) ([]DeliveryResult, error) {
	if !confirmed {
		return nil, errors.New("explicit confirmation required")
	}
	if len(answers) == 0 || len(answers) > 4 {
		return nil, errors.New("a sitting must contain one to four answers")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	lanes, err := s.Reader.LoadFleet(s.Home)
	if err != nil {
		return nil, err
	}
	current := map[string]Lane{}
	for _, l := range lanes {
		current[l.ID] = l
	}
	openKeys := answersOpenKeys(lanes)
	results := make([]DeliveryResult, len(answers))
	batches := map[string][]int{}
	payloads := make([]string, len(answers))
	seen := map[string]bool{}
	for i, answer := range answers {
		results[i] = DeliveryResult{Lane: answer.Lane, Key: answer.Key}
		if lane, ok := current[answer.Lane]; ok && lane.External != "" {
			results[i].Accepted, results[i].Reason = answersExternal(lane, answer)
			continue
		}
		lane, payload, reason := answersPrepare(answer, current, openKeys, seen)
		if reason != "" {
			results[i].Reason = reason
			continue
		}
		seen[lane.OwnerDir+"\x00"+answer.Key] = true
		payloads[i] = payload
		batches[lane.OwnerDir] = append(batches[lane.OwnerDir], i)
	}
	homes := make([]string, 0, len(batches))
	for home := range batches {
		homes = append(homes, home)
	}
	sort.Strings(homes)
	for _, home := range homes {
		indices := batches[home]
		var input strings.Builder
		for _, i := range indices {
			input.WriteString(payloads[i])
		}
		output, callErr := s.answersRunHome(ctx, home, input.String())
		accepted, refused := answersParseOutput(string(output))
		for _, i := range indices {
			s.answersRecord(&results[i], home, answers[i], accepted, refused, callErr)
		}
	}
	return results, nil
}

func answersOpenKeys(lanes []Lane) map[string]int {
	openKeys := map[string]int{}
	for _, l := range lanes {
		for _, d := range l.Decisions {
			openKeys[l.OwnerDir+"\x00"+d.Key]++
		}
		if l.Record != nil {
			for _, ask := range l.Record.Asks {
				openKeys[l.OwnerDir+"\x00"+ask.Key]++
			}
		}
	}
	return openKeys
}

func answersFindAsk(row StationLane, answer SittingAnswer) *StationAsk {
	for j := range row.Asks {
		if row.Asks[j].Key == answer.Key && row.Asks[j].Asked.Equal(answer.Asked) {
			return &row.Asks[j]
		}
	}
	return nil
}

// answersPrepare returns the lane and the TSV line for an answer, or a non-empty refusal reason.
// The line's fourth field is the ask's close mode; an ask without one sends three fields.
func answersPrepare(answer SittingAnswer, current map[string]Lane, openKeys map[string]int, seen map[string]bool) (Lane, string, string) {
	const closed = "Ask is no longer open"
	lane, ok := current[answer.Lane]
	if !ok {
		return lane, "", closed
	}
	if lane.OwnerDir == "" {
		return lane, "", "Local lane has no owning home; no answer was sent"
	}
	row, _ := stationLane(lane, time.Now())
	ask := answersFindAsk(row, answer)
	if ask == nil {
		return lane, "", closed
	}
	if !ask.Answerable {
		return lane, "", readOnlyReason(row) + " No answer was sent."
	}
	key := lane.OwnerDir + "\x00" + answer.Key
	if openKeys[key] > 1 {
		return lane, "", "Task ID is shared by another open ask in this home; no answer was sent"
	}
	if seen[key] {
		return lane, "", "Duplicate ask in sitting"
	}
	text, reason := answersText(answer, ask)
	if reason != "" {
		return lane, "", reason
	}
	// The installed intake is a TSV protocol, not a shell or a multiline transport.
	if text == "" || len(text) > 8192 || strings.ContainsAny(text, "\r\n\t\x00") {
		return lane, "", "Answer must be a single non-empty line without control separators"
	}
	fields := []string{answer.Key, text, answer.Kind}
	if ask.Close != "" {
		fields = append(fields, ask.Close)
	}
	return lane, strings.Join(fields, "\t") + "\n", ""
}

// answersExternal writes the answer file of an external ask. The file is the delivery: it closes the ask.
func answersExternal(lane Lane, answer SittingAnswer) (bool, string) {
	row, _ := stationLane(lane, time.Now())
	ask := answersFindAsk(row, answer)
	if ask == nil {
		return false, "Ask is no longer open"
	}
	text, reason := answersText(answer, ask)
	if reason != "" {
		return false, reason
	}
	if text == "" || len(text) > 8192 {
		return false, "Answer must not be empty or longer than 8192 bytes"
	}
	record := ExternalAnswer{Key: answer.Key, Kind: answer.Kind, Text: text, Asked: answer.Asked, AnsweredAt: time.Now().UTC()}
	if answer.Kind == "choice" {
		record.Choice = &answer.Choice
	}
	if err := writeExternalAnswer(lane.External, record); errors.Is(err, os.ErrExist) {
		return false, "Ask is already answered"
	} else if err != nil {
		return false, "Answer file could not be written"
	}
	return true, "Accepted"
}

func answersText(answer SittingAnswer, ask *StationAsk) (string, string) {
	if strings.TrimSpace(answer.Note) != "" && answer.Kind != "choice" {
		return "", "A note goes only with a choice"
	}
	switch answer.Kind {
	case "choice":
		return answersChoiceText(answer, ask)
	case "own":
		return strings.TrimSpace(answer.Text), ""
	case "done", "cannot":
		return answersStepText(answer, ask)
	case "skip":
		if ask.Form == "step" {
			return "Skipped: the user will not do this step; the crew goes on without it and reports how in its next status line.", ""
		}
		return "Skipped: the crew chooses and reports its choice in its next status line.", ""
	case "grill":
		return "Grill requested: discuss this ask with the crew before choosing.", ""
	}
	return "", "Invalid answer kind"
}

// answersChoiceText is the chosen label and effect, then the user's note when there is one.
func answersChoiceText(answer SittingAnswer, ask *StationAsk) (string, string) {
	if ask.Form != "choice" || answer.Choice < 0 || answer.Choice >= len(ask.Choices) {
		return "", "Choice is no longer available"
	}
	choice := ask.Choices[answer.Choice]
	text := choice.Label + ": " + choice.Effect
	if note := strings.TrimSpace(answer.Note); note != "" {
		text += " Note: " + note
	}
	return text, ""
}

// answersStepText answers a to-do ask: the step is done, or the user cannot do it and says why.
func answersStepText(answer SittingAnswer, ask *StationAsk) (string, string) {
	if ask.Form != "step" {
		return "", "Invalid answer kind"
	}
	if answer.Kind == "done" {
		return "Done: the user did this step: " + ask.Step, ""
	}
	reason := strings.TrimSpace(answer.Text)
	if reason == "" {
		return "", "Can't do it needs a reason"
	}
	return "Can't do it: the user cannot do this step. Reason: " + reason, ""
}

func (s *AnswerService) answersRunHome(ctx context.Context, home, input string) ([]byte, error) {
	command := s.Command
	if command == "" {
		command = filepath.Join(s.Home, "bin", "fm-captain-hold.sh")
	}
	return runInHome(ctx, home, input, command, "answers", "--source", "fm-lanes")
}

// runInHome runs one Firstmate command for the owning home, with that home as FM_HOME and no other home override.
func runInHome(ctx context.Context, home, input, command string, args ...string) ([]byte, error) {
	callCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(callCtx, command, args...)
	cmd.Stdin = strings.NewReader(input)
	env := []string{}
	for _, v := range os.Environ() {
		name, _, _ := strings.Cut(v, "=")
		if name != "FM_HOME" && name != "FM_ROOT_OVERRIDE" && name != "FM_STATE_OVERRIDE" && name != "FM_DATA_OVERRIDE" {
			env = append(env, v)
		}
	}
	cmd.Env = append(env, "FM_HOME="+home)
	return cmd.Output()
}

// laneMessageLimit bounds the words of one lane message.
const laneMessageLimit = 4000

// laneTaskID is the lane's task ID in its owning home: a second mate's lanes carry the mate's name in front.
func laneTaskID(l Lane) string {
	return l.ID[strings.LastIndex(l.ID, "/")+1:]
}

// laneMessageable reports whether the user can write to the lane's crew: it needs an owning home and a task ID.
func laneMessageable(l Lane) bool {
	return l.OwnerDir != "" && nativeTaskKey(laneTaskID(l))
}

// Message sends the user's own words to one lane's crew as a new instruction, once, through the owning
// home's steering command: the same route an answer takes to the crew after the intake. No retries.
func (s *AnswerService) Message(ctx context.Context, laneID, text string) (DeliveryResult, error) {
	text = strings.TrimSpace(strings.ReplaceAll(text, "\r\n", "\n"))
	if text == "" || utf8.RuneCountInString(text) > laneMessageLimit || strings.ContainsAny(text, "\r\x00") {
		return DeliveryResult{}, errors.New("a message must be 1 to 4000 characters of text")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	lanes, err := s.Reader.LoadFleet(s.Home)
	if err != nil {
		return DeliveryResult{}, err
	}
	result := DeliveryResult{Lane: laneID}
	i := slices.IndexFunc(lanes, func(l Lane) bool { return l.ID == laneID })
	if i < 0 {
		result.Reason = "No such lane; no message was sent"
		return result, nil
	}
	lane := lanes[i]
	if !laneMessageable(lane) {
		result.Reason = "This lane has no owning home to receive a message; no message was sent"
		return result, nil
	}
	command := s.SendCommand
	if command == "" {
		command = filepath.Join(s.Home, "bin", "fm-send.sh")
	}
	// A fixed lead names the source and keeps the user's words from ever reading as a flag of the command.
	body := "Message from the user, sent from the Lanes dashboard as a new instruction for this lane:\n" + text
	if _, err := runInHome(ctx, lane.OwnerDir, "", command, laneTaskID(lane), body); err != nil {
		result.Reason = "The steering command refused or failed; the message may not have reached the crew"
		return result, nil
	}
	result.Accepted, result.Reason = true, "Sent"
	return result, nil
}

func answersParseOutput(output string) (map[string]bool, map[string]string) {
	accepted := map[string]bool{}
	refused := map[string]string{}
	for _, line := range strings.Split(output, "\n") {
		if key, ok := strings.CutPrefix(line, "closed: "); ok {
			accepted[strings.TrimSpace(key)] = true
		}
		for _, prefix := range []string{"skipped: ", "refused: "} {
			if body, ok := strings.CutPrefix(line, prefix); ok {
				key, why, _ := strings.Cut(body, " ")
				refused[key] = strings.TrimSpace(why)
			}
		}
	}
	return accepted, refused
}

func (s *AnswerService) answersRecord(result *DeliveryResult, home string, answer SittingAnswer, accepted map[string]bool, refused map[string]string, callErr error) {
	if accepted[answer.Key] {
		result.Accepted = true
		result.Reason = "Accepted"
		if err := s.Reader.acknowledge(home, answer.Lane, answer.Key, answer.Asked); err != nil {
			result.Reason = "Accepted; local receipt could not be saved"
		}
		return
	}
	if reason := refused[answer.Key]; reason != "" {
		result.Reason = reason
	} else if callErr != nil {
		result.Reason = "Keyed-answer command refused or failed"
	} else {
		result.Reason = "Keyed-answer command did not accept this ask"
	}
}
