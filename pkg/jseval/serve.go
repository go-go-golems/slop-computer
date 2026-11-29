package jseval

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// MaxMessage is the default bound on one protocol line (16 MiB): a job,
// a verb's result, a call's arguments, the program's result.
const MaxMessage = 16 << 20

// Serve is a worker's main loop: it runs the jobs it reads from in, one
// at a time, each in a fresh runtime, and writes their calls, logs and
// outcomes to out. It returns nil when in ends (the server closed the
// pipe) and an error on a message it cannot follow. It sets no limits:
// WorkerMain does, before calling it.
func Serve(in io.Reader, out io.Writer) error { return serve(in, out, hooks{}) }

// hooks are what WorkerMain adds to serve: per-job limits and the heap
// watchdog's peak.
type hooks struct {
	beforeJob func(Limits) error // before the job's program runs
	peak      func() int64       // the most heap since the last call
}

func serve(in io.Reader, out io.Writer, h hooks) error {
	rd := NewReader(in, MaxMessage+1<<20)
	w := NewWriter(out)
	for {
		m, err := rd.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return fmt.Errorf("read a job: %w", err)
		}
		if m.T != MsgJob || m.Limits == nil {
			return fmt.Errorf("expected a job, got %q", m.T)
		}
		if h.beforeJob != nil {
			if err := h.beforeJob(*m.Limits); err != nil {
				return err
			}
		}
		if h.peak != nil {
			h.peak()
		}
		done, fatal := runJob(rd, w, m)
		if fatal != nil {
			return fatal
		}
		if h.peak != nil {
			done.Heap = h.peak()
		}
		if err := w.Send(done); err != nil {
			return err
		}
	}
}

// runJob runs one job and answers its done message. fatal is a reply it
// could not follow, after which the worker exits.
func runJob(rd *Reader, w *Writer, job *Msg) (done *Msg, fatal error) {
	lim := *job.Limits
	vm := New()
	logs := &sentLines{w: w, job: job.Job, lines: Lines{MaxLines: lim.Logs, MaxBytes: lim.LogBytes}}
	// n is the calls sent to the server: the sequence it checks (call n+1
	// follows call n) and the count lim.Calls bounds, as the server counts
	// the calls it receives. A call refused here, before it is sent
	// (quota, arguments that are not JSON or too large), takes no number
	// and does not count; the program may catch it and call again.
	n := 0
	call := func(verb string, args map[string]any) (any, *verbs.Error) {
		if fatal != nil {
			return nil, verbs.Errf("internal", "the worker lost the server")
		}
		if lim.Calls > 0 && n >= lim.Calls {
			return nil, verbs.Errf("quota_exceeded", "an eval makes at most %d verb calls", lim.Calls)
		}
		a, err := json.Marshal(args)
		if err != nil {
			return nil, verbs.Errf("invalid_argument", "%s: arguments that are not JSON: %v", verb, err)
		}
		if len(a) > lim.ValueBytes {
			return nil, verbs.Errf("invalid_argument", "%s: arguments larger than %s", verb, mib(lim.ValueBytes))
		}
		n++
		if err := w.Send(&Msg{T: MsgCall, Job: job.Job, N: n, Verb: verb, Args: a}); err != nil {
			fatal = err
			vm.Interrupt("the worker lost the server")
			return nil, verbs.Errf("internal", "the worker lost the server")
		}
		r, err := rd.Next()
		if err == nil && (r.Job != job.Job || r.N != n || (r.T != MsgRet && r.T != MsgErr)) {
			err = fmt.Errorf("expected the reply to call %d of job %d, got %q for call %d of job %d", n, job.Job, r.T, r.N, r.Job)
		}
		if err != nil {
			fatal = err
			vm.Interrupt("the worker lost the server")
			return nil, verbs.Errf("internal", "the worker lost the server")
		}
		if r.T == MsgErr {
			if r.Error == nil {
				return nil, verbs.Errf("internal", "%s failed", verb)
			}
			return nil, r.Error
		}
		return r.Value, nil
	}
	Scope(vm, job.Verbs, call, logs)
	out, verr := Run(context.Background(), vm, Program{Source: job.Source, Args: DecodeJSON(job.Args), TS: job.TS}, time.Duration(lim.TimeoutMs)*time.Millisecond)
	if fatal != nil {
		return nil, fatal
	}
	if verr == nil && len(out) > lim.ValueBytes {
		verr = verbs.Errf("invalid_argument", "eval produced a value larger than %s", mib(lim.ValueBytes))
		out = nil
	}
	return &Msg{T: MsgDone, Job: job.Job, Value: out, Error: verr}, nil
}

// sentLines is the worker's console: each kept line goes to the server
// as it is logged, so a job the server kills keeps its logs so far.
type sentLines struct {
	w     *Writer
	job   int64
	lines Lines
}

func (s *sentLines) Full() bool { return s.lines.Full() }

func (s *sentLines) Add(line string) {
	before := len(s.lines.Lines)
	s.lines.Add(line)
	if len(s.lines.Lines) > before {
		_ = s.w.Send(&Msg{T: MsgLog, Job: s.job, Line: s.lines.Lines[before]})
		s.lines.Lines[before] = "" // counted, not kept: the server keeps them
	}
}

func mib(n int) string {
	if n >= 1<<20 && n%(1<<20) == 0 {
		return fmt.Sprintf("%d MiB", n>>20)
	}
	return fmt.Sprintf("%d bytes", n)
}
