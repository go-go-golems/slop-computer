package jseval

import (
	"bytes"
	"fmt"
	"os"
	"strconv"
	"syscall"
)

// setLimits limits the worker's own process (SLOP3-029 §7.2). RLIMIT_DATA,
// not RLIMIT_AS: since Linux 4.7 it counts private writable mappings, which
// is what the Go heap is, and not the address space the runtime reserves
// without using. The worker asks the OOM killer to choose it first.
//
// The limit is the worker's data size when it starts plus MemoryMB: slop
// links SQLite through cgo, so the Go runtime starts its threads with
// pthread_create, whose 8 MiB stacks are private writable mappings that
// RLIMIT_DATA counts (an idle worker has about 140 MiB of them and of the
// runtime's own, with 60 MiB resident). MemoryMB is what a program may add.
func setLimits(c WorkerConfig) error {
	// Before RLIMIT_NOFILE and RLIMIT_FSIZE: it opens a file to write.
	if err := os.WriteFile("/proc/self/oom_score_adj", []byte("1000"), 0); err != nil {
		return fmt.Errorf("oom_score_adj: %w", err)
	}
	base, err := vmData()
	if err != nil {
		return err
	}
	mem := base + uint64(c.MemoryMB)<<20
	if err := syscall.Setrlimit(syscall.RLIMIT_DATA, &syscall.Rlimit{Cur: mem, Max: mem}); err != nil {
		return fmt.Errorf("RLIMIT_DATA: %w", err)
	}
	return commonLimits(c)
}

// vmData is the process's data size now (VmData in /proc/self/status).
func vmData() (uint64, error) {
	b, err := os.ReadFile("/proc/self/status")
	if err != nil {
		return 0, err
	}
	for _, line := range bytes.Split(b, []byte("\n")) {
		if v, ok := bytes.CutPrefix(line, []byte("VmData:")); ok {
			kb, err := strconv.ParseUint(string(bytes.TrimSuffix(bytes.TrimSpace(v), []byte(" kB"))), 10, 64)
			if err != nil {
				return 0, fmt.Errorf("VmData %q: %w", v, err)
			}
			return kb << 10, nil
		}
	}
	return 0, fmt.Errorf("no VmData in /proc/self/status")
}
