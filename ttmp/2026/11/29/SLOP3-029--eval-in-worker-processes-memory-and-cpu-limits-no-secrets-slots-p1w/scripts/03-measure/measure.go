//go:build ignore

// Phase 6 of SLOP3-029: measure the eval worker pool with the real slop
// binary's eval-worker. Run from the worktree (it imports pkg/jseval):
//
//	go build -tags sqlite_fts5 -o /tmp/slop ./cmd/slop
//	go run <ticket>/scripts/03-measure/measure.go -slop /tmp/slop
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/jseval"
)

var trivial = jseval.Job{Source: "return 1 + 1"}

func noCalls(ctx context.Context, verb string, args map[string]any) (any, error) { return nil, nil }

func pool(slop string, c jseval.Config) *jseval.Pool {
	c.Command = jseval.Command{Path: slop, Args: []string{"eval-worker"}}
	c.Slots = jseval.SlotLimits{PerCredential: 100, PerMinute: 1 << 20} // one caller runs everything here
	p, err := jseval.NewPool(c)
	if err != nil {
		panic(err)
	}
	return p
}

func run(p *jseval.Pool, j jseval.Job) (time.Duration, error) {
	start := time.Now()
	_, err := p.Run(context.Background(), j, noCalls)
	return time.Since(start), err
}

func stats(ds []time.Duration) string {
	sort.Slice(ds, func(i, j int) bool { return ds[i] < ds[j] })
	pct := func(q float64) time.Duration { return ds[int(q*float64(len(ds)-1))] }
	return fmt.Sprintf("n=%d min=%v median=%v p95=%v max=%v", len(ds), ds[0].Round(10*time.Microsecond), pct(.5).Round(10*time.Microsecond), pct(.95).Round(10*time.Microsecond), ds[len(ds)-1].Round(10*time.Microsecond))
}

// workers are this process's children running eval-worker.
func workers() []int {
	var out []int
	ents, _ := os.ReadDir("/proc")
	me := strconv.Itoa(os.Getpid())
	for _, e := range ents {
		pid, err := strconv.Atoi(e.Name())
		if err != nil {
			continue
		}
		st, err := os.ReadFile(filepath.Join("/proc", e.Name(), "stat"))
		if err != nil {
			continue
		}
		f := strings.Fields(string(st[strings.LastIndexByte(string(st), ')')+2:]))
		if len(f) > 1 && f[1] == me {
			out = append(out, pid)
		}
	}
	return out
}

func status(pid int) string {
	b, _ := os.ReadFile(fmt.Sprintf("/proc/%d/status", pid))
	var keep []string
	for _, l := range strings.Split(string(b), "\n") {
		for _, k := range []string{"VmRSS:", "VmData:", "VmHWM:", "Threads:"} {
			if strings.HasPrefix(l, k) {
				keep = append(keep, strings.Join(strings.Fields(l), " "))
			}
		}
	}
	comms := map[string]int{}
	tasks, _ := os.ReadDir(fmt.Sprintf("/proc/%d/task", pid))
	for _, t := range tasks {
		c, _ := os.ReadFile(fmt.Sprintf("/proc/%d/task/%s/comm", pid, t.Name()))
		comms[strings.TrimSpace(string(c))]++
	}
	return strings.Join(keep, ", ") + fmt.Sprintf(", thread names %v", comms)
}

func main() {
	slop := flag.String("slop", "", "the slop binary")
	n := flag.Int("n", 20, "runs per measurement")
	flag.Parse()

	// 1. Cold: every job starts its worker (Idle 0, retired after 1 job).
	p := pool(*slop, jseval.Config{Workers: 1, Idle: 0, Jobs: 1, MemoryMB: 512})
	var cold []time.Duration
	for i := 0; i < *n; i++ {
		for p.Stats().Live != 0 { // the retired one has exited
			time.Sleep(time.Millisecond)
		}
		d, err := run(p, trivial)
		if err != nil {
			panic(err)
		}
		cold = append(cold, d)
	}
	p.Close()
	fmt.Println("cold (start a worker, then the job):", stats(cold))

	// 2. Warm: one worker reused (Jobs high enough that it is not retired
	// during the measurement: the default is 100).
	p = pool(*slop, jseval.Config{Workers: 1, Idle: 1, MemoryMB: 512, Jobs: 10000})
	p.Warm()
	for p.Stats().Idle != 1 {
		time.Sleep(time.Millisecond)
	}
	time.Sleep(300 * time.Millisecond) // let it finish starting
	if pids := workers(); len(pids) == 1 {
		fmt.Printf("idle worker %d: %s\n", pids[0], status(pids[0]))
	}
	var warm []time.Duration
	for i := 0; i < 5**n; i++ {
		d, err := run(p, trivial)
		if err != nil {
			panic(err)
		}
		warm = append(warm, d)
	}
	fmt.Println("warm (a started worker):", stats(warm))
	// Jobs of 100 verb calls each (answered at once by the server side).
	var hundred []time.Duration
	for i := 0; i < *n; i++ {
		d, err := run(p, jseval.Job{Source: "for (let i = 0; i < 100; i++) slop.whoami(); return 1", Verbs: []jseval.VerbInfo{{Name: "whoami", Group: "whoami", Short: "whoami"}}})
		if err != nil {
			panic(err)
		}
		hundred = append(hundred, d/100)
	}
	fmt.Println("one verb call's round trip (jobs of 100 calls):", stats(hundred))
	// After TypeScript (esbuild in the worker) and a program that allocated.
	if _, err := run(p, jseval.Job{Source: "const x: number[] = []; for (let i = 0; i < 1e5; i++) x.push(i); return x.length", TS: true}); err != nil {
		panic(err)
	}
	if pids := workers(); len(pids) == 1 {
		fmt.Printf("after a TypeScript job: %s\n", status(pids[0]))
	}
	p.Close()

	// 3. Kill and replace: a program the interrupt cannot stop, timeout
	// 1 s, with one worker allowed, so the next job waits for the killed
	// worker to be reaped and its replacement to start.
	p = pool(*slop, jseval.Config{Workers: 1, Idle: 1, MemoryMB: 512, Timeout: time.Second})
	p.Warm()
	var killed, next []time.Duration
	for i := 0; i < 5; i++ {
		for p.Stats().Idle != 1 {
			time.Sleep(time.Millisecond)
		}
		time.Sleep(300 * time.Millisecond) // a fully started worker
		d, err := run(p, jseval.Job{Source: "return /(a+)+$/.test('a'.repeat(32) + 'b')"})
		if err == nil {
			panic("the regexp finished")
		}
		killed = append(killed, d)
		d, err = run(p, trivial)
		if err != nil {
			panic(err)
		}
		next = append(next, d)
	}
	fmt.Println("regexp, timeout 1 s, answered after:", stats(killed))
	fmt.Println("the next job, right after the kill (reap + start + job):", stats(next))
	fmt.Printf("stats: %+v\n", p.Stats())
	p.Close()
}
