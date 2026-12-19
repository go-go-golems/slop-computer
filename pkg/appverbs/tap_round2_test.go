package appverbs

import (
	"bytes"
	"context"
	"os"
	"strings"
	"testing"
)

// Round 2 (SLOP3-057): two agents asked board show for JSON and were sent to board ls,
// which lists boards; board inspect returns one board as data.
func TestTapBoardShowJSONNamesInspect(t *testing.T) {
	_, _, err := runTap(t, &fake{}, "board", "show", "pantry-live", "-o", "json")
	if err == nil || !strings.Contains(err.Error(), "board inspect -o json") {
		t.Fatalf("board show -o json: %v", err)
	}
}

// Round 2: batch had no --source; r2b/flaky-tests's wrapper passed one and failed.
func TestTapBatchSource(t *testing.T) {
	f := &fake{answer: func(verb string, args map[string]any) (any, error) {
		return map[string]any{"n": 1, "first": 1, "seq": 1}, nil
	}}
	var errw bytes.Buffer
	_, err := stdout(t, func() error {
		return Execute(context.Background(), tap(t), f, Board{ID: "s-1", Title: "pantry", Type: "tap", App: "tap"},
			[]string{"slop", "tap", "pantry"}, "tap's verbs", []string{"batch", "--source", "pantry"}, os.Stdout, &errw,
			WithStdin(*piped(`{"type":"test.case","data":{"name":"a"}}` + "\n")))
	})
	if err != nil {
		t.Fatalf("batch --source: %v %s", err, errw.String())
	}
	if len(f.calls) != 1 || !strings.Contains(f.calls[0], `"source":"pantry"`) {
		t.Fatalf("calls: %v", f.calls)
	}
}
