package appverbs

// Verb stdin (SLOP3-053): a verb declares at most one field of type "stdin",
// and the CLI reads what the person pipes in into that field only:
//
//	function batch(events, run) { … }
//	__verb__("batch", { fields: {
//	  events: { type: "stdin", format: "ndjson", max: "64MiB", help: "…" },
//	  run: { help: "…" } } })
//
// It is a field type, not a capability: the verb runs on the person's
// machine, and the person consents to the data by piping it. The verb still
// names no path (a file field would let the app's code choose one), and a
// terminal is never read, so a verb cannot prompt for or capture what the
// person types.
//
// jsverbs keeps only the field options it knows, so a stdinParser wraps its
// source parser: it reads each __verb__'s stdin fields (format, max, …) from
// the literal, and rewrites them into optional string fields. The field
// still has its flag (--events), whose text is parsed like stdin; MCP and
// app.verb pass it as a JSON value (Values). The invoker puts the parsed
// value, a native JavaScript value, in place of the string before the call.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/dop251/goja"
	"github.com/go-go-golems/glazed/pkg/cmds/fields"
	"github.com/go-go-golems/glazed/pkg/cmds/schema"
	"github.com/go-go-golems/glazed/pkg/cmds/values"
	"github.com/go-go-golems/go-go-goja/pkg/jsverbs"
)

// The formats a stdin field reads.
const (
	FormatText   = "text"   // one string, the bytes as they are
	FormatLines  = "lines"  // a list of strings, one per line
	FormatJSON   = "json"   // one JSON value
	FormatNDJSON = "ndjson" // a list of JSON values, one per line
)

// Size limits of stdin fields.
const (
	DefaultStdinMax  = 16 << 20 // a whole value, when max is not given
	DefaultRecordMax = 1 << 20  // one record of a stream, when max is not given
	StdinCeiling     = 64 << 20 // the most a verb may declare
)

// StdinField is a verb's stdin field, as its __verb__ declares it.
type StdinField struct {
	Name     string // the parameter's name in JavaScript
	Flag     string // its flag and its key in JSON values: Name in kebab case
	Format   string
	Max      int64 // bytes: the whole input, or one record of a stream
	Required bool
	Default  any // the literal, when HasDefault
	// HasDefault is set when the field declares a default.
	HasDefault bool
	Stream     bool
	Help       string // as declared
}

// what names the format for help and errors.
func (f *StdinField) what() string {
	switch f.Format {
	case FormatLines:
		return "lines of text"
	case FormatJSON:
		return "one JSON value"
	case FormatNDJSON:
		return "NDJSON, one JSON value per line"
	}
	return "text"
}

// placeholder is the inline flag's value in help.
func (f *StdinField) placeholder() string {
	switch f.Format {
	case FormatLines:
		return "<lines>"
	case FormatJSON:
		return "<json>"
	case FormatNDJSON:
		return "<ndjson>"
	}
	return "<text>"
}

// Stdin is the CLI's standard input, for a verb with a stdin field.
type Stdin struct {
	R io.Reader
	// Terminal is set when stdin is a terminal: nothing was piped, and it is
	// never read.
	Terminal bool
}

// stdinParser reads the stdin fields of every __verb__ (and refuses them in
// a __section__), and rewrites them so that jsverbs builds an optional
// string field: the flag that gives the value inline.
type stdinParser struct {
	inner  jsverbs.SourceParser
	fields map[string]map[string]*StdinField // "relPath#function" → field name → field
	errs   []error
}

func newStdinParser() *stdinParser {
	return &stdinParser{inner: jsverbs.DefaultSourceParser(), fields: map[string]map[string]*StdinField{}}
}

func (p *stdinParser) ParseSource(in jsverbs.ParseInput) (*jsverbs.ParsedSource, error) {
	out, err := p.inner.ParseSource(in)
	if err != nil || out == nil {
		return out, err
	}
	for _, item := range out.Items {
		if item.Kind != jsverbs.ParsedItemCall {
			continue
		}
		switch item.Name {
		case jsverbs.VerbSentinel:
			p.verb(in.RelPath, item.Args)
		case jsverbs.SectionSentinel:
			p.section(in.RelPath, item.Args)
		}
	}
	return out, nil
}

// err is the first problem found, or nil.
func (p *stdinParser) err() error {
	if len(p.errs) == 0 {
		return nil
	}
	return p.errs[0]
}

// metadata reads a sentinel's (name, {…}) or ({…}) arguments as jsverbs
// does (namedObjectArgs); nil when they are neither.
func metadata(args []jsverbs.ParsedArg) (string, map[string]any) {
	var name string
	var obj *jsverbs.ParsedArg
	switch len(args) {
	case 1:
		if args[0].Object {
			obj = &args[0]
		}
	case 2:
		if s, ok := args[0].Value.(string); ok && args[0].Err == nil {
			name, obj = s, &args[1]
		}
	}
	if obj == nil || obj.Err != nil {
		return "", nil
	}
	data, _ := obj.Value.(map[string]any)
	return name, data
}

func fieldMap(data map[string]any) map[string]any {
	for _, k := range []string{"fields", "params"} {
		if m, ok := data[k].(map[string]any); ok {
			return m
		}
	}
	return nil
}

func isStdin(raw any) (map[string]any, bool) {
	m, ok := raw.(map[string]any)
	if !ok {
		return nil, false
	}
	t, _ := m["type"].(string)
	return m, strings.EqualFold(strings.TrimSpace(t), "stdin")
}

func (p *stdinParser) verb(relPath string, args []jsverbs.ParsedArg) {
	name, data := metadata(args)
	if data == nil {
		return
	}
	if name == "" {
		for _, k := range []string{"function", "name"} {
			if s, ok := data[k].(string); ok && strings.TrimSpace(s) != "" {
				name = s
				break
			}
		}
	}
	name = strings.TrimSpace(name)
	key := relPath + "#" + name
	delete(p.fields, key) // the last __verb__ of a function wins, as in jsverbs
	for fname, raw := range fieldMap(data) {
		m, ok := isStdin(raw)
		if !ok {
			continue
		}
		f, err := stdinField(fname, m)
		if err != nil {
			p.errs = append(p.errs, fmt.Errorf("%s: --%s: %w", key, cliName(fname), err))
			continue
		}
		if p.fields[key] == nil {
			p.fields[key] = map[string]*StdinField{}
		}
		p.fields[key][fname] = f
		// What jsverbs and Glazed see: an optional string flag.
		for _, k := range []string{"required", "default", "format", "max", "stream"} {
			delete(m, k)
		}
		m["type"] = "string"
	}
}

func (p *stdinParser) section(relPath string, args []jsverbs.ParsedArg) {
	name, data := metadata(args)
	if data == nil {
		return
	}
	for fname, raw := range fieldMap(data) {
		if _, ok := isStdin(raw); ok {
			p.errs = append(p.errs, fmt.Errorf("%s: section %s: --%s: a stdin field belongs in one verb's fields, not in a section (sections are shared between verbs)", relPath, name, cliName(fname)))
		}
	}
}

// stdinField reads one field literal of type stdin.
func stdinField(name string, m map[string]any) (*StdinField, error) {
	for _, k := range []string{"argument", "arg", "bind", "section", "choices"} {
		if v, ok := m[k]; ok && v != nil && v != false {
			what := k
			if k == "arg" || k == "argument" {
				what = "argument (stdin is not a positional word)"
			}
			return nil, fmt.Errorf("a stdin field takes no %s", what)
		}
	}
	f := &StdinField{Name: name, Flag: cliName(name), Format: FormatText}
	if s, ok := m["help"].(string); ok {
		f.Help = strings.TrimSpace(s)
	} else if s, ok := m["description"].(string); ok {
		f.Help = strings.TrimSpace(s)
	}
	if v, ok := m["format"]; ok && v != nil {
		s, _ := v.(string)
		switch s = strings.ToLower(strings.TrimSpace(s)); s {
		case FormatText, FormatLines, FormatJSON, FormatNDJSON:
			f.Format = s
		default:
			return nil, fmt.Errorf("format %v is not one of text, lines, json, ndjson", v)
		}
	}
	f.Required, _ = m["required"].(bool)
	f.Stream, _ = m["stream"].(bool)
	if f.Stream && f.Format != FormatLines && f.Format != FormatNDJSON {
		return nil, fmt.Errorf("stream: true reads records: give format lines or ndjson, not %s", f.Format)
	}
	f.Max = DefaultStdinMax
	if f.Stream {
		f.Max = DefaultRecordMax
	}
	if v, ok := m["max"]; ok && v != nil {
		n, err := parseSize(v)
		if err != nil {
			return nil, err
		}
		if n > StdinCeiling {
			return nil, fmt.Errorf("max %s is over the ceiling of %s (for longer input, stream: true reads it record by record)", formatSize(n), formatSize(StdinCeiling))
		}
		f.Max = n
	}
	if v, ok := m["default"]; ok {
		f.Default, f.HasDefault = v, true
		if _, err := f.fromValue(v, "its default"); err != nil {
			return nil, err
		}
	}
	return f, nil
}

var sizeRe = regexp.MustCompile(`^(\d+(?:\.\d+)?)\s*([kmg]?)(i?)(b?)$`)

// parseSize reads a size: a number of bytes, or "512KiB", "16MiB", "1GB"
// (KiB, MiB, GiB and bare K, M, G are powers of 1024; KB, MB, GB of 1000).
func parseSize(v any) (int64, error) {
	var n float64
	switch x := v.(type) {
	case float64:
		n = x
	case int64:
		n = float64(x)
	case int:
		n = float64(x)
	case string:
		m := sizeRe.FindStringSubmatch(strings.ToLower(strings.TrimSpace(x)))
		if m == nil {
			return 0, fmt.Errorf("max %q is not a size: give bytes, or a number with KiB, MiB or GiB (\"16MiB\")", x)
		}
		n, _ = strconv.ParseFloat(m[1], 64)
		base := 1024.0
		if m[2] != "" && m[3] == "" && m[4] == "b" {
			base = 1000
		}
		switch m[2] {
		case "k":
			n *= base
		case "m":
			n *= base * base
		case "g":
			n *= base * base * base
		}
	default:
		return 0, fmt.Errorf("max %v is not a size: give bytes, or a string such as \"16MiB\"", v)
	}
	if n < 1 || n != math.Trunc(n) || n > math.MaxInt64/2 {
		return 0, fmt.Errorf("max %v is not a whole number of bytes above 0", v)
	}
	return int64(n), nil
}

// formatSize writes n bytes as the help shows them: 16MiB, 1.5KiB, 300B.
func formatSize(n int64) string {
	for _, u := range []struct {
		name string
		size int64
	}{{"GiB", 1 << 30}, {"MiB", 1 << 20}, {"KiB", 1 << 10}} {
		if n >= u.size {
			return strconv.FormatFloat(float64(n)/float64(u.size), 'f', -1, 64) + u.name
		}
	}
	return strconv.FormatInt(n, 10) + "B"
}

// cliName is a field's flag name: jsverbs' cliFieldName (kebab case), which
// it does not export. TestStdinCamelCaseFlag checks they agree.
func cliName(name string) string {
	s := filepath.ToSlash(strings.TrimSpace(name))
	if s == "" {
		return ""
	}
	var out []rune
	var prevLower bool
	for i, r := range s {
		switch {
		case r == '/' || r == '_' || r == ' ':
			if len(out) > 0 && out[len(out)-1] != '-' {
				out = append(out, '-')
			}
			prevLower = false
		case r >= 'A' && r <= 'Z':
			if i > 0 && prevLower && out[len(out)-1] != '-' {
				out = append(out, '-')
			}
			out = append(out, r+'a'-'A')
			prevLower = false
		default:
			out = append(out, r)
			prevLower = (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9')
		}
	}
	return strings.Trim(strings.ReplaceAll(string(out), "--", "-"), "-")
}

// stdinHelp says, in each stdin field's flag help and in its verb's help,
// that the field is read from stdin, in which format and up to what size.
func stdinHelp(r *Registry) {
	for v, f := range r.stdin {
		if fs := v.Fields[f.Name]; fs != nil {
			fs.Help = strings.TrimSpace(fs.Help + " (stdin, " + f.Format + ")")
		}
		var b strings.Builder
		if f.Stream {
			fmt.Fprintf(&b, "Stdin: --%s is streamed from standard input: %s, each at most %s, until the input ends (Ctrl-C ends it too; a second Ctrl-C stops).", f.Flag, f.what(), formatSize(f.Max))
		} else {
			fmt.Fprintf(&b, "Stdin: --%s is read from standard input: %s, at most %s.", f.Flag, f.what(), formatSize(f.Max))
		}
		fmt.Fprintf(&b, "\nPipe it in or redirect a file (… | slop … %s, or %s < file); --%s '%s' gives it inline, and stdin is then not read. A terminal is never read.", v.Name, v.Name, f.Flag, f.placeholder())
		if f.Required {
			b.WriteString(" Required.")
		}
		long := strings.TrimSpace(v.Long)
		if long == "" {
			long = v.Short
		}
		v.Long = long + "\n\n" + b.String()
	}
}

// input is a stdin field's value before it becomes JavaScript.
type input struct {
	text    *string   // format text
	value   string    // format json: the value's JSON text
	records []string  // lines and ndjson: each record's JSON text
	live    io.Reader // a stream's stdin, not read yet
}

// errEmpty marks an input with nothing in it.
var errEmpty = errors.New("empty")

// parse reads data in the field's format; where names the source in errors
// ("stdin", "--events").
func (f *StdinField) parse(data []byte, where string) (*input, error) {
	if int64(len(data)) > f.Max {
		return nil, fmt.Errorf("%s is over %s, the verb's max (split the input)", where, formatSize(f.Max))
	}
	switch f.Format {
	case FormatJSON:
		v, err := oneJSON(data)
		if errors.Is(err, errEmpty) {
			return nil, fmt.Errorf("%s is empty: format json takes one JSON value", where)
		}
		if err != nil {
			return nil, fmt.Errorf("%s, %w", where, err)
		}
		return &input{value: v}, nil
	case FormatLines, FormatNDJSON:
		recs := []string{}
		for i, line := range splitLines(data) {
			rec, err := f.record(line)
			if errors.Is(err, errEmpty) {
				continue
			}
			if err != nil {
				return nil, fmt.Errorf("%s, line %d%w", where, i+1, err)
			}
			recs = append(recs, rec)
		}
		return &input{records: recs}, nil
	}
	if !utf8.Valid(data) {
		return nil, fmt.Errorf("%s is not UTF-8 text (byte %d)", where, invalidAt(data))
	}
	s := string(data)
	return &input{text: &s}, nil
}

// record is one line of a lines or ndjson input as JSON text; errEmpty for
// a blank NDJSON line, which is skipped. An error starts with the
// punctuation that follows "line N" in a message.
func (f *StdinField) record(line []byte) (string, error) {
	if f.Format == FormatLines {
		if !utf8.Valid(line) {
			return "", fmt.Errorf(": not UTF-8 text (byte %d)", invalidAt(line)+1)
		}
		b, _ := json.Marshal(string(line))
		return string(b), nil
	}
	v, err := oneJSON(line)
	var je *jsonError
	if errors.As(err, &je) {
		return "", fmt.Errorf(", column %d: %s", je.col, je.msg)
	}
	return v, err
}

// splitLines splits on \n, drops a \r before it, and drops the empty line
// after a final newline.
func splitLines(data []byte) [][]byte {
	if len(data) == 0 {
		return nil
	}
	lines := bytes.Split(data, []byte("\n"))
	if len(lines[len(lines)-1]) == 0 {
		lines = lines[:len(lines)-1]
	}
	for i, l := range lines {
		lines[i] = bytes.TrimSuffix(l, []byte("\r"))
	}
	return lines
}

func invalidAt(b []byte) int {
	for i := 0; i < len(b); {
		r, n := utf8.DecodeRune(b[i:])
		if r == utf8.RuneError && n <= 1 {
			return i
		}
		i += n
	}
	return len(b)
}

// jsonError is where a JSON value is wrong, 1-based, within what was
// checked.
type jsonError struct {
	line, col int
	msg       string
}

func (e *jsonError) Error() string {
	return fmt.Sprintf("line %d, column %d: %s", e.line, e.col, e.msg)
}

// oneJSON checks that data is exactly one JSON value (whitespace around it
// allowed) and returns it: errEmpty for nothing but whitespace, a *jsonError
// for the rest.
func oneJSON(data []byte) (string, error) {
	if len(bytes.TrimSpace(data)) == 0 {
		return "", errEmpty
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	var raw json.RawMessage
	if err := dec.Decode(&raw); err != nil {
		var se *json.SyntaxError
		switch {
		case errors.As(err, &se):
			return "", at(data, se.Offset, strings.TrimPrefix(se.Error(), "json: "))
		case errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, io.EOF):
			return "", at(data, int64(len(data))+1, "unexpected end of JSON input")
		}
		return "", err
	}
	off := dec.InputOffset()
	if rest := bytes.TrimLeft(data[off:], " \t\r\n"); len(rest) > 0 {
		return "", at(data, int64(len(data)-len(rest))+1, "more than one JSON value (format json takes one; ndjson takes one per line)")
	}
	return string(raw), nil
}

// at is the jsonError for the offset-th byte of data (1-based; one past
// the end for an input cut short).
func at(data []byte, offset int64, msg string) *jsonError {
	offset = max(1, min(offset, int64(len(data))+1))
	before := data[:offset-1]
	nl := bytes.LastIndexByte(before, '\n')
	return &jsonError{line: bytes.Count(before, []byte("\n")) + 1, col: int(offset) - nl - 1, msg: msg}
}

// fromValue converts a JSON value (MCP, app.verb, a default) into an input:
// text takes a string; lines an array of strings, or a string split into
// lines; json any value; ndjson an array, or a string parsed as NDJSON.
func (f *StdinField) fromValue(v any, where string) (*input, error) {
	if s, ok := v.(string); ok {
		switch f.Format {
		case FormatText, FormatLines, FormatNDJSON:
			return f.parse([]byte(s), where)
		}
	}
	switch f.Format {
	case FormatText:
		return nil, fmt.Errorf("%s: want a string, got %s", where, jsonKind(v))
	case FormatJSON:
		b, err := json.Marshal(v)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", where, err)
		}
		return &input{value: string(b)}, nil
	}
	list, ok := v.([]any)
	if !ok {
		want := "a list of JSON values"
		if f.Format == FormatLines {
			want = "a list of strings"
		}
		return nil, fmt.Errorf("%s: want %s (or a string), got %s", where, want, jsonKind(v))
	}
	recs := make([]string, 0, len(list))
	for i, e := range list {
		if f.Format == FormatLines {
			if _, ok := e.(string); !ok {
				return nil, fmt.Errorf("%s: want a list of strings, got %s at %d", where, jsonKind(e), i)
			}
		}
		b, err := json.Marshal(e)
		if err != nil {
			return nil, fmt.Errorf("%s: %d: %w", where, i, err)
		}
		recs = append(recs, string(b))
	}
	return &input{records: recs}, nil
}

// schema is the field as a JSON Schema property, for MCP tools.
func (f *StdinField) schema() map[string]any {
	p := map[string]any{}
	switch f.Format {
	case FormatText:
		p["type"] = "string"
	case FormatLines:
		p["type"], p["items"] = "array", map[string]any{"type": "string"}
	case FormatNDJSON:
		p["type"], p["items"] = "array", map[string]any{}
	}
	desc := "On the command line, read from stdin: " + f.what() + "."
	if f.Help != "" {
		desc = f.Help + ". " + desc
	}
	p["description"] = desc
	if f.HasDefault {
		p["default"] = f.Default
	}
	return p
}

func jsonKind(v any) string {
	switch v.(type) {
	case nil:
		return "null"
	case string:
		return "a string"
	case bool:
		return "a boolean"
	case []any:
		return "a list"
	case map[string]any:
		return "an object"
	}
	return "a number"
}

// fromStdin reads the field's value from the CLI's stdin: nil when nothing
// was piped (a terminal, no stdin, or an empty pipe; empty says which).
// The read ends with ctx too: a producer that keeps the pipe open and
// writes nothing must not outlive Ctrl-C or a deadline. A read of a pipe
// cannot be interrupted, so the reading goroutine is left to the read: the
// command is ending, and nothing reads what it gets.
func (f *StdinField) fromStdin(ctx context.Context, in *Stdin) (*input, bool, error) {
	if in == nil || in.R == nil || in.Terminal {
		return nil, false, nil
	}
	type read struct {
		data []byte
		err  error
	}
	got := make(chan read, 1)
	go func() {
		data, err := io.ReadAll(io.LimitReader(in.R, f.Max+1))
		got <- read{data, err}
	}()
	var r read
	select {
	case r = <-got:
	case <-ctx.Done():
		return nil, false, fmt.Errorf("reading stdin: %w", context.Cause(ctx))
	}
	data, err := r.data, r.err
	if err != nil {
		return nil, false, fmt.Errorf("reading stdin: %w", err)
	}
	if len(data) == 0 {
		return nil, true, nil
	}
	inp, err := f.parse(data, "stdin")
	return inp, false, err
}

// resolve is the value the verb gets, on the command line: the inline flag
// (stdin then stays unread), what was piped, the default, or nil (null).
// verb and cmd name it in messages ("batch", "slop tap lab batch").
func (f *StdinField) resolve(ctx context.Context, cur any, in *Stdin, verb, cmd string) (*input, error) {
	wrap := func(inp *input, err error) (*input, error) {
		if err != nil {
			return nil, fmt.Errorf("%s: --%s: %w", verb, f.Flag, err)
		}
		return inp, nil
	}
	switch v := cur.(type) {
	case *input: // from Values
		return v, nil
	case string: // the inline flag
		return wrap(f.parse([]byte(v), "the value"))
	}
	if f.Stream && in != nil && in.R != nil && !in.Terminal {
		return &input{live: in.R}, nil // read as the verb asks (stream.go)
	}
	inp, empty, err := f.fromStdin(ctx, in)
	if err != nil || inp != nil {
		return wrap(inp, err)
	}
	if f.Required {
		state := "there is no stdin"
		switch {
		case empty:
			state = "stdin was empty"
		case in != nil && in.Terminal:
			state = "stdin is a terminal"
		}
		return nil, fmt.Errorf("%s reads --%s from stdin (%s), and %s: pipe it in (… | %s), redirect a file (%s < file), or pass --%s '%s'",
			verb, f.Flag, f.what(), state, cmd, cmd, f.Flag, f.placeholder())
	}
	if f.HasDefault {
		return wrap(f.fromValue(f.Default, "its default"))
	}
	return nil, nil
}

// toJS makes the value the verb's parameter gets: a string, or native
// JavaScript values (objects keep their keys' order, unlike wrapped Go
// maps).
func (f *StdinField) toJS(vm *goja.Runtime, inp *input) (goja.Value, error) {
	if inp == nil {
		return goja.Null(), nil
	}
	if inp.text != nil {
		return vm.ToValue(*inp.text), nil
	}
	if f.Format == FormatJSON {
		return jsonValue(vm, inp.value)
	}
	items := make([]any, len(inp.records))
	for i, r := range inp.records {
		v, err := jsonValue(vm, r)
		if err != nil {
			return nil, err
		}
		items[i] = v
	}
	return vm.NewArray(items...), nil
}

// jsonValue builds the JavaScript value of JSON text (already checked by
// oneJSON, so nested at most 10000 deep) as JSON.parse would, without
// calling into the VM: a stream's next() runs inside goja's for-await step,
// where a nested call would change the VM's stack under it.
func jsonValue(vm *goja.Runtime, src string) (goja.Value, error) {
	dec := json.NewDecoder(strings.NewReader(src))
	dec.UseNumber()
	return buildJSON(vm, dec)
}

func buildJSON(vm *goja.Runtime, dec *json.Decoder) (goja.Value, error) {
	tok, err := dec.Token()
	if err != nil {
		return nil, err
	}
	switch t := tok.(type) {
	case json.Delim:
		if t == '[' {
			items := []any{}
			for dec.More() {
				v, err := buildJSON(vm, dec)
				if err != nil {
					return nil, err
				}
				items = append(items, v)
			}
			_, err := dec.Token()
			return vm.NewArray(items...), err
		}
		o := vm.NewObject()
		for dec.More() {
			k, err := dec.Token()
			if err != nil {
				return nil, err
			}
			v, err := buildJSON(vm, dec)
			if err != nil {
				return nil, err
			}
			// an own property, as JSON.parse makes: "__proto__" too
			if err := o.DefineDataProperty(k.(string), v, goja.FLAG_TRUE, goja.FLAG_TRUE, goja.FLAG_TRUE); err != nil {
				return nil, err
			}
		}
		_, err := dec.Token()
		return o, err
	case json.Number:
		f, err := t.Float64()
		if err != nil {
			return nil, err
		}
		return vm.ToValue(f), nil
	case string:
		return vm.ToValue(t), nil
	case bool:
		return vm.ToValue(t), nil
	}
	return goja.Null(), nil
}

// setValue puts v in the parsed values as the field's value, adding the
// field when the flag was not given.
func setValue(r *Registry, verb *jsverbs.VerbSpec, parsed *values.Values, name string, v any) error {
	if fv, ok := parsed.GetField(schema.DefaultSlug, name); ok && fv != nil {
		fv.Value = v
		return nil
	}
	desc, err := r.CommandDescriptionForVerb(verb)
	if err != nil {
		return err
	}
	sec, ok := desc.Schema.Get(schema.DefaultSlug)
	if !ok {
		return fmt.Errorf("%s has no default section", verb.FullPath())
	}
	def, ok := sec.GetDefinitions().Get(name)
	if !ok {
		return fmt.Errorf("%s has no field %s", verb.FullPath(), name)
	}
	parsed.GetOrCreate(sec).Fields.Set(name, &fields.FieldValue{Definition: def, Value: v})
	return nil
}

// current is the field's value in the parsed values, or nil.
func current(parsed *values.Values, name string) any {
	if parsed == nil {
		return nil
	}
	if fv, ok := parsed.GetField(schema.DefaultSlug, name); ok && fv != nil {
		return fv.Value
	}
	return nil
}
