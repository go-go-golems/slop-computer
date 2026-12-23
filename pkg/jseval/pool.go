//go:build unix

package jseval

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// Command is how a worker is started: Path with Args, then the worker's
// flags (WorkerConfig.Args). Env is added to the worker's own minimal
// environment; it is empty but in tests, which start the test binary with
// a variable that makes it a worker.
type Command struct {
	Path string
	Args []string
	Env  []string
}

// SelfCommand is `<this binary> eval-worker`.
func SelfCommand() (Command, error) {
	self, err := os.Executable()
	if err != nil {
		return Command{}, err
	}
	return Command{Path: self, Args: []string{"eval-worker"}}, nil
}

// Config is a pool's configuration; NewPool fills in what is zero.
type Config struct {
	Command  Command
	Workers  int           // most worker processes at once (4)
	Idle     int           // started workers kept waiting (Warm, and after each take)
	MemoryMB int           // what a program may add to an idle worker (256)
	Timeout  time.Duration // per program (60 s); the worker's CPU limit is this plus CPUMargin
	// CPUMargin is added to Timeout for the worker's own RLIMIT_CPU (10 s),
	// the backstop if the server's kill does not land.
	CPUMargin  time.Duration
	MaxCalls   int           // verb calls per program (1000)
	Jobs       int           // jobs before a worker is retired (100)
	Wait       time.Duration // how long a job waits for a worker when all are busy (2 s)
	MaxMessage int           // one message, and the program's result (16 MiB)
	Logs       int           // log lines per program (1000)
	LogBytes   int           // log bytes per program (1 MiB)
	Slots      SlotLimits    // one caller's share (Admin: Workers)
}

func (c *Config) defaults() {
	set := func(v *int, d int) {
		if *v <= 0 {
			*v = d
		}
	}
	set(&c.Workers, 4)
	set(&c.MemoryMB, 256)
	set(&c.MaxCalls, 1000)
	set(&c.Jobs, 100)
	set(&c.MaxMessage, MaxMessage)
	set(&c.Logs, 1000)
	set(&c.LogBytes, 1<<20)
	if c.Idle < 0 {
		c.Idle = 0
	}
	if c.Timeout <= 0 {
		c.Timeout = 60 * time.Second
	}
	if c.CPUMargin <= 0 {
		c.CPUMargin = 10 * time.Second
	}
	if c.Wait <= 0 {
		c.Wait = 2 * time.Second
	}
	c.Slots.defaults(c.Workers)
}

// killGrace is how much longer than a program's timeout the server waits
// before it kills the worker: the worker's own timer ends an ordinary loop
// with a clean "eval timed out" and its logs; the kill is for the rest.
const killGrace = 250 * time.Millisecond

// Pool runs eval programs in worker processes (SLOP3-029 §9.2): at most
// Workers at once, Idle kept started, each retired after Jobs jobs, after a
// timeout or protocol violation, or after a job whose heap passed half its
// limit.
type Pool struct {
	cfg   Config
	base  string // the parent of the workers' empty directories
	slots *Slots

	mu     sync.Mutex
	idle   []*worker
	all    map[*worker]bool
	n      int           // started and not exited (or starting)
	free   chan struct{} // closed when a worker comes back or exits, or has started in a closed pool
	closed bool
	nextID atomic.Int64

	closing sync.Once

	started, retired, killed, running atomic.Int64
}

// Stats are a pool's counts, for tests and measurements.
type Stats struct {
	Started int64 // worker processes started
	Retired int64 // workers ended after a job that finished (job count, heap, a timeout)
	Killed  int64 // workers the server killed (timeout, cancel, protocol violation)
	Live    int   // started and not exited
	Idle    int   // waiting for a job
	Running int64 // programs holding a slot (waiting for a worker or running)
}

// Stats are the pool's counts now.
func (p *Pool) Stats() Stats {
	p.mu.Lock()
	defer p.mu.Unlock()
	return Stats{Started: p.started.Load(), Retired: p.retired.Load(), Killed: p.killed.Load(), Live: p.n, Idle: len(p.idle), Running: p.running.Load()}
}

// NewPool makes a pool; it starts no worker (Warm does).
func NewPool(cfg Config) (*Pool, error) {
	cfg.defaults()
	if cfg.Command.Path == "" {
		return nil, errors.New("eval pool: no worker command")
	}
	base, err := os.MkdirTemp("", "slop-eval-")
	if err != nil {
		return nil, fmt.Errorf("eval pool: %w", err)
	}
	return &Pool{cfg: cfg, base: base, slots: NewSlots(cfg.Slots), all: map[*worker]bool{}, free: make(chan struct{})}, nil
}

// Config is the pool's configuration, with its defaults.
func (p *Pool) Config() Config { return p.cfg }

// Warm starts the idle workers in the background.
func (p *Pool) Warm() { go p.refill() }

// Close ends every worker: their stdin closes (a worker exits when it
// ends), and any still running a second later is killed. It also waits for a
// worker that is being started: p.n counts it, p.all does not have it yet.
// Every call returns only when the workers are gone, also a second one made
// while the first still waits.
func (p *Pool) Close() { p.closing.Do(p.close) }

func (p *Pool) close() {
	p.mu.Lock()
	p.closed = true
	p.idle = nil
	p.broadcast()
	p.mu.Unlock()
	deadline := time.NewTimer(time.Second)
	defer deadline.Stop()
	for late := false; ; {
		p.mu.Lock()
		n, free := p.n, p.free
		ws := make([]*worker, 0, len(p.all))
		for w := range p.all {
			ws = append(ws, w)
		}
		p.mu.Unlock()
		if n == 0 {
			break
		}
		for _, w := range ws {
			if late {
				w.kill()
			} else {
				_ = w.stdin.Close()
			}
		}
		select {
		case <-free: // one exited, or one has started
		case <-deadline.C:
			late = true
		}
	}
	_ = os.RemoveAll(p.base)
}

// Job is one program for Run.
type Job struct {
	Who    Who // whose it is: its slots
	Source string
	Args   any
	TS     bool
	Verbs  []VerbInfo
}

// ServerCall runs a verb a program called, in the server, as its caller.
type ServerCall func(ctx context.Context, verb string, args map[string]any) (any, error)

// MaxSource is the largest program Run takes.
const MaxSource = 256 << 10

// Run runs job in a worker. Each verb the program calls is answered by
// call; everything the worker sends is checked first, as untrusted input.
// It answers {result, logs}, or a *verbs.Error with extra.logs.
func (p *Pool) Run(ctx context.Context, job Job, call ServerCall) (any, error) {
	if len(job.Source) > MaxSource {
		return nil, verbs.Errf("invalid_argument", "a program is at most %d KiB", MaxSource>>10)
	}
	release, serr := p.slots.Acquire(job.Who)
	if serr != nil {
		return nil, serr
	}
	defer release()
	p.running.Add(1)
	defer p.running.Add(-1)
	w, err := p.get(ctx)
	if err != nil {
		return nil, err
	}
	// A worker Run does not put back is read no further: its reader
	// discards the rest of its output, so it can be reaped (kill does the
	// same; this covers every other way out).
	kept := false
	defer func() {
		if !kept {
			w.discard()
		}
	}()
	logs := &Lines{Lines: []string{}, MaxLines: p.cfg.Logs, MaxBytes: p.cfg.LogBytes}
	fail := func(e *verbs.Error) (any, error) {
		e.Extra = map[string]any{"logs": logs.Lines}
		return nil, e
	}
	jctx, cancel := context.WithTimeout(ctx, p.cfg.Timeout+killGrace)
	defer cancel()
	stop := context.AfterFunc(jctx, w.kill) // unblocks any write or read below
	defer stop()

	args, err := json.Marshal(job.Args)
	if err != nil {
		w.kill()
		return fail(verbs.Errf("invalid_argument", "args are not JSON: %v", err))
	}
	id := p.nextID.Add(1)
	known := make(map[string]bool, len(job.Verbs))
	for _, v := range job.Verbs {
		known[v.Name] = true
	}
	lim := &Limits{TimeoutMs: p.cfg.Timeout.Milliseconds(), Calls: p.cfg.MaxCalls, Logs: p.cfg.Logs, LogBytes: p.cfg.LogBytes, ValueBytes: p.cfg.MaxMessage}
	sendErr := w.w.Send(&Msg{T: MsgJob, Job: id, Source: job.Source, Args: args, TS: job.TS, Verbs: job.Verbs, Limits: lim})
	w.jobs++
	calls := 0
	for {
		if sendErr != nil {
			// The worker is gone (or was killed): its exit says why.
			w.kill()
			return fail(p.ended(ctx, jctx, w, nil))
		}
		var m *Msg
		var ok bool
		select {
		case <-jctx.Done():
			w.kill()
			return fail(p.ended(ctx, jctx, w, nil))
		case m, ok = <-w.msgs:
		}
		if !ok {
			return fail(p.ended(ctx, jctx, w, w.readErr))
		}
		if m.Job != id {
			return fail(p.violation(w, "a message for job %d during job %d", m.Job, id))
		}
		switch m.T {
		case MsgCall:
			calls++
			if m.N != calls {
				return fail(p.violation(w, "call %d after %d", m.N, calls-1))
			}
			if !known[m.Verb] {
				return fail(p.violation(w, "a call of %q, which the program was not given", m.Verb))
			}
			reply := &Msg{T: MsgRet, Job: id, N: m.N}
			if calls > p.cfg.MaxCalls {
				reply = &Msg{T: MsgErr, Job: id, N: m.N, Error: verbs.Errf("quota_exceeded", "an eval makes at most %d verb calls", p.cfg.MaxCalls)}
			} else if a, ok := DecodeJSON(m.Args).(map[string]any); !ok && len(m.Args) > 0 && string(m.Args) != "null" {
				return fail(p.violation(w, "call %d: arguments that are not an object", m.N))
			} else {
				if a == nil {
					a = map[string]any{}
				}
				res, err := call(jctx, m.Verb, a)
				if err != nil {
					reply = &Msg{T: MsgErr, Job: id, N: m.N, Error: verbs.AsError(err)}
				} else if b, err := json.Marshal(res); err != nil {
					reply = &Msg{T: MsgErr, Job: id, N: m.N, Error: verbs.Errf("internal", "%s: a result that is not JSON: %v", m.Verb, err)}
				} else if len(b) > p.cfg.MaxMessage {
					reply = &Msg{T: MsgErr, Job: id, N: m.N, Error: verbs.Errf("invalid_argument", "%s answered more than %s, the most an eval program receives", m.Verb, mib(p.cfg.MaxMessage))}
				} else {
					reply.Value = b
				}
			}
			sendErr = w.w.Send(reply)
		case MsgLog:
			logs.Add(m.Line)
		case MsgDone:
			stop()
			// A program the worker's own timer ended: retired all the same.
			kept = p.put(w, m.Heap, m.Error != nil && m.Error.Code == "unavailable")
			if m.Error != nil {
				return fail(m.Error)
			}
			return map[string]any{"result": DecodeJSON(m.Value), "logs": logs.Lines}, nil
		default:
			return fail(p.violation(w, "a message %q", m.T))
		}
	}
}

// violation kills w for a message the protocol does not allow.
func (p *Pool) violation(w *worker, format string, args ...any) *verbs.Error {
	w.kill()
	msg := fmt.Sprintf(format, args...)
	log.Printf("eval worker %d: protocol violation: %s", w.pid(), msg)
	return verbs.Errf("internal", "the eval worker broke the protocol: %s", msg)
}

// ended is the error for a job whose worker stopped before done: the
// server's timeout or the caller leaving, a message over the limit, or
// the worker's exit, by its status.
func (p *Pool) ended(ctx, jctx context.Context, w *worker, readErr error) *verbs.Error {
	switch {
	case ctx.Err() != nil:
		w.kill()
		return verbs.Errf("unavailable", "eval cancelled")
	case jctx.Err() != nil:
		w.kill()
		return verbs.Errf("unavailable", "eval timed out")
	case errors.Is(readErr, ErrTooLong):
		w.kill()
		return verbs.Errf("invalid_argument", "eval produced a value larger than %s", mib(p.cfg.MaxMessage))
	case readErr != nil && !errors.Is(readErr, io.EOF) && !errors.Is(readErr, io.ErrUnexpectedEOF) && !errors.Is(readErr, os.ErrClosed):
		return p.violation(w, "%v", readErr)
	}
	select {
	case <-w.exited:
	case <-time.After(time.Second):
		w.kill()
		<-w.exited
	}
	return p.exitError(w)
}

// exitError maps a worker's exit during a job to the caller's error
// (SLOP3-029 §10).
func (p *Pool) exitError(w *worker) *verbs.Error {
	st := w.cmd.ProcessState
	memory := verbs.Errf("resource_exhausted", "eval exceeded its memory limit (%d MiB)", p.cfg.MemoryMB)
	if st == nil {
		return verbs.Errf("internal", "the eval worker exited")
	}
	ws, _ := st.Sys().(syscall.WaitStatus)
	stderr := w.stderr.String()
	switch {
	case w.killedByUs.Load():
		return verbs.Errf("unavailable", "the eval worker was stopped")
	case ws.Exited() && ws.ExitStatus() == ExitMemory:
		return memory
	case ws.Exited() && ws.ExitStatus() == ExitCPU, ws.Signaled() && ws.Signal() == syscall.SIGXCPU:
		return verbs.Errf("unavailable", "eval timed out")
	case strings.Contains(stderr, "out of memory"), strings.Contains(stderr, "cannot allocate memory"), strings.Contains(stderr, "pthread_create failed"),
		strings.Contains(stderr, "failed to allocate"): // the race detector's runtime (go test -race)
		return memory
	case ws.Exited() && ws.ExitStatus() == 2 && runtimeFault(stderr):
		return memory
	case ws.Signaled() && ws.Signal() == syscall.SIGKILL && !w.killedByUs.Load():
		// Not the server: the kernel, for the hard CPU limit or the OOM killer.
		if cpu := st.UserTime() + st.SystemTime(); cpu >= p.cfg.Timeout {
			return verbs.Errf("unavailable", "eval timed out")
		}
		return memory
	}
	log.Printf("eval worker %d exited during a job: %v; stderr: %s", w.pid(), st, firstLine(stderr))
	return verbs.Errf("internal", "the eval worker exited (%v)", st)
}

// runtimeFault reports a worker that died of a fault inside the Go runtime
// itself: a SIGSEGV or SIGBUS whose faulting goroutine, which a crash report
// prints first, stops in package runtime. Under RLIMIT_DATA, Go 1.26's
// garbage collector can fault where an allocation failed (a nil dereference
// in runtime.(*spanQueue).tryDrain) instead of reporting "out of memory":
// 17 of 180 runs of TestPoolMemoryBomb's 512 MiB string under load, and
// once in CI. A fault in slop's or goja's code has their frame on top and
// stays internal.
func runtimeFault(stderr string) bool {
	if !strings.HasPrefix(stderr, "SIGSEGV") && !strings.HasPrefix(stderr, "SIGBUS") {
		return false
	}
	i := strings.Index(stderr, "\ngoroutine ")
	if i < 0 {
		return false
	}
	rest := stderr[i+1:]
	j := strings.Index(rest, "\n")
	return j >= 0 && strings.HasPrefix(rest[j+1:], "runtime.")
}

func firstLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		s = s[:i]
	}
	if len(s) > 200 {
		s = s[:200]
	}
	return s
}

// get takes an idle worker, or starts one, waiting up to cfg.Wait when
// Workers are busy.
func (p *Pool) get(ctx context.Context) (*worker, error) {
	wait := time.NewTimer(p.cfg.Wait)
	defer wait.Stop()
	for {
		p.mu.Lock()
		if p.closed {
			p.mu.Unlock()
			return nil, verbs.Errf("unavailable", "the server is stopping")
		}
		for len(p.idle) > 0 {
			w := p.idle[len(p.idle)-1]
			p.idle = p.idle[:len(p.idle)-1]
			if w.alive() {
				p.mu.Unlock()
				go p.refill()
				return w, nil
			}
		}
		if p.n < p.cfg.Workers {
			p.n++
			p.mu.Unlock()
			w, err := p.start()
			if err != nil {
				p.mu.Lock()
				p.n--
				p.broadcast()
				p.mu.Unlock()
				return nil, verbs.Errf("unavailable", "no eval worker: %v", err)
			}
			go p.refill()
			return w, nil
		}
		free := p.free
		p.mu.Unlock()
		select {
		case <-free:
		case <-wait.C:
			return nil, &verbs.Error{Code: "rate_limited", Message: fmt.Sprintf("every eval worker is busy; retry in %d s", retrySeconds(p.cfg.Wait)),
				Extra: map[string]any{"retry_after": retrySeconds(p.cfg.Wait)}}
		case <-ctx.Done():
			return nil, verbs.Errf("unavailable", "eval cancelled")
		}
	}
}

func retrySeconds(d time.Duration) int {
	s := int((d + time.Second - 1) / time.Second)
	if s < 1 {
		s = 1
	}
	return s
}

// put takes w back after a job that ended with done, or retires it; it
// reports whether w is idle again.
func (p *Pool) put(w *worker, heap int64, timedOut bool) bool {
	retire := timedOut || w.jobs >= p.cfg.Jobs || heap > int64(p.cfg.MemoryMB)<<20/2
	p.mu.Lock()
	if !retire && !p.closed && w.alive() {
		p.idle = append(p.idle, w)
		p.broadcast()
		p.mu.Unlock()
		return true
	}
	p.mu.Unlock()
	p.retired.Add(1)
	_ = w.stdin.Close() // it exits; its exit frees its place
	return false
}

// refill starts workers until Idle are waiting (within Workers).
func (p *Pool) refill() {
	for {
		p.mu.Lock()
		if p.closed || len(p.idle) >= p.cfg.Idle || p.n >= p.cfg.Workers {
			p.mu.Unlock()
			return
		}
		p.n++
		p.mu.Unlock()
		if !p.startIdle() {
			return
		}
	}
}

// startIdle starts a worker whose place the caller has taken (p.n) and
// leaves it waiting for a job; false when that failed or the pool closed
// meanwhile.
func (p *Pool) startIdle() bool {
	w, err := p.start()
	p.mu.Lock()
	defer p.mu.Unlock()
	if err != nil {
		p.n--
		p.broadcast()
		log.Printf("eval pool: start a worker: %v", err)
		return false
	}
	if p.closed {
		_ = w.stdin.Close()
		return false
	}
	p.idle = append(p.idle, w)
	p.broadcast()
	return true
}

// broadcast wakes every get that waits (p.mu held).
func (p *Pool) broadcast() {
	close(p.free)
	p.free = make(chan struct{})
}

// exited is called once per worker when its process has exited, before
// w.exited closes; it reports whether the pool is closed (no refill).
func (p *Pool) exited(w *worker) (closed bool) {
	p.mu.Lock()
	p.n--
	delete(p.all, w)
	for i, x := range p.idle {
		if x == w {
			p.idle = append(p.idle[:i], p.idle[i+1:]...)
			break
		}
	}
	p.broadcast()
	closed = p.closed
	p.mu.Unlock()
	_ = os.RemoveAll(w.dir)
	return closed
}

// WorkerEnv is the whole environment a worker starts with (§7.1): nothing
// is inherited from the server.
func (p *Pool) WorkerEnv() []string {
	env := []string{"GOMAXPROCS=2", fmt.Sprintf("GOMEMLIMIT=%dMiB", p.cfg.MemoryMB*9/10), "TZ=UTC"}
	return append(env, p.cfg.Command.Env...)
}

// WorkerConfig is what the pool starts its workers with.
func (p *Pool) WorkerConfig() WorkerConfig {
	return WorkerConfig{MemoryMB: p.cfg.MemoryMB, CPUSeconds: int((p.cfg.Timeout + p.cfg.CPUMargin + time.Second - 1) / time.Second), Jobs: p.cfg.Jobs}
}

// start starts a worker process (§7.1): an explicit minimal environment,
// an empty working directory of its own, stdin, stdout and stderr only, its
// own process group, and (Linux) death with the server.
func (p *Pool) start() (*worker, error) {
	dir, err := os.MkdirTemp(p.base, "w-")
	if err != nil {
		return nil, err
	}
	inR, inW, err := os.Pipe()
	if err != nil {
		_ = os.RemoveAll(dir)
		return nil, err
	}
	outR, outW, err := os.Pipe()
	if err != nil {
		_ = os.RemoveAll(dir)
		_, _ = inR.Close(), inW.Close()
		return nil, err
	}
	args := append(append([]string{}, p.cfg.Command.Args...), p.WorkerConfig().Args()...)
	cmd := exec.Command(p.cfg.Command.Path, args...)
	cmd.Env = p.WorkerEnv()
	cmd.Dir = dir
	cmd.Stdin, cmd.Stdout = inR, outW
	w := &worker{cmd: cmd, dir: dir, stdin: inW, w: NewWriter(inW), msgs: make(chan *Msg, 16), readDone: make(chan struct{}), dead: make(chan struct{}), exited: make(chan struct{}), stderr: &head{max: 8 << 10}}
	cmd.Stderr = w.stderr
	cmd.SysProcAttr = sysProcAttr()
	closeInheritedOnExec()
	err = cmd.Start()
	_, _ = inR.Close(), outW.Close() // the worker's ends
	if err != nil {
		_ = os.RemoveAll(dir)
		_, _ = inW.Close(), outR.Close()
		return nil, err
	}
	p.mu.Lock()
	w.onKill = func() { p.killed.Add(1) }
	p.all[w] = true
	if p.closed {
		p.broadcast() // Close waits for this one
	}
	p.mu.Unlock()
	p.started.Add(1)
	go w.read(outR, p.cfg.MaxMessage)
	go func() {
		<-w.readDone
		_ = cmd.Wait()
		_ = outR.Close()
		_ = inW.Close()
		// The pool's books first, so that whoever waits on exited (Close,
		// ended) sees the worker gone; the replacement is started after,
		// so that wait does not include a process start.
		closed := p.exited(w)
		close(w.exited)
		if !closed {
			p.refill()
		}
	}()
	return w, nil
}

// worker is one worker process.
type worker struct {
	cmd        *exec.Cmd
	dir        string
	stdin      *os.File
	w          *Writer
	msgs       chan *Msg // closed when its stdout ends; readErr says why
	readErr    error
	readDone   chan struct{}
	dead       chan struct{} // closed by discard: nobody reads msgs any more
	deadOnce   sync.Once
	exited     chan struct{} // closed when the process has exited
	stderr     *head
	jobs       int
	killedByUs atomic.Bool
	onKill     func()
}

// read turns the worker's stdout into messages, until it ends or breaks.
func (w *worker) read(out *os.File, max int) {
	defer close(w.readDone)
	r := NewReader(out, max)
	for {
		m, err := r.Next()
		if err != nil {
			w.readErr = err
			close(w.msgs)
			return
		}
		select {
		case w.msgs <- m:
		case <-w.dead:
			// The server stopped reading (a kill, a job it gave up on), and
			// msgs may be full: a send would block for good, readDone would
			// not close and the worker would never be waited for. Discard
			// the rest of its output until it ends instead.
			_, _ = io.Copy(io.Discard, out)
			close(w.msgs)
			return
		}
	}
}

// discard says nobody reads w's messages any more (see read).
func (w *worker) discard() { w.deadOnce.Do(func() { close(w.dead) }) }

func (w *worker) pid() int {
	if w.cmd.Process == nil {
		return 0
	}
	return w.cmd.Process.Pid
}

// kill ends the worker's process group at once; nothing it sent after is
// read.
func (w *worker) kill() {
	w.discard()
	select {
	case <-w.exited:
		return
	default:
	}
	if !w.killedByUs.Swap(true) && w.onKill != nil {
		w.onKill()
	}
	if pid := w.pid(); pid > 0 {
		_ = syscall.Kill(-pid, syscall.SIGKILL)
	}
}

func (w *worker) alive() bool {
	select {
	case <-w.exited:
		return false
	default:
		return !w.killedByUs.Load()
	}
}

// head keeps the first max bytes written to it: a Go runtime's fatal
// error ("fatal error: runtime: out of memory") is its first line, before
// the goroutine dump.
type head struct {
	mu  sync.Mutex
	max int
	b   []byte
}

func (h *head) Write(b []byte) (int, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if room := h.max - len(h.b); room > 0 {
		h.b = append(h.b, b[:min(room, len(b))]...)
	}
	return len(b), nil
}

func (h *head) String() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return string(h.b)
}
