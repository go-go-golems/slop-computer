// Experiment: a child process that limits its own data segment (RLIMIT_DATA)
// and then allocates without bound dies alone; the parent keeps running and
// sees the exit. This is the mechanism P1w relies on (Linux).
package main

import (
	"fmt"
	"os"
	"os/exec"
	"runtime/debug"
	"syscall"
	"time"
)

func child() {
	lim := uint64(256 << 20)
	if err := syscall.Setrlimit(syscall.RLIMIT_DATA, &syscall.Rlimit{Cur: lim, Max: lim}); err != nil {
		fmt.Println("setrlimit:", err)
		os.Exit(2)
	}
	debug.SetGCPercent(-1) // keep everything, as a hostile program would
	var keep [][]byte
	for i := 0; ; i++ {
		keep = append(keep, make([]byte, 16<<20))
		if i%4 == 0 {
			fmt.Fprintf(os.Stderr, "child: %d MiB\n", (i+1)*16)
		}
	}
}

func main() {
	if os.Getenv("RLIMIT_CHILD") == "1" {
		child()
		return
	}
	cmd := exec.Command(os.Args[0])
	cmd.Env = []string{"RLIMIT_CHILD=1"}
	out, err := cmd.CombinedOutput()
	start := time.Now()
	lines := string(out)
	if len(lines) > 600 {
		lines = lines[:300] + "\n…\n" + lines[len(lines)-300:]
	}
	fmt.Printf("child output (trimmed):\n%s\n", lines)
	fmt.Printf("child exit: %v\n", err)
	fmt.Printf("parent still running %v later: yes\n", time.Since(start).Round(time.Millisecond))
}
