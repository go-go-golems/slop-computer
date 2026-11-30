package httpx

import (
	"testing"
	"time"
)

func TestLimiter(t *testing.T) {
	var l Limiter
	rule := Rate{Limit: 2, Window: time.Minute}
	t0 := time.Unix(1000, 0)
	for i := 0; i < 2; i++ {
		if ok, _ := l.Take("k", rule, t0); !ok {
			t.Fatalf("take %d refused", i)
		}
	}
	ok, retry := l.Take("k", rule, t0)
	if ok || retry != 30*time.Second {
		t.Fatalf("third take: %v %v (want refused, 30s: one token per 30s)", ok, retry)
	}
	if ok, _ := l.Take("k", rule, t0.Add(30*time.Second)); !ok {
		t.Fatal("a token did not come back after 30s")
	}
	// Another key has its own bucket; a changed rule starts full.
	if ok, _ := l.Take("other", rule, t0); !ok {
		t.Fatal("another key was limited")
	}
	wider := rule
	wider.Limit = 10
	if ok, _ := l.Take("k", wider, t0.Add(30*time.Second)); !ok {
		t.Fatal("a changed rule did not start full")
	}
	// Burst caps the bucket.
	burst := Rate{Limit: 60, Window: time.Minute, Burst: 1}
	if ok, _ := l.Take("b", burst, t0); !ok {
		t.Fatal("burst first take refused")
	}
	if ok, _ := l.Take("b", burst, t0); ok {
		t.Fatal("burst 1 allowed two at once")
	}
	// Idle buckets go after twice their window.
	if l.Size() != 3 {
		t.Fatalf("size = %d", l.Size())
	}
	l.Sweep(t0.Add(3 * time.Minute))
	if l.Size() != 0 {
		t.Fatalf("after sweep, size = %d", l.Size())
	}
}

// A bucket is dropped only once it would be full again: with a burst much
// larger than the limit, refilling takes far longer than two windows, and
// dropping it early would hand the next request a fresh full burst.
func TestLimiterSweepWaitsForRefill(t *testing.T) {
	var l Limiter
	rule := Rate{Limit: 1, Window: time.Hour, Burst: 100}
	t0 := time.Unix(1000, 0)
	for i := 0; i < 100; i++ {
		if ok, _ := l.Take("k", rule, t0); !ok {
			t.Fatalf("take %d of the burst refused", i)
		}
	}
	// Just past two windows: two tokens are back, not a hundred.
	t2 := t0.Add(2*time.Hour + time.Minute)
	l.Sweep(t2)
	if l.Size() != 1 {
		t.Fatalf("a drained bucket was swept after two windows (size %d)", l.Size())
	}
	got := 0
	for {
		if ok, _ := l.Take("k", rule, t2); !ok {
			break
		}
		got++
	}
	if got != 2 {
		t.Fatalf("after 2h at 1/h: %d requests allowed, want 2", got)
	}
	// Once it would be full (empty again: 100 h to refill), it may go.
	l.Sweep(t2.Add(99 * time.Hour))
	if l.Size() != 1 {
		t.Fatalf("swept before it refilled (size %d)", l.Size())
	}
	l.Sweep(t2.Add(100*time.Hour + time.Second))
	if l.Size() != 0 {
		t.Fatalf("a full bucket was kept (size %d)", l.Size())
	}
}
