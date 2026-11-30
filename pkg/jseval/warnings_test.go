package jseval

import (
	"strings"
	"testing"
)

func TestWarnings(t *testing.T) {
	if w := warnings("linux", 4, 512, 0, "", false); len(w) != 0 {
		t.Fatalf("linux, no cgroup limit: %v", w)
	}
	// 4 × (512 + 64) MiB = 2304 MiB: fits in 4 GiB (3/4 is 3072), not in 2 GiB.
	if w := warnings("linux", 4, 512, 4<<30, "/sys/fs/cgroup/memory.max", true); len(w) != 0 {
		t.Fatalf("4 GiB: %v", w)
	}
	w := warnings("linux", 4, 512, 2<<30, "/sys/fs/cgroup/memory.max", true)
	if len(w) != 1 || !strings.Contains(w[0], "2304 MiB") || !strings.Contains(w[0], "2048 MiB") {
		t.Fatalf("2 GiB: %v", w)
	}
	if w := warnings("darwin", 4, 512, 0, "", false); len(w) != 1 || !strings.Contains(w[0], "no memory limit") {
		t.Fatalf("darwin: %v", w)
	}
}
