package jseval

import (
	"testing"
	"time"
)

func TestSlots(t *testing.T) {
	s := NewSlots(SlotLimits{PerCredential: 2, PerPerson: 3, PerMinute: 5, Admin: 4})
	now := time.Unix(1000, 0)
	s.now = func() time.Time { return now }
	a1 := Who{Credential: "dlg:a1", Person: "usr_a"}
	a2 := Who{Credential: "dlg:a2", Person: "usr_a"}
	b := Who{Credential: "dlg:b", Person: "usr_b"}
	take := func(w Who) func() {
		t.Helper()
		r, err := s.Acquire(w)
		if err != nil {
			t.Fatalf("%+v: %v", w, err)
		}
		return r
	}
	refused := func(w Who, retry int) {
		t.Helper()
		_, err := s.Acquire(w)
		if err == nil || err.Code != "rate_limited" || err.Extra.(map[string]any)["retry_after"] != retry {
			t.Fatalf("%+v: %+v", w, err)
		}
	}
	// two at once per credential
	r1, r2 := take(a1), take(a1)
	refused(a1, 2)
	// a third for the person, from their other credential; then the person is full
	r3 := take(a2)
	refused(a2, 2)
	// someone else is not affected
	rb := take(b)
	rb()
	r1()
	r1() // a release is once
	r4 := take(a1)
	r2()
	r3()
	r4()
	// a1 has started 3 in this minute (the refusals did not count): two more, then 5 per minute
	take(a1)()
	take(a1)()
	now = now.Add(30 * time.Second)
	refused(a1, 30)
	now = now.Add(31 * time.Second)
	take(a1)()
	// an admin's per-person limit is the pool's size
	adm := []Who{{Credential: "dlg:x1", Person: "usr_admin", Admin: true}, {Credential: "dlg:x2", Person: "usr_admin", Admin: true}, {Credential: "dlg:x3", Person: "usr_admin", Admin: true}}
	take(adm[0])
	take(adm[0])
	take(adm[1])
	take(adm[1])
	refused(adm[2], 2)
}
