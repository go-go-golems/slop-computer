package appverbs

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// tap loads Tap's real verbs (verbs/*.js and verbs/lib/*.js, as app.json includes them).
func tap(t *testing.T) *Source {
	t.Helper()
	src := &Source{Store: "s-1", Type: "tap", App: "tap", Snapshot: 1, Alias: "tap", Title: "pantry"}
	for _, pat := range []string{"*.js", filepath.Join("lib", "*.js")} {
		files, err := filepath.Glob(filepath.Join("..", "..", "apps", "tap", "verbs", pat))
		if err != nil || len(files) == 0 {
			t.Fatalf("verb files %s: %v %v", pat, files, err)
		}
		for _, f := range files {
			b, err := os.ReadFile(f)
			if err != nil {
				t.Fatal(err)
			}
			rel, _ := filepath.Rel(filepath.Join("..", "..", "apps", "tap"), f)
			src.Files = append(src.Files, File{Path: filepath.ToSlash(rel), Source: string(b)})
		}
	}
	return src
}

func runTap(t *testing.T, c Caller, args ...string) (string, string, error) {
	t.Helper()
	var errw bytes.Buffer
	out, err := stdout(t, func() error {
		return Execute(context.Background(), tap(t), c, Board{ID: "s-1", Title: "pantry", Type: "tap", App: "tap"},
			[]string{"slop", "tap", "pantry"}, "tap's verbs", args, os.Stdout, &errw)
	})
	return out, errw.String(), err
}

// Round 1 (SLOP3-055): notes are prose, prose has commas. Each occurrence of --field,
// --set and --param is one key=value, split at the first =; commas stay in the value.
func TestTapKeyValueFlagsKeepCommas(t *testing.T) {
	f := &fake{}
	if _, e, err := runTap(t, f, "describe", "test.result", "--summary", "a test",
		"--field", "attempt=which execution of the whole suite, 1..N within the Tap run",
		"--field", "lat_us=time in the fault handler, µs"); err != nil {
		t.Fatalf("describe: %v %s", err, e)
	}
	if len(f.calls) != 1 || !strings.Contains(f.calls[0], `"attempt":"which execution of the whole suite, 1..N within the Tap run"`) ||
		!strings.Contains(f.calls[0], `"lat_us":"time in the fault handler, µs"`) {
		t.Fatalf("describe calls: %v", f.calls)
	}
	f.calls = nil
	if _, e, err := runTap(t, f, "push", "og.note", "--set", "text=switched to a join, faster", "--set", "n=2", "--set", "mm.zone=Normal"); err != nil {
		t.Fatalf("push: %v %s", err, e)
	}
	if len(f.calls) != 1 || !strings.Contains(f.calls[0], `"text":"switched to a join, faster"`) || !strings.Contains(f.calls[0], `"n":2`) ||
		!strings.Contains(f.calls[0], `"mm":{"zone":"Normal"}`) {
		t.Fatalf("push calls: %v", f.calls)
	}
}

// Round 1: handler install and reset were tried by an interact delegate in 11 runs;
// their help says they need admin, and reset's says what to do instead.
func TestTapAdminVerbsSaySo(t *testing.T) {
	for _, v := range [][]string{{"reset", "--help"}, {"handler", "install", "--help"}, {"handler", "rebuild", "--help"}, {"handler", "rm", "--help"}, {"handler", "resume", "--help"}} {
		out, e, err := runTap(t, &fake{}, v...)
		if err != nil || !strings.Contains(out+e, "admin") {
			t.Fatalf("%v: %v %q %q", v, err, out, e)
		}
	}
	out, e, _ := runTap(t, &fake{}, "reset", "--help")
	if !strings.Contains(out+e, "run start") {
		t.Fatalf("reset --help names no alternative: %q %q", out, e)
	}
}
