//go:build unix

package jseval

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// The re-exec pattern (SLOP3-029 §13): the test binary is the worker when
// SLOP_EVAL_WORKER_TEST is set. "1" is a real worker; the other values are
// fake workers that break the protocol, or report what they see.
func TestMain(m *testing.M) {
	if mode := os.Getenv("SLOP_EVAL_WORKER_TEST"); mode != "" {
		args := os.Args[1:]
		if mode == "1" {
			if err := WorkerMain(args); err != nil {
				fmt.Fprintln(os.Stderr, err)
				os.Exit(1)
			}
			os.Exit(0)
		}
		fakeWorker(mode, args)
		os.Exit(0)
	}
	os.Exit(m.Run())
}

// fakeWorker is limited as a worker is, reads one job and answers it as
// mode says.
func fakeWorker(mode string, args []string) {
	if _, err := WorkerSetup(args); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	rd := NewReader(os.Stdin, MaxMessage*2)
	w := NewWriter(os.Stdout)
	job, err := rd.Next()
	if err != nil {
		os.Exit(1)
	}
	if mode == "flood" {
		floodWorker(rd, w, job)
	}
	switch mode {
	case "probe":
		_ = w.Send(&Msg{T: MsgDone, Job: job.Job, Value: probe()})
		_, _ = rd.Next() // wait for the server to close stdin
	case "other-job":
		_ = w.Send(&Msg{T: MsgCall, Job: job.Job + 1, N: 1, Verb: "whoami", Args: json.RawMessage(`{}`)})
	case "unknown-verb":
		_ = w.Send(&Msg{T: MsgCall, Job: job.Job, N: 1, Verb: "secret.read", Args: json.RawMessage(`{}`)})
	case "out-of-order":
		_ = w.Send(&Msg{T: MsgCall, Job: job.Job, N: 2, Verb: "whoami", Args: json.RawMessage(`{}`)})
	case "unknown-type":
		_ = w.Send(&Msg{T: "principal", Job: job.Job})
	case "not-json":
		_, _ = os.Stdout.WriteString("this is not a message\n")
	case "long-line":
		_, _ = os.Stdout.WriteString(`{"t":"done","job":1,"value":"` + strings.Repeat("x", 2<<20) + `"}` + "\n")
	case "exit-7":
		os.Exit(7)
	}
	time.Sleep(10 * time.Second) // until the server kills it
}

// floodWorker answers each job by its source: "violate" sends a message
// the protocol does not allow and thousands of logs at once, "flood" logs
// until it is killed, anything else is done with 1. The logs are far more
// than the pool's 16 buffered messages: a server that stops reading must
// still reap the worker.
func floodWorker(rd *Reader, w *Writer, job *Msg) {
	for {
		switch job.Source {
		case "violate":
			// One write, so that the pipe holds far more than 16 messages
			// behind the violation however soon the server kills it.
			var b strings.Builder
			fmt.Fprintf(&b, `{"t":"principal","job":%d}`+"\n", job.Job)
			for i := 0; i < 10000; i++ {
				fmt.Fprintf(&b, `{"t":"log","job":%d,"line":"flood"}`+"\n", job.Job)
			}
			_, _ = os.Stdout.WriteString(b.String())
			time.Sleep(10 * time.Second)
		case "flood":
			for {
				if w.Send(&Msg{T: MsgLog, Job: job.Job, Line: "flood"}) != nil {
					os.Exit(1)
				}
			}
		default:
			_ = w.Send(&Msg{T: MsgDone, Job: job.Job, Value: json.RawMessage("1")})
		}
		var err error
		if job, err = rd.Next(); err != nil {
			os.Exit(0)
		}
	}
}

// probe is what a worker sees: its environment, working directory, open
// files and limits.
func probe() json.RawMessage {
	wd, _ := os.Getwd()
	entries, _ := os.ReadDir(wd)
	fds := map[string]string{}
	if d, err := os.Open("/proc/self/fd"); err == nil {
		names, _ := d.Readdirnames(-1)
		for _, n := range names {
			if n == fmt.Sprint(d.Fd()) {
				continue // the listing itself
			}
			target, _ := os.Readlink(filepath.Join("/proc/self/fd", n))
			fds[n] = target
		}
		_ = d.Close()
	}
	lim := map[string][2]uint64{}
	for name, res := range map[string]int{"data": syscall.RLIMIT_DATA, "cpu": syscall.RLIMIT_CPU, "nofile": syscall.RLIMIT_NOFILE, "fsize": syscall.RLIMIT_FSIZE, "core": syscall.RLIMIT_CORE} {
		var l syscall.Rlimit
		_ = syscall.Getrlimit(res, &l)
		lim[name] = [2]uint64{l.Cur, l.Max}
	}
	oom, _ := os.ReadFile("/proc/self/oom_score_adj")
	b, _ := json.Marshal(map[string]any{"env": os.Environ(), "wd": wd, "entries": len(entries), "fds": fds, "limits": lim, "oom": strings.TrimSpace(string(oom))})
	return b
}

func testPool(t *testing.T, mode string, change func(*Config)) *Pool {
	t.Helper()
	cfg := Config{Command: Command{Path: os.Args[0], Env: []string{"SLOP_EVAL_WORKER_TEST=" + mode}},
		Workers: 2, Idle: 0, MemoryMB: 128, Timeout: 2 * time.Second, CPUMargin: time.Second}
	if change != nil {
		change(&cfg)
	}
	p, err := NewPool(cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(p.Close)
	return p
}

var whoamiVerbs = []VerbInfo{{Name: "whoami", Group: "whoami", Short: "whoami"}, {Name: "store.ls", Group: "store", Short: "ls"}}

func answer(ctx context.Context, verb string, args map[string]any) (any, error) {
	if verb == "store.ls" {
		return nil, verbs.Errf("permission_denied", "not yours")
	}
	return map[string]any{"id": "usr_1", "args": args}, nil
}

func code(t *testing.T, err error) string {
	t.Helper()
	if err == nil {
		return ""
	}
	return verbs.AsError(err).Code
}

func TestPoolRunsAJob(t *testing.T) {
	p := testPool(t, "1", nil)
	res, err := p.Run(context.Background(), Job{Source: "console.log('hi', args.n); const me = slop.whoami({x: 1});\ntry { slop.store.ls() } catch (e) { return [me.id, me.args, e.code] }",
		Args: map[string]any{"n": 3}, Verbs: whoamiVerbs}, answer)
	if err != nil {
		t.Fatal(err)
	}
	m := res.(map[string]any)
	got, _ := json.Marshal(m)
	if string(got) != `{"logs":["hi 3"],"result":["usr_1",{"x":1},"permission_denied"]}` {
		t.Fatalf("result = %s", got)
	}
	// the worker is reused: one process, two jobs
	if _, err := p.Run(context.Background(), Job{Source: "return 1", Verbs: whoamiVerbs}, answer); err != nil {
		t.Fatal(err)
	}
	if s := p.Stats(); s.Started != 1 || s.Idle != 1 {
		t.Fatalf("stats = %+v", s)
	}
	// an uncaught verb error keeps its code, and the logs
	_, err = p.Run(context.Background(), Job{Source: "console.log('before'); slop.store.ls({})", Verbs: whoamiVerbs}, answer)
	if e := verbs.AsError(err); e.Code != "permission_denied" || len(e.Extra.(map[string]any)["logs"].([]string)) != 1 {
		t.Fatalf("uncaught = %+v", e)
	}
}

// TestWorkerEnvironment: the worker has only the variables the pool gives
// it, an empty directory of its own, and no file of the server's.
func TestWorkerEnvironment(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("reads /proc")
	}
	// A file this process holds open, which the worker must not have.
	held, err := os.Create(filepath.Join(t.TempDir(), "server-secret.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer held.Close()
	// And one without close-on-exec, as a server inherits from whatever
	// started it (dup does not set FD_CLOEXEC): os/exec alone would pass it on.
	inherited, err := syscall.Dup(int(held.Fd()))
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.Close(inherited)
	t.Setenv("SLOP_TEST_SECRET", "must-not-leak")
	p := testPool(t, "probe", nil)
	res, err := p.Run(context.Background(), Job{Source: "", Verbs: whoamiVerbs}, answer)
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		Env     []string          `json:"env"`
		Wd      string            `json:"wd"`
		Entries int               `json:"entries"`
		Fds     map[string]string `json:"fds"`
		Oom     string            `json:"oom"`
	}
	b, _ := json.Marshal(res.(map[string]any)["result"])
	_ = json.Unmarshal(b, &got)
	want := p.WorkerEnv()
	if strings.Join(got.Env, " ") != strings.Join(want, " ") {
		t.Fatalf("env = %v, want %v", got.Env, want)
	}
	if got.Entries != 0 || !strings.HasPrefix(got.Wd, p.base) {
		t.Fatalf("working directory %s has %d entries", got.Wd, got.Entries)
	}
	if got.Oom != "1000" {
		t.Fatalf("oom_score_adj = %q", got.Oom)
	}
	for fd, target := range got.Fds {
		switch {
		case fd == "0" || fd == "1" || fd == "2":
			if !strings.HasPrefix(target, "pipe:") {
				t.Fatalf("fd %s is %s", fd, target)
			}
		// The Go runtime's own, opened in the worker: the netpoller and the
		// cgroup CPU limit it reads for GOMAXPROCS.
		case strings.HasPrefix(target, "anon_inode:"), strings.HasPrefix(target, "/sys/fs/cgroup/"):
		default:
			t.Fatalf("the worker holds fd %s: %s (all: %v)", fd, target, got.Fds)
		}
	}
}

// TestWorkerLimits: the limits are set as configured.
func TestWorkerLimits(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("RLIMIT_DATA is Linux's")
	}
	p := testPool(t, "probe", nil)
	res, err := p.Run(context.Background(), Job{Verbs: whoamiVerbs}, answer)
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		Limits map[string][2]uint64 `json:"limits"`
	}
	b, _ := json.Marshal(res.(map[string]any)["result"])
	_ = json.Unmarshal(b, &got)
	l := got.Limits
	// data: the idle worker's own (some tens of MiB to ~200) plus 128 MiB
	if d := l["data"]; d[0] != d[1] || d[0] < 128<<20+8<<20 || d[0] > 128<<20+512<<20 {
		t.Fatalf("RLIMIT_DATA = %v", d)
	}
	// cpu: soft per job, hard for the worker's life (2+1 s × 101 jobs)
	if c := l["cpu"]; c[0] < 3 || c[0] > 10 || c[1] != 3*101 {
		t.Fatalf("RLIMIT_CPU = %v", c)
	}
	if l["nofile"] != [2]uint64{16, 16} || l["fsize"] != [2]uint64{0, 0} || l["core"] != [2]uint64{0, 0} {
		t.Fatalf("limits = %v", l)
	}
}

// TestProtocolViolation: a worker that breaks the protocol is killed and
// the eval fails, without the server believing anything it said.
func TestProtocolViolation(t *testing.T) {
	cases := map[string]string{
		"other-job":    "internal",
		"unknown-verb": "internal",
		"out-of-order": "internal",
		"unknown-type": "internal",
		"not-json":     "internal",
		"long-line":    "invalid_argument",
		"exit-7":       "internal",
	}
	for mode, want := range cases {
		t.Run(mode, func(t *testing.T) {
			called := false
			p := testPool(t, mode, func(c *Config) { c.MaxMessage = 1 << 20 })
			start := time.Now()
			_, err := p.Run(context.Background(), Job{Source: "return 1", Verbs: whoamiVerbs}, func(ctx context.Context, verb string, args map[string]any) (any, error) {
				called = true
				return nil, nil
			})
			if code(t, err) != want || called {
				t.Fatalf("%s: err = %v, called = %v", mode, err, called)
			}
			if d := time.Since(start); d > 2*time.Second {
				t.Fatalf("%s took %v: the worker was not killed", mode, d)
			}
			waitLive(t, p, 0)
		})
	}
}

func waitLive(t *testing.T, p *Pool, n int) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for p.Stats().Live != n {
		if time.Now().After(deadline) {
			t.Fatalf("live workers: %+v, want %d", p.Stats(), n)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestPoolMemoryBomb(t *testing.T) {
	p := testPool(t, "1", nil)
	_, err := p.Run(context.Background(), Job{Source: "console.log('start'); const a = []; for (;;) a.push(new Array(1e6));", Verbs: whoamiVerbs}, answer)
	e := verbs.AsError(err)
	if e.Code != "resource_exhausted" || !strings.Contains(e.Message, "128 MiB") {
		t.Fatalf("memory bomb = %v", err)
	}
	if logs := e.Extra.(map[string]any)["logs"].([]string); len(logs) != 1 {
		t.Fatalf("logs = %v", logs)
	}
	// One big allocation, which the watchdog may not see in time: RLIMIT_DATA.
	_, err = p.Run(context.Background(), Job{Source: "const s = 'x'.repeat(2**29); return s.length", Verbs: whoamiVerbs}, answer)
	if code(t, err) != "resource_exhausted" {
		t.Fatalf("one big repeat = %v", err)
	}
	// The pool still runs programs.
	if res, err := p.Run(context.Background(), Job{Source: "return 2", Verbs: whoamiVerbs}, answer); err != nil || res.(map[string]any)["result"] == nil {
		t.Fatalf("after: %v %v", res, err)
	}
}

// ready leaves an idle worker in p and returns the counts: what a test times
// next is its program, not the start of a process, which takes long on a busy
// machine.
func ready(t *testing.T, p *Pool) Stats {
	t.Helper()
	var err error
	for range 10 {
		if _, err = p.Run(context.Background(), Job{Source: "return 1"}, answer); err == nil {
			return p.Stats()
		}
	}
	t.Fatalf("no worker gets ready: %v", err)
	return Stats{}
}

func TestPoolTimeouts(t *testing.T) {
	p := testPool(t, "1", func(c *Config) { c.Timeout = time.Second })
	// a JavaScript loop: the worker's own timer, then retired. On a busy
	// machine the server's kill can come first, but not every time.
	retired := false
	for i := 0; i < 5 && !retired; i++ {
		before := ready(t, p)
		_, err := p.Run(context.Background(), Job{Source: "for (;;) {}", Verbs: whoamiVerbs}, answer)
		if e := verbs.AsError(err); e.Code != "unavailable" || e.Message != "eval timed out" {
			t.Fatalf("loop = %v", err)
		}
		waitLive(t, p, 0)
		retired = p.Stats().Retired == before.Retired+1
	}
	if !retired {
		t.Fatalf("the worker's own timer never ended the loop: %+v", p.Stats())
	}
	// a regexp the interrupt does not reach (it would run for minutes):
	// killed at the timeout + grace
	const regexp = "return /(a+)+$/.test('a'.repeat(32) + 'b')"
	before := ready(t, p)
	start := time.Now()
	_, err := p.Run(context.Background(), Job{Source: regexp, Verbs: whoamiVerbs}, answer)
	if e := verbs.AsError(err); e.Code != "unavailable" || e.Message != "eval timed out" {
		t.Fatalf("regexp = %v", err)
	}
	if d := time.Since(start); d > time.Second+killGrace+3*time.Second {
		t.Fatalf("the regexp ran %v", d)
	}
	if s := p.Stats(); s.Killed != before.Killed+1 {
		t.Fatalf("the worker was not killed: %+v, before %+v", s, before)
	}
	// the caller leaving kills the worker too, before the timeout does
	before = ready(t, p)
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(100*time.Millisecond, cancel)
	_, err = p.Run(ctx, Job{Source: regexp, Verbs: whoamiVerbs}, answer)
	if e := verbs.AsError(err); e.Code != "unavailable" || e.Message != "eval cancelled" {
		t.Fatalf("cancelled = %v", err)
	}
	if s := p.Stats(); s.Killed != before.Killed+1 {
		t.Fatalf("the worker was not killed: %+v, before %+v", s, before)
	}
}

func TestPoolBusy(t *testing.T) {
	p := testPool(t, "1", func(c *Config) { c.Workers = 1; c.Wait = 200 * time.Millisecond })
	release := make(chan struct{})
	held := make(chan struct{})
	go func() {
		_, _ = p.Run(context.Background(), Job{Source: "return slop.whoami()", Verbs: whoamiVerbs}, func(ctx context.Context, verb string, args map[string]any) (any, error) {
			close(held)
			<-release
			return nil, nil
		})
	}()
	<-held
	_, err := p.Run(context.Background(), Job{Source: "return 1", Verbs: whoamiVerbs}, answer)
	e := verbs.AsError(err)
	if e.Code != "rate_limited" || e.Extra.(map[string]any)["retry_after"] != 1 {
		t.Fatalf("busy = %+v", e)
	}
	close(release)
}

func TestPoolRetiresAfterJobs(t *testing.T) {
	p := testPool(t, "1", func(c *Config) { c.Jobs = 2 })
	for i := 0; i < 3; i++ {
		if _, err := p.Run(context.Background(), Job{Source: "return 1", Verbs: whoamiVerbs}, answer); err != nil {
			t.Fatal(err)
		}
	}
	if s := p.Stats(); s.Started != 2 || s.Retired != 1 {
		t.Fatalf("stats = %+v", s)
	}
}

func TestPoolClose(t *testing.T) {
	p := testPool(t, "1", func(c *Config) { c.Idle = 2 })
	p.Warm()
	waitLive(t, p, 2)
	p.Close()
	if s := p.Stats(); s.Live != 0 {
		t.Fatalf("after Close: %+v", s)
	}
	if _, err := os.Stat(p.base); !os.IsNotExist(err) {
		t.Fatalf("the workers' directory is left: %v", err)
	}
	if _, err := p.Run(context.Background(), Job{Source: "return 1"}, answer); code(t, err) != "unavailable" {
		t.Fatalf("after Close: %v", err)
	}
}

// TestPoolCloseWhileStarting: a pool closed while a worker is being started
// waits for that worker, in every call of Close; no process and no directory
// is left. The test takes the worker's place itself, as refill does, so that
// Close always comes before the start.
func TestPoolCloseWhileStarting(t *testing.T) {
	for name, path := range map[string]string{"starts": os.Args[0], "fails to start": "/nonexistent/worker"} {
		t.Run(name, func(t *testing.T) {
			p := testPool(t, "1", func(c *Config) { c.Command.Path = path })
			p.mu.Lock()
			p.n++
			p.mu.Unlock()
			returned := make(chan struct{}, 2)
			for range 2 {
				go func() { p.Close(); returned <- struct{}{} }()
			}
			for closed := false; !closed; time.Sleep(time.Millisecond) {
				p.mu.Lock()
				closed = p.closed
				p.mu.Unlock()
			}
			select {
			case <-returned:
				t.Fatal("Close returned before the worker had started")
			case <-time.After(50 * time.Millisecond):
			}
			if p.startIdle() {
				t.Fatal("a closed pool took a worker")
			}
			for range 2 {
				select {
				case <-returned:
				case <-time.After(20 * time.Second):
					t.Fatalf("Close did not return: %+v", p.Stats())
				}
				if s := p.Stats(); s.Live != 0 {
					t.Fatalf("after Close: %+v", s)
				}
				if _, err := os.Stat(p.base); !os.IsNotExist(err) {
					t.Fatalf("the workers' directory is left: %v", err)
				}
			}
		})
	}
}

// TestKilledWorkerIsReaped: a worker the server stops reading (protocol
// violation, cancel, timeout) while it has written far more messages than
// the pool buffers is still reaped: its place is freed, the next program
// runs, and Close returns.
func TestKilledWorkerIsReaped(t *testing.T) {
	// closes: Close returns, and the pool's goroutines (each worker's
	// reader and waiter) end.
	closes := func(t *testing.T, p *Pool, before int) {
		t.Helper()
		done := make(chan struct{})
		go func() { p.Close(); close(done) }()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Fatalf("Close did not return: %+v", p.Stats())
		}
		deadline := time.Now().Add(3 * time.Second)
		for runtime.NumGoroutine() > before {
			if time.Now().After(deadline) {
				buf := make([]byte, 1<<16)
				t.Fatalf("%d goroutines, %d before:\n%s", runtime.NumGoroutine(), before, buf[:runtime.Stack(buf, true)])
			}
			time.Sleep(10 * time.Millisecond)
		}
	}
	next := func(t *testing.T, p *Pool, source string) {
		t.Helper()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		res, err := p.Run(ctx, Job{Source: source, Verbs: whoamiVerbs}, answer)
		if err != nil || fmt.Sprint(res.(map[string]any)["result"]) != "1" {
			t.Fatalf("the next program: %v %v (%+v)", res, err, p.Stats())
		}
	}
	t.Run("violation", func(t *testing.T) {
		before := runtime.NumGoroutine()
		p := testPool(t, "flood", func(c *Config) { c.Workers = 1; c.Wait = 3 * time.Second })
		_, err := p.Run(context.Background(), Job{Source: "violate", Verbs: whoamiVerbs}, answer)
		if code(t, err) != "internal" {
			t.Fatalf("violation = %v", err)
		}
		waitLive(t, p, 0)
		next(t, p, "return 1")
		closes(t, p, before)
	})
	t.Run("cancel", func(t *testing.T) {
		before := runtime.NumGoroutine()
		p := testPool(t, "flood", func(c *Config) { c.Workers = 1; c.Wait = 3 * time.Second })
		ctx, cancel := context.WithCancel(context.Background())
		time.AfterFunc(50*time.Millisecond, cancel)
		_, err := p.Run(ctx, Job{Source: "flood", Verbs: whoamiVerbs}, answer)
		if e := verbs.AsError(err); e.Code != "unavailable" {
			t.Fatalf("cancelled = %v", err)
		}
		waitLive(t, p, 0)
		next(t, p, "return 1")
		closes(t, p, before)
	})
	t.Run("real worker", func(t *testing.T) {
		// A program that logs in a tight loop, its logs limit high enough
		// that it is still writing when its caller leaves.
		before := runtime.NumGoroutine()
		p := testPool(t, "1", func(c *Config) {
			c.Workers = 1
			c.Logs = 1 << 30
			c.LogBytes = 1 << 30
		})
		ctx, cancel := context.WithCancel(context.Background())
		time.AfterFunc(200*time.Millisecond, cancel)
		_, err := p.Run(ctx, Job{Source: "for (;;) console.log('flood')", Verbs: whoamiVerbs}, answer)
		if e := verbs.AsError(err); e.Code != "unavailable" {
			t.Fatalf("cancelled = %v", err)
		}
		waitLive(t, p, 0)
		next(t, p, "return 1")
		closes(t, p, before)
	})
}

// TestRefusedCallKeepsTheSequence: a call the worker refuses before
// sending it (arguments that are not JSON, or too large) neither takes a
// call number nor counts toward MaxCalls, so the program can catch it and
// go on calling.
func TestRefusedCallKeepsTheSequence(t *testing.T) {
	p := testPool(t, "1", func(c *Config) { c.MaxCalls = 3; c.MaxMessage = 1 << 20 })
	src := `const codes = [];
const tryCall = (a) => { try { return slop.whoami(a).id } catch (e) { codes.push(e.code) } };
tryCall({n: NaN});
tryCall({big: 'x'.repeat(2 << 20)});
const ids = [tryCall({x: 1}), tryCall({x: 2}), tryCall({x: 3})];
tryCall({x: 4});
return [codes, ids]`
	res, err := p.Run(context.Background(), Job{Source: src, Verbs: whoamiVerbs}, answer)
	if err != nil {
		t.Fatalf("err = %v", err)
	}
	got, _ := json.Marshal(res.(map[string]any)["result"])
	if string(got) != `[["invalid_argument","invalid_argument","quota_exceeded"],["usr_1","usr_1","usr_1"]]` {
		t.Fatalf("result = %s", got)
	}
	if s := p.Stats(); s.Killed != 0 || s.Idle != 1 {
		t.Fatalf("stats = %+v", s)
	}
}

// SLOP3-029, seen under load and in CI: a worker's runtime faulting during an
// allocation over RLIMIT_DATA is the memory limit; a fault in other code is
// not.
func TestRuntimeFault(t *testing.T) {
	gc := "SIGSEGV: segmentation violation\nPC=0x43c09d m=4 sigcode=1 addr=0x0\n\ngoroutine 0 gp=0x327432f9f860 m=4 mp=0x327432ff1808 [idle]:\nruntime.(*spanQueue).tryDrain(0x728200000400?, 0x444825?, 0x17754e8?)\n\t/usr/local/go/src/runtime/mgcmark_greenteagc.go:520 +0x5d\n"
	goja := "SIGSEGV: segmentation violation\nPC=0x801a7c m=0 sigcode=1 addr=0x0\n\ngoroutine 1 gp=0xc000002380 m=0 mp=0x1a3e620 [running]:\ngithub.com/dop251/goja.(*Runtime).stringproto_repeat(0x0, {{0x0, 0x0}})\n"
	for in, want := range map[string]bool{gc: true, goja: false, "fatal error: concurrent map writes\n": false, "": false} {
		if got := runtimeFault(in); got != want {
			t.Fatalf("runtimeFault(%.40q) = %v, want %v", in, got, want)
		}
	}
}
