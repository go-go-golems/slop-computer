//go:build unix

package jseval

import (
	"os"
	"runtime/metrics"
	"sync/atomic"
	"time"
)

// WatchInterval is how often the heap watchdog looks.
const WatchInterval = 50 * time.Millisecond

const heapMetric = "/memory/classes/heap/objects:bytes"

// watchHeap starts the heap watchdog: every WatchInterval it reads the
// heap, and past 90% of limit it ends the worker with ExitMemory, a clear
// "memory limit" for the server where RLIMIT_DATA would end it with the Go
// runtime's fatal error, or not at all (macOS). It answers a function that
// returns the most heap seen since its last call.
func watchHeap(limit uint64) func() int64 {
	var peak atomic.Int64
	sample := []metrics.Sample{{Name: heapMetric}}
	read := func() uint64 {
		metrics.Read(sample)
		if sample[0].Value.Kind() != metrics.KindUint64 {
			return 0
		}
		return sample[0].Value.Uint64()
	}
	max := limit / 10 * 9
	go func() {
		t := time.NewTicker(WatchInterval)
		defer t.Stop()
		for range t.C {
			h := read()
			if h > max {
				os.Exit(ExitMemory)
			}
			for {
				p := peak.Load()
				if int64(h) <= p || peak.CompareAndSwap(p, int64(h)) {
					break
				}
			}
		}
	}()
	return func() int64 {
		h := int64(read())
		p := peak.Swap(h)
		if h > p {
			return h
		}
		return p
	}
}
