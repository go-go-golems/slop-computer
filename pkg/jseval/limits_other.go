//go:build unix && !linux

package jseval

import (
	"fmt"
	"os"
)

// setLimits limits the worker's own process where the system allows. Only
// Linux has a memory limit that holds for a Go program (RLIMIT_DATA); here
// the heap watchdog and the server's timeout are all there is, which is
// acceptable for development (production runs the Linux image).
func setLimits(c WorkerConfig) error {
	fmt.Fprintf(os.Stderr, "eval-worker: no memory limit on this system: only the heap watchdog (%d MiB) bounds a program's memory\n", c.MemoryMB)
	return commonLimits(c)
}
