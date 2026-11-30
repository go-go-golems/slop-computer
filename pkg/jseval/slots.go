package jseval

import (
	"fmt"
	"sync"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/verbs"
)

// Who is whose program a job is, for slots: the credential it came with
// (a delegate, or a browser session) and the person. The server derives it
// from the principal; the worker never sees it.
type Who struct {
	Credential string
	Person     string
	Admin      bool // a platform admin: per person, the pool's size
}

// SlotLimits bound one caller's share of the workers (SLOP3-029 §9.3).
type SlotLimits struct {
	PerCredential int // evals at once per credential (2)
	PerPerson     int // evals at once per person, all their credentials together (6)
	PerMinute     int // evals started per credential per minute (120)
	Admin         int // evals at once for an admin (the pool's size)
}

func (l *SlotLimits) defaults(workers int) {
	set := func(v *int, d int) {
		if *v <= 0 {
			*v = d
		}
	}
	set(&l.PerCredential, 2)
	set(&l.PerPerson, 6)
	set(&l.PerMinute, 120)
	set(&l.Admin, workers)
}

// Slots count the evals running and started per credential and person.
type Slots struct {
	lim    SlotLimits
	now    func() time.Time
	mu     sync.Mutex
	cred   map[string]int
	person map[string]int
	starts map[string][]time.Time // per credential, the last minute's
}

// NewSlots counts against l (zero fields: the defaults, Admin 4).
func NewSlots(l SlotLimits) *Slots {
	l.defaults(4)
	return &Slots{lim: l, now: time.Now, cred: map[string]int{}, person: map[string]int{}, starts: map[string][]time.Time{}}
}

// busyRetry is the Retry-After of a refusal for evals at once: about how
// long a short program takes to finish.
const busyRetry = 2

// Acquire takes a slot for w, or refuses with rate_limited and
// extra.retry_after (seconds). release gives it back.
func (s *Slots) Acquire(w Who) (release func(), err *verbs.Error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	recent := s.starts[w.Credential][:0:0]
	for _, t := range s.starts[w.Credential] {
		if now.Sub(t) < time.Minute {
			recent = append(recent, t)
		}
	}
	perPerson := s.lim.PerPerson
	if w.Admin {
		perPerson = max(perPerson, s.lim.Admin)
	}
	switch {
	case len(recent) >= s.lim.PerMinute:
		retry := int((time.Minute - now.Sub(recent[0]) + time.Second - 1) / time.Second)
		return nil, busy(fmt.Sprintf("this credential started %d evals in the last minute, the most it may", s.lim.PerMinute), max(retry, 1))
	case s.cred[w.Credential] >= s.lim.PerCredential:
		return nil, busy(fmt.Sprintf("eval is busy for this credential (%d at once)", s.lim.PerCredential), busyRetry)
	case w.Person != "" && s.person[w.Person] >= perPerson:
		return nil, busy(fmt.Sprintf("eval is busy for this person (%d at once)", perPerson), busyRetry)
	}
	s.starts[w.Credential] = append(recent, now)
	s.cred[w.Credential]++
	if w.Person != "" {
		s.person[w.Person]++
	}
	if len(s.starts) > 4096 {
		s.sweep(now)
	}
	var once sync.Once
	return func() {
		once.Do(func() {
			s.mu.Lock()
			defer s.mu.Unlock()
			if s.cred[w.Credential]--; s.cred[w.Credential] <= 0 {
				delete(s.cred, w.Credential)
			}
			if w.Person != "" {
				if s.person[w.Person]--; s.person[w.Person] <= 0 {
					delete(s.person, w.Person)
				}
			}
		})
	}, nil
}

// sweep forgets credentials that started nothing in the last minute.
func (s *Slots) sweep(now time.Time) {
	for k, ts := range s.starts {
		if len(ts) == 0 || now.Sub(ts[len(ts)-1]) >= time.Minute {
			delete(s.starts, k)
		}
	}
}

func busy(why string, retry int) *verbs.Error {
	return &verbs.Error{Code: "rate_limited", Message: fmt.Sprintf("%s; retry in %d s", why, retry), Extra: map[string]any{"retry_after": retry}}
}
