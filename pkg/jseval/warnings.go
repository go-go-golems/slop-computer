package jseval

import (
	"fmt"
	"os"
	"runtime"
	"strconv"
	"strings"
)

// IdleWorkerMB is about what an idle worker holds resident (phase 6 of
// SLOP3-029 measured 58 MiB on linux/amd64), for the container-fit check.
const IdleWorkerMB = 64

// Warnings are what the server should say at start about its eval
// workers: a system without a memory limit for them, and workers whose
// limits do not fit the container's (cgroup v2 memory.max).
func Warnings(workers, memoryMB int) []string {
	limit, path, ok := cgroupMemoryMax()
	return warnings(runtime.GOOS, workers, memoryMB, limit, path, ok)
}

func warnings(goos string, workers, memoryMB int, limit uint64, path string, ok bool) []string {
	var out []string
	if goos != "linux" {
		out = append(out, fmt.Sprintf("eval workers on %s have no memory limit: only the heap watchdog (%d MiB) and the timeout bound a program (production runs Linux)", goos, memoryMB))
	}
	if ok {
		need := uint64(workers) * uint64(memoryMB+IdleWorkerMB) << 20
		if need > limit/4*3 {
			out = append(out, fmt.Sprintf("eval workers may use %d MiB (%d × (%d + %d MiB)), more than 3/4 of this container's memory (%d MiB, %s): the kernel could kill the server for them; lower eval.workers or eval.memory_mb, or raise the container's limit",
				need>>20, workers, memoryMB, IdleWorkerMB, limit>>20, path))
		}
	}
	return out
}

// cgroupMemoryMax is this process's cgroup v2 memory limit, when it has
// one it can read.
func cgroupMemoryMax() (uint64, string, bool) {
	paths := []string{"/sys/fs/cgroup/memory.max"}
	if b, err := os.ReadFile("/proc/self/cgroup"); err == nil {
		for _, line := range strings.Split(string(b), "\n") {
			if rest, ok := strings.CutPrefix(line, "0::"); ok && rest != "/" && rest != "" {
				paths = append([]string{"/sys/fs/cgroup" + rest + "/memory.max"}, paths...)
			}
		}
	}
	for _, p := range paths {
		b, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		v := strings.TrimSpace(string(b))
		if v == "max" {
			return 0, p, false
		}
		n, err := strconv.ParseUint(v, 10, 64)
		if err != nil {
			continue
		}
		return n, p, true
	}
	return 0, "", false
}
