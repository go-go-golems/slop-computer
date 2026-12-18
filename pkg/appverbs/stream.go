package appverbs

// Streams (SLOP3-053 phase 2): a stdin field with stream: true is an async
// iterable instead of a value, for pipes that run for hours:
//
//	async function batch(events) {
//	  for await (const chunk of events.batches({ max: 500, ms: 250 })) b.call("batch", { events: chunk });
//	}
//
// Verbs have no timers and goja no async generators, so the host batches.
// One goroutine owns the VM (the invoker's); a reader goroutine reads stdin
// into a bounded channel (when it is full, the reader blocks, and so does
// the producer at the other end of the pipe), and never touches the VM. A
// next() that can be answered from what has arrived resolves at once; one
// that must wait is left pending, the verb's promise stays pending, and
// drive waits for a record, the batch's deadline, the end of input or the
// context, then resolves it. goja runs the promise jobs when a resolve
// function is called from Go on an idle VM, so the verb runs on until it
// waits on the stream again or settles.

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"
	"sync"
	"time"

	"github.com/dop251/goja"

	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// Stream limits.
const (
	streamBuffer    = 1024            // records between the reader and the verb
	defaultBatchMax = 100             // records in a batch, when max is not given
	maxBatchMax     = 10000           // the most a batch may hold
	defaultBatchMs  = 1000            // a batch's wait for more records, when ms is not given
	maxBatchMs      = 60000           // the longest wait
	maxBatchBytes   = DefaultStdinMax // a batch is handed over at this size whatever max says
)

// record is one record of a stream (its JSON text, and when it arrived), or
// the error that ended the input.
type record struct {
	json string
	at   time.Time
	err  error
}

// waiter is a next() that waits: for one record (batch 0) or a batch.
type waiter struct {
	batch   int
	ms      time.Duration
	resolve func(any) error
	reject  func(any) error
}

// stream is a stream field's source. Everything but ch, intr and the reader
// belongs to the VM's goroutine.
type stream struct {
	f    *StdinField
	vm   *goja.Runtime
	verb string

	live     io.Reader   // stdin, read by start; nil for a fixed stream
	ch       chan record // the reader's records; closed at the end of input
	stop     chan struct{}
	stopped  sync.Once
	intr     chan struct{} // closed on the first Ctrl-C: the input ends there
	done     chan struct{} // closed when the verb has returned
	finished sync.Once

	buf     []record
	ended   bool  // no more records will arrive into buf
	failed  error // why the input ended early, handed over after buf
	taken   bool  // an iteration took the stream
	closed  bool  // the verb stopped iterating, or the input was all handed over
	waiting *waiter
}

// newStream makes the stream of a field: fixed records (the flag, a JSON
// value, the default; none when nothing was given), or live stdin. With
// hardStop (the CLI), Ctrl-C is watched while the verb runs: the first ends
// the input, so what arrived still reaches the verb and it returns as at
// the end of a pipe; the second calls hardStop.
func newStream(vm *goja.Runtime, f *StdinField, inp *input, live io.Reader, verb string, hardStop func()) *stream {
	s := &stream{f: f, vm: vm, verb: verb, live: live, stop: make(chan struct{}), intr: make(chan struct{}), done: make(chan struct{})}
	if live == nil {
		s.ended = true
		if inp != nil {
			for _, r := range inp.records {
				s.buf = append(s.buf, record{json: r})
			}
		}
		return s
	}
	if hardStop != nil {
		sig := make(chan os.Signal, 2)
		notify(sig, os.Interrupt)
		go func() {
			defer signal.Stop(sig)
			for n := 1; ; n++ {
				select {
				case <-sig:
					if n > 1 {
						hardStop()
						return
					}
					close(s.intr)
				case <-s.done:
					return
				}
			}
		}()
	}
	return s
}

// start starts reading stdin, once, when the verb first asks for a record.
func (s *stream) start() {
	if s.live == nil || s.ch != nil {
		return
	}
	s.ch = make(chan record, streamBuffer)
	go s.read(s.live)
}

// close stops the reader; stdin is not read further.
func (s *stream) close() { s.stopped.Do(func() { close(s.stop) }) }

// finish ends the stream when the verb has returned.
func (s *stream) finish() {
	s.close()
	s.finished.Do(func() { close(s.done) })
}

// read is the reader goroutine: one record per line, until the end of the
// input, an error, or close.
func (s *stream) read(r io.Reader) {
	defer close(s.ch)
	br := bufio.NewReaderSize(r, 64<<10)
	send := func(rec record) bool {
		select {
		case s.ch <- rec:
			return true
		case <-s.stop:
			return false
		}
	}
	for n := 1; ; n++ {
		line, err := readLine(br, s.f.Max)
		if errors.Is(err, errTooLong) {
			send(record{err: fmt.Errorf("stdin, line %d is over %s, the verb's max for one record", n, formatSize(s.f.Max))})
			return
		}
		if err != nil && !errors.Is(err, io.EOF) {
			send(record{err: fmt.Errorf("reading stdin: %w", err)})
			return
		}
		if len(line) > 0 || err == nil {
			rec, rerr := s.f.record(bytes.TrimSuffix(line, []byte("\r")))
			switch {
			case errors.Is(rerr, errEmpty):
			case rerr != nil:
				send(record{err: fmt.Errorf("stdin, line %d%w", n, rerr)})
				return
			default:
				if !send(record{json: rec, at: time.Now()}) {
					return
				}
			}
		}
		if err != nil {
			return
		}
	}
}

var errTooLong = errors.New("line too long")

// notify is signal.Notify; tests replace it to deliver a Ctrl-C.
var notify = signal.Notify

// readLine reads one line without its \n, of at most limit bytes.
func readLine(br *bufio.Reader, limit int64) ([]byte, error) {
	var line []byte
	for {
		chunk, err := br.ReadSlice('\n')
		if int64(len(line)+len(chunk)) > limit+1 { // +1: the \n
			return nil, errTooLong
		}
		line = append(line, chunk...)
		if errors.Is(err, bufio.ErrBufferFull) {
			continue
		}
		if err == nil {
			return line[:len(line)-1], nil
		}
		return line, err
	}
}

// pull takes what the reader has sent, without waiting, until buf holds
// want records. The rest stays in the channel: its capacity is all that is
// read ahead, so a verb slower than its producer slows the reader, and
// through the pipe the producer, instead of growing buf.
func (s *stream) pull(want int) {
	s.interrupted()
	for s.ch != nil && !s.ended && len(s.buf) < want {
		select {
		case r, ok := <-s.ch:
			s.take(r, ok)
		default:
			return
		}
	}
}

func (s *stream) take(r record, ok bool) {
	switch {
	case !ok:
		s.ended = true
	case r.err != nil:
		s.ended, s.failed = true, r.err
		s.close()
	default:
		s.buf = append(s.buf, r)
	}
}

// interrupted ends the input after a Ctrl-C: the records already sent
// still reach the verb.
func (s *stream) interrupted() {
	select {
	case <-s.intr:
	default:
		return
	}
	if s.ended {
		return
	}
	s.ended = true
	s.close()
	// What had arrived: at most the channel's capacity, and one record the
	// reader may still have been sending as it stopped.
	for i := 0; s.ch != nil && i <= cap(s.ch); i++ {
		select {
		case r, ok := <-s.ch:
			if !ok || r.err != nil {
				return
			}
			s.buf = append(s.buf, r)
		default:
			return
		}
	}
}

// answer is what w gets if it can be answered now (ok): a {value, done}
// result, or a rejection. It calls no JavaScript: next() runs inside goja's
// for-await step, which must not see the VM's stack change under it.
func (s *stream) answer(w *waiter) (goja.Value, goja.Value, bool) {
	want := 1
	if w.batch > 0 {
		want = w.batch
	}
	s.pull(want)
	n := len(s.buf)
	take := 0
	if w.batch > 0 {
		size := 0
		for take < n && take < w.batch && size < maxBatchBytes {
			size += len(s.buf[take].json)
			take++
		}
		due := take == w.batch || size >= maxBatchBytes || (take > 0 && (s.ended || (w.ms > 0 && !time.Now().Before(s.buf[0].at.Add(w.ms)))))
		if !due {
			take = 0
		}
	} else if n > 0 {
		take = 1
	}
	if take > 0 {
		v, err := s.parse(s.buf[:take], w.batch > 0)
		s.buf = s.buf[take:]
		if err != nil {
			return nil, s.vm.NewGoError(err), true
		}
		return s.result(v, false), nil, true
	}
	if !s.ended {
		return nil, nil, false
	}
	s.closed = true
	if err := s.failed; err != nil {
		s.failed = nil
		return nil, jsError(s.vm, &verbs.Error{Code: "invalid_argument", Message: fmt.Sprintf("%s: --%s: %v", s.verb, s.f.Flag, err)}), true
	}
	return s.result(goja.Undefined(), true), nil, true
}

// parse makes records into JavaScript values: one, or a list of them.
func (s *stream) parse(recs []record, list bool) (goja.Value, error) {
	if !list {
		return jsonValue(s.vm, recs[0].json)
	}
	items := make([]any, len(recs))
	for i, r := range recs {
		v, err := jsonValue(s.vm, r.json)
		if err != nil {
			return nil, err
		}
		items[i] = v
	}
	return s.vm.NewArray(items...), nil
}

func (s *stream) result(v goja.Value, done bool) *goja.Object {
	o := s.vm.NewObject()
	_ = o.Set("value", v)
	_ = o.Set("done", done)
	return o
}

// next is an iterator's next(): {value, done} when it can be answered now
// (for await awaits it like a promise), a pending promise that drive
// settles when it must wait, or a throw.
func (s *stream) next(batch int, ms time.Duration) goja.Value {
	if s.closed {
		return s.result(goja.Undefined(), true)
	}
	if s.waiting != nil {
		panic(s.vm.NewTypeError("--%s: next() was called before the previous next() settled", s.f.Flag))
	}
	s.start()
	w := &waiter{batch: batch, ms: ms}
	res, rejection, ok := s.answer(w)
	switch {
	case ok && rejection != nil:
		panic(rejection)
	case ok:
		return res
	}
	p, resolve, reject := s.vm.NewPromise()
	w.resolve, w.reject = resolve, reject
	s.waiting = w
	return s.vm.ToValue(p)
}

// iterator is an async iterator over the stream, of records or batches.
func (s *stream) iterator(batch int, ms time.Duration) *goja.Object {
	if s.taken {
		panic(s.vm.NewTypeError("--%s is a stream, and it is already being read: iterate over it once", s.f.Flag))
	}
	s.taken = true
	it := s.vm.NewObject()
	_ = it.Set("next", func(goja.FunctionCall) goja.Value { return s.next(batch, ms) })
	_ = it.Set("return", func(call goja.FunctionCall) goja.Value {
		s.closed = true
		s.close()
		return s.result(call.Argument(0), true)
	})
	return it
}

// object is the verb's parameter: async-iterable, with batches().
func (s *stream) object() (goja.Value, error) {
	o := s.vm.NewObject()
	sym := goja.SymAsyncIterator
	if err := o.SetSymbol(sym, func(goja.FunctionCall) goja.Value { return s.iterator(0, 0) }); err != nil {
		return nil, err
	}
	err := o.Set("batches", func(call goja.FunctionCall) goja.Value {
		n, ms := defaultBatchMax, defaultBatchMs
		if a := call.Argument(0); !goja.IsUndefined(a) && !goja.IsNull(a) {
			opts := a.ToObject(s.vm)
			n = s.option(opts, "max", n, 1, maxBatchMax)
			ms = s.option(opts, "ms", ms, 0, maxBatchMs)
		}
		b := s.vm.NewObject()
		_ = b.SetSymbol(sym, func(goja.FunctionCall) goja.Value { return s.iterator(n, time.Duration(ms)*time.Millisecond) })
		return b
	})
	if err != nil {
		return nil, err
	}
	_ = o.Set("format", s.f.Format)
	return o, nil
}

func (s *stream) option(o *goja.Object, name string, def, lo, hi int) int {
	v := o.Get(name)
	if v == nil || goja.IsUndefined(v) {
		return def
	}
	f := v.ToFloat()
	if f != float64(int(f)) || int(f) < lo || int(f) > hi {
		panic(s.vm.NewTypeError("batches({%s}): want a whole number from %d to %d, got %s", name, lo, hi, v.String()))
	}
	return int(f)
}

// drive settles the verb's promise p: while the verb waits on the stream,
// it waits for input (or the batch's deadline, or ctx) and answers. A
// promise that waits on anything else never settles: verbs have no timers.
func (s *stream) drive(ctx context.Context, p *goja.Promise) (any, error) {
	for p.State() == goja.PromiseStatePending {
		w := s.waiting
		if w == nil {
			return nil, errors.New(s.verb + ": the verb's promise never settled (it waits on something other than its stream)")
		}
		var deadline <-chan time.Time
		var timer *time.Timer
		if w.batch > 0 && w.ms > 0 && len(s.buf) > 0 {
			timer = time.NewTimer(time.Until(s.buf[0].at.Add(w.ms)))
			deadline = timer.C
		}
		var ch <-chan record
		if !s.ended {
			ch = s.ch
		}
		select {
		case r, ok := <-ch:
			s.take(r, ok)
		case <-deadline:
		case <-s.intr:
		case <-ctx.Done():
			return nil, fmt.Errorf("%s: %w", s.verb, context.Cause(ctx))
		}
		if timer != nil {
			timer.Stop()
		}
		res, rejection, ok := s.answer(w)
		if !ok {
			continue // still waiting: w stays s.waiting
		}
		// The VM is idle here: settling w runs the verb on until it waits
		// again (s.waiting is then its next next()) or returns.
		s.waiting = nil
		settle, v := w.resolve, goja.Value(res)
		if rejection != nil {
			settle, v = w.reject, rejection
		}
		if err := settle(v); err != nil {
			return nil, unwrap(err)
		}
	}
	return settled(p)
}

// settled is a settled promise's value, or its rejection as an error (with
// its code, as unwrap reads a thrown value).
func settled(p *goja.Promise) (any, error) {
	var out any
	var err error
	func() {
		defer func() {
			if r := recover(); r != nil {
				out, err = nil, errors.New("the verb's result cannot be read")
			}
		}()
		if p.State() == goja.PromiseStateRejected {
			err = thrown(p.Result())
		} else if v := p.Result(); v != nil && !goja.IsUndefined(v) && !goja.IsNull(v) {
			out = v.Export()
		}
	}()
	return out, err
}
