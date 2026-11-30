package jseval

import (
	"encoding/json"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// pipeWorker runs Serve in this process over pipes: the test is the
// server.
type pipeWorker struct {
	t    *testing.T
	in   *io.PipeWriter
	out  *Reader
	w    *Writer
	done chan error
	job  int64
}

func startServe(t *testing.T) *pipeWorker {
	t.Helper()
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	p := &pipeWorker{t: t, in: inW, out: NewReader(outR, MaxMessage+1<<20), w: NewWriter(inW), done: make(chan error, 1)}
	go func() {
		err := Serve(inR, outW)
		_ = outW.Close()
		p.done <- err
	}()
	t.Cleanup(func() { _ = inW.Close() })
	return p
}

var testLimits = Limits{TimeoutMs: 2000, Calls: 1000, Logs: 1000, LogBytes: 1 << 20, ValueBytes: MaxMessage}

var testVerbs = []VerbInfo{{Name: "store.ls", Group: "store", Short: "ls"}, {Name: "whoami", Group: "whoami", Short: "whoami"}}

func (p *pipeWorker) send(source string, args any, lim Limits) int64 {
	p.t.Helper()
	p.job++
	a, _ := json.Marshal(args)
	if err := p.w.Send(&Msg{T: MsgJob, Job: p.job, Source: source, Args: a, Verbs: testVerbs, Limits: &lim}); err != nil {
		p.t.Fatal(err)
	}
	return p.job
}

func (p *pipeWorker) next() *Msg {
	p.t.Helper()
	m, err := p.out.Next()
	if err != nil {
		p.t.Fatalf("read from the worker: %v", err)
	}
	return m
}

// result reads until done, answering calls with answer.
func (p *pipeWorker) result(answer func(*Msg) *Msg) (*Msg, []string) {
	p.t.Helper()
	var logs []string
	for {
		m := p.next()
		switch m.T {
		case MsgLog:
			logs = append(logs, m.Line)
		case MsgCall:
			if err := p.w.Send(answer(m)); err != nil {
				p.t.Fatal(err)
			}
		case MsgDone:
			return m, logs
		default:
			p.t.Fatalf("unexpected message %+v", m)
		}
	}
}

func TestServeRunsAJob(t *testing.T) {
	p := startServe(t)
	p.send(`console.log('n', args.n, {a: 1}); const s = slop.store.ls({mine: true}); return {s, me: slop.whoami()}`, map[string]any{"n": 2}, testLimits)
	var calls []string
	done, logs := p.result(func(m *Msg) *Msg {
		calls = append(calls, m.Verb+" "+string(m.Args))
		v := `["inbox"]`
		if m.Verb == "whoami" {
			v = `{"id":"usr_1"}`
		}
		return &Msg{T: MsgRet, Job: m.Job, N: m.N, Value: json.RawMessage(v)}
	})
	if done.Error != nil || string(done.Value) != `{"s":["inbox"],"me":{"id":"usr_1"}}` {
		t.Fatalf("done = %+v %s", done.Error, done.Value)
	}
	if strings.Join(calls, ";") != `store.ls {"mine":true};whoami {}` {
		t.Fatalf("calls = %v", calls)
	}
	if len(logs) != 1 || logs[0] != `n 2 {"a":1}` {
		t.Fatalf("logs = %v", logs)
	}
}

func TestServeVerbErrors(t *testing.T) {
	p := startServe(t)
	deny := func(m *Msg) *Msg {
		return &Msg{T: MsgErr, Job: m.Job, N: m.N, Error: &verbs.Error{Code: "permission_denied", Message: "no", Trace: []string{"a", "b"}}}
	}
	// caught: .code, .trace
	p.send(`try { slop.store.ls({}) } catch (e) { return [e.code, e.message, e.trace] }`, nil, testLimits)
	if done, _ := p.result(deny); string(done.Value) != `["permission_denied","no",["a","b"]]` {
		t.Fatalf("caught = %s %+v", done.Value, done.Error)
	}
	// uncaught: the verb's code and message (its trace is not kept, as
	// before SLOP3-029: Throw sets a []string that evalError does not read)
	p.send(`slop.store.ls({})`, nil, testLimits)
	if done, _ := p.result(deny); done.Error == nil || done.Error.Code != "permission_denied" || done.Error.Message != "no" {
		t.Fatalf("uncaught = %+v", done.Error)
	}
	// a JavaScript error, with its line
	p.send("\nnull.x", nil, testLimits)
	if done, _ := p.result(deny); done.Error == nil || done.Error.Code != "eval_error" || !strings.Contains(done.Error.Message, "eval.js:2") {
		t.Fatalf("js error = %+v", done.Error)
	}
	// not one object of arguments: refused in the worker, no call
	p.send(`slop.store.ls(3)`, nil, testLimits)
	if done, _ := p.result(deny); done.Error == nil || done.Error.Code != "invalid_argument" {
		t.Fatalf("bad args = %+v", done.Error)
	}
}

func TestFreshRuntimePerJob(t *testing.T) {
	p := startServe(t)
	p.send(`globalThis.leak = 42; Object.prototype.poisoned = 1; return leak`, nil, testLimits)
	if done, _ := p.result(nil); string(done.Value) != `42` {
		t.Fatalf("first = %s %+v", done.Value, done.Error)
	}
	p.send(`return [typeof leak, ({}).poisoned === undefined]`, nil, testLimits)
	if done, _ := p.result(nil); string(done.Value) != `["undefined",true]` {
		t.Fatalf("second job saw the first's globals: %s %+v", done.Value, done.Error)
	}
}

func TestServeLimits(t *testing.T) {
	p := startServe(t)
	lim := testLimits
	lim.Calls, lim.Logs, lim.ValueBytes, lim.TimeoutMs = 3, 2, 100, 300
	ok := func(m *Msg) *Msg { return &Msg{T: MsgRet, Job: m.Job, N: m.N} }
	// the fourth call throws quota_exceeded, without asking the server
	p.send(`let n = 0; try { for (;;) { slop.whoami(); n++ } } catch (e) { return [n, e.code] }`, nil, lim)
	if done, _ := p.result(ok); string(done.Value) != `[3,"quota_exceeded"]` {
		t.Fatalf("calls = %s %+v", done.Value, done.Error)
	}
	// logs past the cap are dropped
	p.send(`for (let i = 0; i < 10; i++) console.log(i)`, nil, lim)
	if _, logs := p.result(ok); len(logs) != 2 {
		t.Fatalf("logs = %v", logs)
	}
	// a result over the cap
	p.send(`return 'x'.repeat(200)`, nil, lim)
	if done, _ := p.result(ok); done.Error == nil || done.Error.Code != "invalid_argument" || done.Value != nil {
		t.Fatalf("big value = %+v", done.Error)
	}
	// the worker's own timer ends a JavaScript loop
	start := time.Now()
	p.send(`for (;;) {}`, nil, lim)
	if done, _ := p.result(ok); done.Error == nil || done.Error.Code != "unavailable" || done.Error.Message != "eval timed out" {
		t.Fatalf("loop = %+v", done.Error)
	}
	if d := time.Since(start); d > 2*time.Second {
		t.Fatalf("the loop ran %v", d)
	}
}

func TestServeTypeScript(t *testing.T) {
	p := startServe(t)
	src := "const n: number = args.n;\nreturn n * 2"
	p.send(src, map[string]any{"n": 21}, testLimits)
	if done, _ := p.result(nil); done.Error == nil || done.Error.Code != "eval_error" {
		t.Fatalf("TypeScript as JavaScript = %s %+v", done.Value, done.Error)
	}
	// the same source with ts: its types are removed, in the worker
	p.job++
	a, _ := json.Marshal(map[string]any{"n": 21})
	_ = p.w.Send(&Msg{T: MsgJob, Job: p.job, Source: src, Args: a, TS: true, Verbs: testVerbs, Limits: &testLimits})
	if done, _ := p.result(nil); string(done.Value) != `42` {
		t.Fatalf("TypeScript = %s %+v", done.Value, done.Error)
	}
}

func TestServeRefusesAWrongReply(t *testing.T) {
	p := startServe(t)
	p.send(`return slop.whoami()`, nil, testLimits)
	m := p.next()
	if m.T != MsgCall {
		t.Fatalf("got %+v", m)
	}
	_ = p.w.Send(&Msg{T: MsgRet, Job: m.Job + 1, N: m.N})
	if err := <-p.done; err == nil || !strings.Contains(err.Error(), "expected the reply") {
		t.Fatalf("Serve = %v", err)
	}
}

func TestServeEndsWithItsInput(t *testing.T) {
	p := startServe(t)
	_ = p.in.Close()
	if err := <-p.done; err != nil {
		t.Fatalf("Serve = %v", err)
	}
}

func TestReaderRefusesALongLine(t *testing.T) {
	r := NewReader(strings.NewReader(`{"t":"log","line":"`+strings.Repeat("x", 300)+`"}`+"\n"+`{"t":"done"}`+"\n"), 100)
	if _, err := r.Next(); err != ErrTooLong {
		t.Fatalf("long line: %v", err)
	}
	r = NewReader(strings.NewReader(`{"t":"done","job":1}`+"\n"), 100)
	if m, err := r.Next(); err != nil || m.T != MsgDone || m.Job != 1 {
		t.Fatalf("short line: %+v %v", m, err)
	}
	if _, err := r.Next(); err != io.EOF {
		t.Fatalf("end: %v", err)
	}
}
