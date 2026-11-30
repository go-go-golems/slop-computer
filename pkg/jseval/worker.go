//go:build unix

package jseval

import (
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"
)

// The worker's exit statuses besides 0 (the server closed its stdin) and
// 2 (the Go runtime's own fatal errors, out of memory among them).
const (
	ExitMemory = 3 // the heap watchdog: the job passed the memory limit
	ExitCPU    = 4 // SIGXCPU: the job passed its CPU time
	ExitBroken = 5 // a message the worker could not follow
)

// WorkerConfig is what a worker is started with (its flags).
type WorkerConfig struct {
	MemoryMB   int // RLIMIT_DATA, and the watchdog's limit
	CPUSeconds int // RLIMIT_CPU per job
	Jobs       int // jobs the worker runs before it is retired: its CPU budget is Jobs+1 times CPUSeconds
}

// Args are the flags that start a worker with c (after "eval-worker").
func (c WorkerConfig) Args() []string {
	return []string{"--memory-mb", fmt.Sprint(c.MemoryMB), "--cpu-seconds", fmt.Sprint(c.CPUSeconds), "--jobs", fmt.Sprint(c.Jobs)}
}

// WorkerMain is `slop eval-worker`: it limits its own process (memory,
// CPU, files, core dumps; the OOM killer's first choice), starts the heap
// watchdog, and serves jobs on stdin and stdout until stdin ends. Nothing
// a program runs comes before the limits. It returns only on a protocol
// error or a limit it could not set; the caller exits non-zero.
func WorkerMain(args []string) error {
	c, err := WorkerSetup(args)
	if err != nil {
		return err
	}
	peak := watchHeap(uint64(c.MemoryMB) << 20)
	err = serve(os.Stdin, os.Stdout, hooks{
		beforeJob: func(Limits) error { return jobCPU(c) },
		peak:      peak,
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, "eval-worker:", err)
		os.Exit(ExitBroken)
	}
	return nil
}

// WorkerSetup is WorkerMain before it serves: it parses the worker's flags
// and limits the process (SIGXCPU exits ExitCPU). Tests' fake workers use
// it to be limited exactly as a real one.
func WorkerSetup(args []string) (WorkerConfig, error) {
	fs := flag.NewFlagSet("eval-worker", flag.ContinueOnError)
	c := WorkerConfig{}
	fs.IntVar(&c.MemoryMB, "memory-mb", 256, "what a program may add to the idle worker's memory (RLIMIT_DATA), MiB")
	fs.IntVar(&c.CPUSeconds, "cpu-seconds", 70, "CPU time per job (RLIMIT_CPU), seconds")
	fs.IntVar(&c.Jobs, "jobs", 100, "jobs before the worker is retired")
	if err := fs.Parse(args); err != nil {
		return c, err
	}
	if c.MemoryMB <= 0 || c.CPUSeconds <= 0 || c.Jobs <= 0 {
		return c, fmt.Errorf("eval-worker: --memory-mb, --cpu-seconds and --jobs must be positive")
	}
	if err := setLimits(c); err != nil {
		return c, fmt.Errorf("eval-worker: %w", err)
	}
	xcpu := make(chan os.Signal, 1)
	signal.Notify(xcpu, syscall.SIGXCPU)
	go func() {
		<-xcpu
		os.Exit(ExitCPU)
	}()
	return c, nil
}

// jobCPU gives the next job c.CPUSeconds of CPU time from now: the soft
// RLIMIT_CPU (SIGXCPU) moves up per job, under the hard limit setLimits
// set for the worker's life.
func jobCPU(c WorkerConfig) error {
	var ru syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &ru); err != nil {
		return err
	}
	used := uint64(ru.Utime.Sec + ru.Stime.Sec + 1)
	var l syscall.Rlimit
	if err := syscall.Getrlimit(syscall.RLIMIT_CPU, &l); err != nil {
		return err
	}
	l.Cur = used + uint64(c.CPUSeconds)
	if l.Cur > l.Max {
		return fmt.Errorf("the worker used its CPU budget")
	}
	return syscall.Setrlimit(syscall.RLIMIT_CPU, &l)
}

// commonLimits are the limits every unix worker sets: CPU (hard, for its
// life), files, no file writes, no core dumps.
func commonLimits(c WorkerConfig) error {
	cpu := uint64(c.CPUSeconds) * uint64(c.Jobs+1)
	for _, l := range []struct {
		name     string
		res      int
		cur, max uint64
	}{
		{"RLIMIT_CPU", syscall.RLIMIT_CPU, uint64(c.CPUSeconds), cpu},
		{"RLIMIT_NOFILE", syscall.RLIMIT_NOFILE, 16, 16},
		{"RLIMIT_FSIZE", syscall.RLIMIT_FSIZE, 0, 0},
		{"RLIMIT_CORE", syscall.RLIMIT_CORE, 0, 0},
	} {
		if err := syscall.Setrlimit(l.res, &syscall.Rlimit{Cur: l.cur, Max: l.max}); err != nil {
			return fmt.Errorf("%s: %w", l.name, err)
		}
	}
	return nil
}
