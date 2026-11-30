package jseval

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"sync"

	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// The protocol between the server and a worker (SLOP3-029 §8): one JSON
// object per line, jobs and replies on the worker's stdin, calls, logs and
// the outcome on its stdout. No message names a principal: the server
// holds it and checks every call with it.
//
//	server → worker  {"t":"job","job":7,"source":…,"args":…,"ts":false,"verbs":[…],"limits":{…}}
//	worker → server  {"t":"call","job":7,"n":1,"verb":"store.ls","args":{}}
//	server → worker  {"t":"ret","job":7,"n":1,"value":…}
//	                 {"t":"err","job":7,"n":1,"error":{"code":…,"message":…,"trace":[…],"extra":…}}
//	worker → server  {"t":"log","job":7,"line":"…"}
//	worker → server  {"t":"done","job":7,"value":…,"heap":…}
//	                 {"t":"done","job":7,"error":{"code":"eval_error","message":…}}
const (
	MsgJob  = "job"
	MsgCall = "call"
	MsgRet  = "ret"
	MsgErr  = "err"
	MsgLog  = "log"
	MsgDone = "done"
)

// Msg is one line of the protocol; T says which fields it uses.
type Msg struct {
	T   string `json:"t"`
	Job int64  `json:"job"`
	N   int    `json:"n,omitempty"` // a call's number in its job, from 1

	// job
	Source string     `json:"source,omitempty"`
	TS     bool       `json:"ts,omitempty"`
	Verbs  []VerbInfo `json:"verbs,omitempty"`
	Limits *Limits    `json:"limits,omitempty"`

	// job (the program's args) and call (the verb's)
	Args json.RawMessage `json:"args,omitempty"`
	// call
	Verb string `json:"verb,omitempty"`
	// ret and done: JSON; absent is null
	Value json.RawMessage `json:"value,omitempty"`
	// err and done
	Error *verbs.Error `json:"error,omitempty"`
	// log
	Line string `json:"line,omitempty"`
	// done: the most heap the worker saw during the job, in bytes (0 when
	// it does not watch its heap). Untrusted: only used to retire it.
	Heap int64 `json:"heap,omitempty"`
}

// Limits are a job's bounds that the worker applies itself. The server
// applies them again to what the worker sends.
type Limits struct {
	TimeoutMs  int64 `json:"timeoutMs"`
	Calls      int   `json:"calls"`
	Logs       int   `json:"logs"`
	LogBytes   int   `json:"logBytes"`
	ValueBytes int   `json:"valueBytes"`
}

// ErrTooLong is a line longer than a Reader's limit.
var ErrTooLong = errors.New("message longer than the limit")

// Reader reads messages, one per line, refusing a line longer than Max
// bytes before it holds more than Max of it.
type Reader struct {
	r   *bufio.Reader
	max int
}

// NewReader reads messages of at most max bytes from r.
func NewReader(r io.Reader, max int) *Reader {
	return &Reader{r: bufio.NewReaderSize(r, 64<<10), max: max}
}

// Next is the next message. A line over the limit is ErrTooLong, a line
// that is not a message object a decoding error; after either the stream
// is not resynchronised and the reader should be dropped.
func (r *Reader) Next() (*Msg, error) {
	var line []byte
	for {
		part, err := r.r.ReadSlice('\n')
		if len(line)+len(part) > r.max+1 {
			return nil, ErrTooLong
		}
		line = append(line, part...)
		if err == bufio.ErrBufferFull {
			continue
		}
		if err != nil {
			if err == io.EOF && len(line) > 0 {
				return nil, io.ErrUnexpectedEOF
			}
			return nil, err
		}
		break
	}
	m := &Msg{}
	if err := json.Unmarshal(line, m); err != nil {
		return nil, err
	}
	return m, nil
}

// Writer writes messages, one per line; it is safe for concurrent use.
type Writer struct {
	mu sync.Mutex
	w  io.Writer
}

// NewWriter writes messages to w.
func NewWriter(w io.Writer) *Writer { return &Writer{w: w} }

// Send writes m as one line.
func (w *Writer) Send(m *Msg) error {
	b, err := json.Marshal(m)
	if err != nil {
		return err
	}
	b = append(b, '\n')
	w.mu.Lock()
	defer w.mu.Unlock()
	_, err = w.w.Write(b)
	return err
}
