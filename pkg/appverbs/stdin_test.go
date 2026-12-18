package appverbs

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"testing"
	"time"
)

// verbSource is one verb file, as app.verbs would send it.
func verbSource(path, src string) *Source {
	return &Source{Store: "s-1", Type: "t", App: "t", Snapshot: 1, Alias: "tl", Files: []File{{Path: path, Source: src}}}
}

// runIn runs a command line of src's verbs with in as stdin (nil: no
// WithStdin), and returns what it printed and its help/errors output.
func runIn(t *testing.T, src *Source, in *Stdin, args ...string) (string, string, error) {
	t.Helper()
	var errw bytes.Buffer
	var opts []Option
	if in != nil {
		opts = append(opts, WithStdin(*in))
	}
	out, err := stdout(t, func() error {
		return Execute(context.Background(), src, &fake{}, Board{ID: "s-1", Title: "T", Type: "t", App: "t"},
			[]string{"slop", "tl", "T"}, "t's verbs", args, &errw, &errw, opts...)
	})
	return out, errw.String(), err
}

func piped(s string) *Stdin { return &Stdin{R: strings.NewReader(s)} }

// echo returns its stdin field as JSON, with its JavaScript type.
const echo = `
function echo(input) { return JSON.stringify({ isArray: Array.isArray(input), type: typeof input, value: input }) + "\n" }
__verb__("echo", { short: "Echo stdin", output: "text", fields: { input: { type: "stdin", format: %q, help: "What to echo" } } });
`

type echoed struct {
	IsArray bool            `json:"isArray"`
	Type    string          `json:"type"`
	Value   json.RawMessage `json:"value"`
}

func runEcho(t *testing.T, format string, in *Stdin, args ...string) (echoed, error) {
	t.Helper()
	src := verbSource("verbs/index.js", strings.Replace(echo, "%q", `"`+format+`"`, 1))
	out, errs, err := runIn(t, src, in, append([]string{"echo"}, args...)...)
	if err != nil {
		return echoed{}, err
	}
	var e echoed
	if jerr := json.Unmarshal([]byte(out), &e); jerr != nil {
		t.Fatalf("%s: output %q (%s): %v", format, out, errs, jerr)
	}
	return e, nil
}

func TestStdinFormats(t *testing.T) {
	for _, c := range []struct {
		format, in string
		array      bool
		typ, want  string
	}{
		{"text", "hello\nworld\n", false, "string", `"hello\nworld\n"`},
		{"lines", "a\r\nb\n\nc\n", true, "object", `["a","b","","c"]`},
		{"lines", "no newline", true, "object", `["no newline"]`},
		{"json", "\n {\"b\": 1, \"a\": [1, 2.5, \"x\"]}\n", false, "object", `{"b":1,"a":[1,2.5,"x"]}`},
		{"json", `"just a string"`, false, "string", `"just a string"`},
		{"ndjson", "{\"b\":1,\"a\":2}\n\n  \n{\"x\":true}\n[1,2]\n", true, "object", `[{"b":1,"a":2},{"x":true},[1,2]]`},
	} {
		e, err := runEcho(t, c.format, piped(c.in))
		if err != nil {
			t.Fatalf("%s %q: %v", c.format, c.in, err)
		}
		if e.IsArray != c.array || e.Type != c.typ || string(e.Value) != c.want {
			t.Fatalf("%s %q: got %+v value %s, want array=%v type=%s %s", c.format, c.in, e, e.Value, c.array, c.typ, c.want)
		}
	}
}

func TestStdinErrorsNameTheLine(t *testing.T) {
	for _, c := range []struct {
		format, in, want string
	}{
		{"ndjson", "{\"a\":1}\n{\"a\":2}\n{\"a\": x}\n", "echo: --input: stdin, line 3, column 7: invalid character 'x' looking for beginning of value"},
		{"ndjson", "{\"a\":1} {\"b\":2}\n", "stdin, line 1, column 9: more than one JSON value"},
		{"ndjson", "{\"a\":1\n", "stdin, line 1, column 7: unexpected end of JSON input"},
		{"json", "{\n  \"a\": 1,\n  \"b\" 2\n}\n", "stdin, line 3, column 7: invalid character '2' after object key"},
		{"json", "1 2", "stdin, line 1, column 3: more than one JSON value"},
		{"json", "  \n", "--input: stdin is empty: format json takes one JSON value"},
		{"text", "ok \xff", "stdin is not UTF-8 text (byte 3)"},
		{"lines", "ok\nbad \xfe\n", "stdin, line 2: not UTF-8 text (byte 5)"},
	} {
		_, err := runEcho(t, c.format, piped(c.in))
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Fatalf("%s %q: %v, want %q", c.format, c.in, err, c.want)
		}
	}
}

func TestStdinMax(t *testing.T) {
	src := verbSource("verbs/index.js", `
function put(data) { return data.length + "\n" }
__verb__("put", { output: "text", fields: { data: { type: "stdin", max: "1KiB" } } });
`)
	if out, _, err := runIn(t, src, piped(strings.Repeat("x", 1024)), "put"); err != nil || strings.TrimSpace(out) != "1024" {
		t.Fatalf("at max: %v %q", err, out)
	}
	_, _, err := runIn(t, src, piped(strings.Repeat("x", 5000)), "put")
	if err == nil || !strings.Contains(err.Error(), "put: --data: stdin is over 1KiB, the verb's max") {
		t.Fatalf("over max: %v", err)
	}
	_, _, err = runIn(t, src, nil, "put", "--data", strings.Repeat("y", 1025))
	if err == nil || !strings.Contains(err.Error(), "the value is over 1KiB") {
		t.Fatalf("flag over max: %v", err)
	}
}

const batchVerb = `
function batch(events, run) { return JSON.stringify({ events: events, run: run }) + "\n" }
__verb__("batch", { short: "Push events", output: "text", fields: {
  events: { type: "stdin", format: "ndjson", required: true, help: "Events, one per line" },
  run: { help: "The run" } } });
`

func TestStdinTerminalAndEmpty(t *testing.T) {
	src := verbSource("verbs/index.js", batchVerb)
	_, _, err := runIn(t, src, &Stdin{R: strings.NewReader("{}"), Terminal: true}, "batch")
	want := "batch reads --events from stdin (NDJSON, one JSON value per line), and stdin is a terminal: pipe it in (… | slop tl T batch), redirect a file (slop tl T batch < file), or pass --events '<ndjson>'"
	if err == nil || err.Error() != want {
		t.Fatalf("terminal:\n got %v\nwant %s", err, want)
	}
	if _, _, err := runIn(t, src, piped(""), "batch"); err == nil || !strings.Contains(err.Error(), "and stdin was empty: pipe it in") {
		t.Fatalf("empty pipe: %v", err)
	}
	if _, _, err := runIn(t, src, nil, "batch"); err == nil || !strings.Contains(err.Error(), "and there is no stdin") {
		t.Fatalf("no stdin: %v", err)
	}
	// Optional: the default, or null.
	opt := verbSource("verbs/index.js", `
function a(names) { return JSON.stringify(names) + "\n" }
__verb__("a", { output: "text", fields: { names: { type: "stdin", format: "lines", default: ["nobody"] } } });
function b(names) { return JSON.stringify(names) + "\n" }
__verb__("b", { output: "text", fields: { names: { type: "stdin", format: "lines" } } });
`)
	tty := &Stdin{R: strings.NewReader("never read\n"), Terminal: true}
	if out, _, err := runIn(t, opt, tty, "a"); err != nil || strings.TrimSpace(out) != `["nobody"]` {
		t.Fatalf("default: %v %q", err, out)
	}
	if out, _, err := runIn(t, opt, tty, "b"); err != nil || strings.TrimSpace(out) != `null` {
		t.Fatalf("no default: %v %q", err, out)
	}
	if out, _, err := runIn(t, opt, piped(""), "a"); err != nil || strings.TrimSpace(out) != `["nobody"]` {
		t.Fatalf("empty pipe, default: %v %q", err, out)
	}
}

// reads records whether anything read it.
type reads struct{ n int }

func (r *reads) Read([]byte) (int, error) { r.n++; return 0, errors.New("read") }

func TestStdinFlagWinsAndOthersNeverRead(t *testing.T) {
	src := verbSource("verbs/index.js", batchVerb+`
function plain(x) { return "plain " + x + "\n" }
__verb__("plain", { output: "text", fields: { x: { help: "x" } } });
`)
	r := &reads{}
	out, _, err := runIn(t, src, &Stdin{R: r}, "batch", "--events", "{\"type\":\"a\"}\n{\"type\":\"b\"}", "--run", "r1")
	if err != nil || strings.TrimSpace(out) != `{"events":[{"type":"a"},{"type":"b"}],"run":"r1"}` || r.n != 0 {
		t.Fatalf("flag: %v %q reads=%d", err, out, r.n)
	}
	// An empty flag is an explicit empty list, not "nothing piped".
	if out, _, err := runIn(t, src, &Stdin{R: r}, "batch", "--events", ""); err != nil || strings.TrimSpace(out) != `{"events":[],"run":null}` || r.n != 0 {
		t.Fatalf("empty flag: %v %q reads=%d", err, out, r.n)
	}
	if _, _, err := runIn(t, src, nil, "batch", "--events", "nope"); err == nil || !strings.Contains(err.Error(), "batch: --events: the value, line 1, column 2: invalid character 'o'") {
		t.Fatalf("bad flag: %v", err)
	}
	// A verb without a stdin field never reads stdin.
	if out, _, err := runIn(t, src, &Stdin{R: r}, "plain", "--x", "1"); err != nil || strings.TrimSpace(out) != "plain 1" || r.n != 0 {
		t.Fatalf("plain: %v %q reads=%d", err, out, r.n)
	}
	// Nor does --help.
	if _, _, err := runIn(t, src, &Stdin{R: r}, "batch", "--help"); err != nil || r.n != 0 {
		t.Fatalf("help: %v reads=%d", err, r.n)
	}
	// A read error is reported.
	if _, _, err := runIn(t, src, &Stdin{R: r}, "batch"); err == nil || !strings.Contains(err.Error(), "reading stdin: read") {
		t.Fatalf("read error: %v", err)
	}
}

func TestStdinHelp(t *testing.T) {
	src := verbSource("verbs/index.js", batchVerb)
	_, h, err := runIn(t, src, nil, "batch", "--help")
	for _, want := range []string{
		"Stdin: --events is read from standard input: NDJSON, one JSON value per line, at most 16MiB.",
		"--events '<ndjson>' gives it inline, and stdin is then not read. A terminal is never read. Required.",
		"Events, one per line (stdin, ndjson)",
	} {
		if err != nil || !strings.Contains(h, want) {
			t.Fatalf("help lacks %q: %v\n%s", want, err, h)
		}
	}
}

func TestStdinScanRefusals(t *testing.T) {
	for _, c := range []struct {
		fields, want string
	}{
		{`a: { type: "stdin" }, b: { type: "stdin", format: "lines" }`, "a verb reads stdin into one field at most, not --a and --b"},
		{`a: { type: "stdin", argument: true }`, "--a: a stdin field takes no argument"},
		{`a: { type: "stdin", bind: "all" }`, "a stdin field takes no bind"},
		{`a: { type: "stdin", format: "xml" }`, "format xml is not one of text, lines, json, ndjson"},
		{`a: { type: "stdin", max: "1GiB" }`, "max 1GiB is over the ceiling of 64MiB"},
		{`a: { type: "stdin", max: "lots" }`, `max "lots" is not a size`},
		{`a: { type: "stdin", max: 0 }`, "max 0 is not a whole number of bytes above 0"},
		{`a: { type: "stdin", format: "json", stream: true }`, "stream: true reads records: give format lines or ndjson, not json"},
		{`a: { type: "stdin", format: "ndjson", default: 5 }`, "its default: want a list of JSON values (or a string), got a number"},
		{`a: { type: "stdin", format: "lines", default: [1] }`, "its default: want a list of strings, got a number at 0"},
	} {
		src := verbSource("verbs/index.js", "function v(a, b) { return 1 }\n__verb__(\"v\", { fields: { "+c.fields+" } });\n")
		if _, err := Scan(src); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Fatalf("%s: %v, want %q", c.fields, err, c.want)
		}
	}
	sec := verbSource("verbs/index.js", "__section__(\"io\", { fields: { data: { type: \"stdin\" } } });\nfunction v(o) { return 1 }\n__verb__(\"v\", { sections: [\"io\"], fields: { o: { bind: \"io\" } } });\n")
	if _, err := Scan(sec); err == nil || !strings.Contains(err.Error(), "section io: --data: a stdin field belongs in one verb's fields") {
		t.Fatalf("section: %v", err)
	}
	for _, size := range []struct {
		in   any
		want int64
	}{{"16MiB", 16 << 20}, {"512kib", 512 << 10}, {"2KB", 2000}, {"1.5K", 1536}, {"300", 300}, {float64(42), 42}, {"64 MiB", 64 << 20}} {
		if n, err := parseSize(size.in); err != nil || n != size.want {
			t.Fatalf("parseSize(%v) = %d, %v; want %d", size.in, n, err, size.want)
		}
	}
}

// A field's flag is its name in kebab case, as jsverbs makes it: the inline
// flag and the JSON key both use it.
func TestStdinCamelCaseFlag(t *testing.T) {
	src := verbSource("verbs/index.js", `
function add(eventList) { return JSON.stringify(eventList) + "\n" }
__verb__("add", { output: "text", fields: { eventList: { type: "stdin", format: "lines" } } });
`)
	if out, _, err := runIn(t, src, nil, "add", "--event-list", "a\nb"); err != nil || strings.TrimSpace(out) != `["a","b"]` {
		t.Fatalf("flag: %v %q", err, out)
	}
	if out, _, err := runIn(t, src, piped("c\n"), "add"); err != nil || strings.TrimSpace(out) != `["c"]` {
		t.Fatalf("pipe: %v %q", err, out)
	}
	reg, err := Scan(src)
	if err != nil {
		t.Fatal(err)
	}
	res, err := Run(context.Background(), reg, "add", map[string]any{"event-list": []any{"x"}}, &fake{}, Board{ID: "s-1"}, io.Discard, 0)
	if err != nil || res != "[\"x\"]\n" {
		t.Fatalf("values: %v %#v", err, res)
	}
}

// Through Values (MCP, app.verb), a stdin field is an ordinary JSON value.
func TestStdinValues(t *testing.T) {
	reg, err := Scan(verbSource("verbs/index.js", batchVerb+`
function note(text) { return JSON.stringify(text) + "\n" }
__verb__("note", { output: "text", fields: { text: { type: "stdin", help: "The note" } } });
function cfg(c) { return JSON.stringify(c) + "\n" }
__verb__("cfg", { output: "text", fields: { c: { type: "stdin", format: "json", default: {"a": 1} } } });
function needj(c) { return JSON.stringify(c) + "\n" }
__verb__("needj", { output: "text", fields: { c: { type: "stdin", format: "json", required: true } } });
`))
	if err != nil {
		t.Fatal(err)
	}
	run := func(path string, in map[string]any) (any, error) {
		return Run(context.Background(), reg, path, in, &fake{}, Board{ID: "s-1"}, io.Discard, 0)
	}
	for _, c := range []struct {
		path string
		in   map[string]any
		want string
	}{
		{"batch", map[string]any{"events": []any{map[string]any{"type": "a", "n": json.Number("12345678901234")}}}, `{"events":[{"n":12345678901234,"type":"a"}],"run":null}`},
		{"batch", map[string]any{"events": "{\"type\":\"b\"}\n{\"type\":\"c\"}\n", "run": "r"}, `{"events":[{"type":"b"},{"type":"c"}],"run":"r"}`},
		{"note", map[string]any{"text": "hi"}, `"hi"`},
		{"note", map[string]any{}, `null`},
		{"cfg", map[string]any{"c": "a string is a JSON string"}, `"a string is a JSON string"`},
		{"cfg", map[string]any{"c": []any{true}}, `[true]`},
		{"cfg", map[string]any{}, `{"a":1}`},
		// An explicit null is a JSON value: it is given, so neither the
		// default nor "needs" applies (review of PR #73). For other formats
		// null is "not given".
		{"cfg", map[string]any{"c": nil}, `null`},
		{"needj", map[string]any{"c": nil}, `null`},
		{"note", map[string]any{"text": nil}, `null`},
	} {
		res, err := run(c.path, c.in)
		if err != nil || res != c.want+"\n" {
			t.Fatalf("%s %v: %v %#v, want %s", c.path, c.in, err, res, c.want)
		}
	}
	if _, err := run("batch", map[string]any{}); err == nil || !strings.Contains(err.Error(), "batch needs events (on the command line, NDJSON, one JSON value per line from stdin)") {
		t.Fatalf("required: %v", err)
	}
	if _, err := run("note", map[string]any{"text": 5}); err == nil || !strings.Contains(err.Error(), "note: text: the value: want a string, got a number") {
		t.Fatalf("text number: %v", err)
	}
	if _, err := run("batch", map[string]any{"events": "{bad"}); err == nil || !strings.Contains(err.Error(), "the value, line 1, column 2") {
		t.Fatalf("bad ndjson string: %v", err)
	}
	// The MCP schema types the property.
	verb, _ := Lookup(reg, "batch")
	s, err := InputSchema(reg, verb, nil)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(s)
	for _, want := range []string{`"events":{"description":"Events, one per line. On the command line, read from stdin: NDJSON, one JSON value per line.","items":{},"type":"array"}`, `"required":["events"]`} {
		if !strings.Contains(string(b), want) {
			t.Fatalf("schema lacks %s: %s", want, b)
		}
	}
}

// A TypeScript verb file declares stdin fields the same way.
func TestStdinTypeScript(t *testing.T) {
	src := verbSource("verbs/index.ts", "interface Ev { type: string }\nfunction count(events: Ev[]): string {\n  return events.filter((e: Ev) => e.type === 'a').length + '\\n'\n}\n__verb__(\"count\", { output: \"text\", fields: { events: { type: \"stdin\", format: \"ndjson\" } } });\n")
	if out, errs, err := runIn(t, src, piped("{\"type\":\"a\"}\n{\"type\":\"b\"}\n{\"type\":\"a\"}\n"), "count"); err != nil || strings.TrimSpace(out) != "2" {
		t.Fatalf("ts: %v %q %s", err, out, errs)
	}
}

// A pipe that stays open and sends nothing does not keep a verb waiting
// after its context ends (Ctrl-C, a deadline). Review of PR #73.
func TestStdinReadEndsWithContext(t *testing.T) {
	pr, pw := io.Pipe()
	defer func() { _ = pw.Close() }()
	src := verbSource("verbs/index.js", strings.Replace(echo, "%q", `"text"`, 1))
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	var errw bytes.Buffer
	t0 := time.Now()
	_, err := stdout(t, func() error {
		return Execute(ctx, src, &fake{}, Board{ID: "s-1", Title: "T", Type: "t", App: "t"},
			[]string{"slop", "tl", "T"}, "t's verbs", []string{"echo"}, &errw, &errw, WithStdin(Stdin{R: pr}))
	})
	if err == nil || !strings.Contains(err.Error(), "reading stdin") || !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("want a stdin read that ends with the deadline, got %v (%s)", err, errw.String())
	}
	if d := time.Since(t0); d > 2*time.Second {
		t.Fatalf("the read ended %v after the deadline", d)
	}
}
