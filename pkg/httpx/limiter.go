package httpx

// Token buckets (SLOP3-012 phase 4), in memory: one per key, holding
// Burst tokens (default Limit) and refilled at Limit per Window. A bucket
// whose rate changed starts full; Sweep drops buckets that would be full
// again. The pages door limits API mounts with it, the sign-in door the
// pairing exchange.

import (
	"sync"
	"time"
)

// Rate is a bucket's rule: Limit tokens per Window, at most Burst (0:
// Limit) at once.
type Rate struct {
	Limit  int
	Burst  int
	Window time.Duration
}

func (r Rate) capacity() float64 {
	if r.Burst > 0 {
		return float64(r.Burst)
	}
	return float64(r.Limit)
}

type bucket struct {
	rule   Rate
	tokens float64
	last   time.Time
}

// Limiter is a set of token buckets by key. The zero value is ready.
type Limiter struct {
	mu      sync.Mutex
	buckets map[string]*bucket
}

// Take spends a token of key's bucket under rule; when there is none, it
// says how long until there is.
func (l *Limiter) Take(key string, rule Rate, now time.Time) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.buckets == nil {
		l.buckets = map[string]*bucket{}
	}
	rate := float64(rule.Limit) / rule.Window.Seconds() // tokens per second
	b := l.buckets[key]
	if b == nil || b.rule != rule {
		b = &bucket{rule: rule, tokens: rule.capacity(), last: now}
		l.buckets[key] = b
	}
	b.tokens = min(rule.capacity(), b.tokens+now.Sub(b.last).Seconds()*rate)
	b.last = now
	if b.tokens >= 1 {
		b.tokens--
		return true, 0
	}
	return false, time.Duration((1 - b.tokens) / rate * float64(time.Second))
}

// Sweep drops the buckets that would be full again by now: forgetting one
// then changes nothing, since a new bucket starts full. A bucket's refill
// time is (capacity - tokens) / rate, which with a burst well above the
// limit is many windows, so no fixed multiple of the window will do.
func (l *Limiter) Sweep(now time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for k, b := range l.buckets {
		rate := float64(b.rule.Limit) / b.rule.Window.Seconds()
		if rate <= 0 {
			continue // no refill: keep it
		}
		refill := time.Duration((b.rule.capacity() - b.tokens) / rate * float64(time.Second))
		if now.Sub(b.last) >= refill {
			delete(l.buckets, k)
		}
	}
}

// Size is the number of live buckets.
func (l *Limiter) Size() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.buckets)
}
