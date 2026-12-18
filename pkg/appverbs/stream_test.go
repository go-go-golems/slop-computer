package appverbs

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/dop251/goja"
)

// streamVerbs read a stream field in the ways a verb may.
const streamVerbs = `
async function each(events) {
  const seen = [];
  for await (const e of events) seen.push(e);
  return JSON.stringify(seen) + "\n";
}
__verb__("each", { output: "text", fields: { events: { type: "stdin", format: "ndjson", stream: true, max: "64B", help: "Events" } } });

async function chunks(events, max, ms) {
  const out = [];
  for await (const b of events.batches({ max, ms })) out.push(b);
  return JSON.stringify(out) + "\n";
}
__verb__("chunks", { output: "text", fields: {
  events: { type: "stdin", format: "lines", stream: true },
  max: { type: "int", default: 100 }, ms: { type: "int", default: 0 } } });

async function careful(events) {
  const seen = [];
  try { for await (const e of events) seen.push(e.n); }
  catch (err) { return JSON.stringify({ seen, code: err.code, message: err.message }) + "\n"; }
  return JSON.stringify({ seen }) + "\n";
}
__verb__("careful", { output: "text", fields: { events: { type: "stdin", format: "ndjson", stream: true } } });

async function first(events) {
  for await (const e of events) return JSON.stringify(e) + "\n";
  return "none\n";
}
__verb__("first", { output: "text", fields: { events: { type: "stdin", format: "lines", stream: true } } });

async function stuck(events) { await new Promise(() => {}); return "never"; }
__verb__("stuck", { output: "text", fields: { events: { type: "stdin", format: "lines", stream: true } } });

async function twice(events) {
  for await (const e of events) {}
  for await (const e of events) {}
  return "ok\n";
}
__verb__("twice", { output: "text", fields: { events: { type: "stdin", format: "lines", stream: true } } });

async function need(events) { let n = 0; for await (const e of events) n++; return n + "\n"; }
__verb__("need", { output: "text", fields: { events: { type: "stdin", format: "lines", stream: true, required: true } } });

async function opt(events) { let n = 0; for await (const e of events) n++; return n + "\n"; }
__verb__("opt", { output: "text", fields: { events: { type: "stdin", format: "lines", stream: true, default: ["a", "b"] } } });
`

func streamSource() *Source { return verbSource("verbs/index.js", streamVerbs) }

func TestStreamRecordsAndBatches(t *testing.T) {
	src := streamSource()
	out, errs, err := runIn(t, src, piped("{\"n\":1}\n\n{\"n\":2,\"b\":[true]}\n{\"n\":3}"), "each")
	if err != nil || strings.TrimSpace(out) != `[{"n":1},{"n":2,"b":[true]},{"n":3}]` {
		t.Fatalf("each: %v %q %s", err, out, errs)
	}
	out, _, err = runIn(t, src, piped("a\nb\nc\nd\ne\n"), "chunks", "--max", "2")
	if err != nil || strings.TrimSpace(out) != `[["a","b"],["c","d"],["e"]]` {
		t.Fatalf("chunks by size: %v %q", err, out)
	}
	// The inline flag, a value and the default are fixed streams.
	if out, _, err := runIn(t, src, &Stdin{R: &reads{}}, "chunks", "--events", "x\ny\nz", "--max", "2"); err != nil || strings.TrimSpace(out) != `[["x","y"],["z"]]` {
		t.Fatalf("flag: %v %q", err, out)
	}
	if out, _, err := runIn(t, src, &Stdin{R: strings.NewReader("never"), Terminal: true}, "opt"); err != nil || strings.TrimSpace(out) != "2" {
		t.Fatalf("default: %v %q", err, out)
	}
	if out, _, err := runIn(t, src, &Stdin{Terminal: true}, "each"); err != nil || strings.TrimSpace(out) != "[]" {
		t.Fatalf("nothing piped, optional: %v %q", err, out)
	}
	if _, _, err := runIn(t, src, &Stdin{Terminal: true}, "need"); err == nil || !strings.Contains(err.Error(), "need reads --events from stdin (lines of text), and stdin is a terminal") {
		t.Fatalf("required: %v", err)
	}
	reg, err := Scan(src)
	if err != nil {
		t.Fatal(err)
	}
	res, err := Run(context.Background(), reg, "chunks", map[string]any{"events": []any{"p", "q", "r"}, "max": 2}, &fake{}, Board{ID: "s-1"}, io.Discard, 0)
	if err != nil || res != "[[\"p\",\"q\"],[\"r\"]]\n" {
		t.Fatalf("values: %v %#v", err, res)
	}
}

// slow writes lines with pauses between groups, then closes (or not).
func slow(groups [][]string, pause time.Duration, end bool) io.Reader {
	r, w := io.Pipe()
	go func() {
		for i, g := range groups {
			if i > 0 {
				time.Sleep(pause)
			}
			_, _ = io.WriteString(w, strings.Join(g, "\n")+"\n")
		}
		if end {
			_ = w.Close()
		}
	}()
	return r
}

func TestStreamBatchesByTime(t *testing.T) {
	in := &Stdin{R: slow([][]string{{"a", "b"}, {"c"}}, 400*time.Millisecond, true)}
	out, _, err := runIn(t, streamSource(), in, "chunks", "--max", "100", "--ms", "50")
	if err != nil || strings.TrimSpace(out) != `[["a","b"],["c"]]` {
		t.Fatalf("by time: %v %q", err, out)
	}
	// Without ms, a batch waits for max or the end.
	in = &Stdin{R: slow([][]string{{"a", "b"}, {"c"}}, 200*time.Millisecond, true)}
	out, _, err = runIn(t, streamSource(), in, "chunks", "--max", "100")
	if err != nil || strings.TrimSpace(out) != `[["a","b","c"]]` {
		t.Fatalf("no ms: %v %q", err, out)
	}
}

func TestStreamBadLine(t *testing.T) {
	src := streamSource()
	out, _, err := runIn(t, src, piped("{\"n\":1}\n{\"n\":2}\n{\"n\": oops}\n{\"n\":4}\n"), "careful")
	want := `{"seen":[1,2],"code":"invalid_argument","message":"careful: --events: stdin, line 3, column 7: invalid character 'o' looking for beginning of value"}`
	if err != nil || strings.TrimSpace(out) != want {
		t.Fatalf("caught:\n got %v %s\nwant %s", err, out, want)
	}
	// Uncaught, it is the command's error, with its code.
	if _, _, err := runIn(t, src, piped("{}\n[\n"), "each"); err == nil || !strings.Contains(err.Error(), "each: --events: stdin, line 2, column 2: unexpected end of JSON input") {
		t.Fatalf("uncaught: %v", err)
	}
	if _, _, err := runIn(t, src, piped("{\"n\":1}\n{\"s\":\""+strings.Repeat("x", 100)+"\"}\n"), "each"); err == nil || !strings.Contains(err.Error(), "stdin, line 2 is over 64B, the verb's max for one record") {
		t.Fatalf("too long: %v", err)
	}
}

func TestStreamStopsAndRefuses(t *testing.T) {
	src := streamSource()
	// break: the verb returns while the pipe stays open.
	never, w := io.Pipe()
	defer func() { _ = w.Close() }()
	go func() { _, _ = io.WriteString(w, "one\ntwo\n") }()
	done := make(chan struct{})
	go func() {
		defer close(done)
		out, _, err := runIn(t, src, &Stdin{R: never}, "first")
		if err != nil || strings.TrimSpace(out) != `"one"` {
			t.Errorf("first: %v %q", err, out)
		}
	}()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("first did not return while its pipe was open")
	}
	if _, _, err := runIn(t, src, piped("a\n"), "stuck"); err == nil || !strings.Contains(err.Error(), "the verb's promise never settled") {
		t.Fatalf("stuck: %v", err)
	}
	if _, _, err := runIn(t, src, piped("a\n"), "twice"); err == nil || !strings.Contains(err.Error(), "already being read") {
		t.Fatalf("twice: %v", err)
	}
	// The context ends a stream that waits.
	r, w2 := io.Pipe()
	defer func() { _ = w2.Close() }()
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	var errw bytes.Buffer
	_, err := stdout(t, func() error {
		return Execute(ctx, src, &fake{}, Board{ID: "s-1", Title: "T"}, []string{"slop", "tl", "T"}, "", []string{"each"}, &errw, &errw, WithStdin(Stdin{R: r}))
	})
	if err == nil || !strings.Contains(err.Error(), "deadline exceeded") {
		t.Fatalf("ctx: %v", err)
	}
}

// The first Ctrl-C ends the input: what arrived reaches the verb, which
// returns normally.
func TestStreamCtrlCEndsInput(t *testing.T) {
	got := make(chan chan<- os.Signal, 1)
	old := notify
	notify = func(c chan<- os.Signal, _ ...os.Signal) { got <- c }
	defer func() { notify = old }()
	r, w := io.Pipe()
	defer func() { _ = w.Close() }()
	go func() {
		_, _ = io.WriteString(w, "a\nb\n")
		c := <-got
		time.Sleep(100 * time.Millisecond) // let the reader hand a and b over
		c <- os.Interrupt
	}()
	out, _, err := runIn(t, streamSource(), &Stdin{R: r}, "chunks", "--max", "100")
	if err != nil || strings.TrimSpace(out) != `[["a","b"]]` {
		t.Fatalf("ctrl-c: %v %q", err, out)
	}
}

// Many records through a small channel: the reader blocks, nothing is lost.
func TestStreamBackpressure(t *testing.T) {
	var b strings.Builder
	for i := 0; i < 5000; i++ {
		fmt.Fprintf(&b, "{\"n\":%d}\n", i)
	}
	src := verbSource("verbs/index.js", `
async function sum(events) {
  let n = 0, s = 0, batches = 0;
  for await (const chunk of events.batches({ max: 333 })) { batches++; for (const e of chunk) { n++; s += e.n; } }
  return JSON.stringify({ n, s, batches }) + "\n";
}
__verb__("sum", { output: "text", fields: { events: { type: "stdin", format: "ndjson", stream: true } } });
`)
	out, _, err := runIn(t, src, piped(b.String()), "sum")
	if err != nil || strings.TrimSpace(out) != `{"n":5000,"s":12497500,"batches":16}` {
		t.Fatalf("sum: %v %q", err, out)
	}
}

// Glazed cancels the command's context on Ctrl-C ("interrupt signal
// received"): that does not stop a stream, whose first Ctrl-C ends the
// input; the second stops the verb, here spinning after its input.
func TestStreamSecondCtrlCStops(t *testing.T) {
	got := make(chan chan<- os.Signal, 1)
	old := notify
	notify = func(c chan<- os.Signal, _ ...os.Signal) { got <- c }
	defer func() { notify = old }()
	src := verbSource("verbs/index.js", `
async function spin(events) { let n = 0; for await (const e of events) n++; console.log("read " + n); while (true) {} }
__verb__("spin", { output: "text", fields: { events: { type: "stdin", format: "lines", stream: true } } });
`)
	r, w := io.Pipe()
	defer func() { _ = w.Close() }()
	ctx, cancel := context.WithCancelCause(context.Background())
	defer cancel(nil)
	go func() {
		_, _ = io.WriteString(w, "a\nb\n")
		c := <-got
		time.Sleep(100 * time.Millisecond)
		cancel(errors.New("interrupt signal received")) // what Glazed's signal.NotifyContext does
		c <- os.Interrupt
		time.Sleep(300 * time.Millisecond)
		c <- os.Interrupt
	}()
	var errw bytes.Buffer
	_, err := stdout(t, func() error {
		return Execute(ctx, src, &fake{}, Board{ID: "s-1", Title: "T"}, []string{"slop", "tl", "T"}, "", []string{"spin"}, &errw, &errw, WithStdin(Stdin{R: r}))
	})
	if err == nil || !strings.Contains(err.Error(), "stopped by a second Ctrl-C") || !strings.Contains(errw.String(), "read 2") {
		t.Fatalf("second ctrl-c: %v %q", err, errw.String())
	}
}

// A verb slower than its producer does not grow the stream's buffer: next()
// takes from the channel only what it needs, so the channel stays full and
// the reader (and, through the pipe, the producer) waits. Review of PR #73.
func TestStreamBufferBounded(t *testing.T) {
	var b strings.Builder
	for i := 0; i < 3*streamBuffer; i++ {
		fmt.Fprintf(&b, "line %d\n", i)
	}
	vm := goja.New()
	f := &StdinField{Name: "events", Flag: "events", Format: FormatLines, Max: DefaultStdinMax, Stream: true}
	s := newStream(vm, f, nil, strings.NewReader(b.String()), "t", nil)
	defer s.finish()
	s.start()
	full := func() {
		t.Helper()
		for deadline := time.Now().Add(2 * time.Second); len(s.ch) < cap(s.ch); {
			if time.Now().After(deadline) {
				t.Fatalf("the reader did not fill the channel: %d of %d", len(s.ch), cap(s.ch))
			}
			time.Sleep(time.Millisecond)
		}
	}
	for i, batch := range []int{0, 0, 10, 333, 0} {
		full()
		v, rej, ok := s.answer(&waiter{batch: batch})
		if !ok || rej != nil || v == nil {
			t.Fatalf("answer %d: %v %v %v", i, ok, rej, v)
		}
		if len(s.buf) != 0 {
			t.Fatalf("answer %d (batch %d): %d records left in buf, want 0: the rest belongs in the channel", i, batch, len(s.buf))
		}
	}
	// Every line still arrives, in order, once the verb asks for them.
	seen := 1 + 1 + 10 + 333 + 1
	for {
		v, rej, ok := s.answer(&waiter{batch: maxBatchMax})
		if !ok {
			time.Sleep(time.Millisecond)
			continue
		}
		if rej != nil {
			t.Fatal(rej)
		}
		o := v.(*goja.Object)
		if o.Get("done").ToBoolean() {
			break
		}
		seen += len(o.Get("value").Export().([]any))
	}
	if seen != 3*streamBuffer {
		t.Fatalf("saw %d lines, want %d", seen, 3*streamBuffer)
	}
}
