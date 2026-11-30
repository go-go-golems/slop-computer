//go:build unix

package jseval

import (
	"os"
	"strconv"
	"syscall"
)

// closeInheritedOnExec marks every descriptor from 3 up close-on-exec, so a
// worker starts with stdin, stdout and stderr only (§7.1). os/exec does not
// close a child's other descriptors; it relies on close-on-exec, which Go sets
// on every descriptor it opens but which a descriptor the server inherited at
// its own start (from its parent, a supervisor, a CI runner) does not have.
// Without this, such a descriptor reaches every worker. Marking a Go
// descriptor again changes nothing, and the server itself keeps using all of
// them.
func closeInheritedOnExec() {
	ents, err := os.ReadDir(fdDir)
	if err != nil {
		return
	}
	for _, e := range ents {
		if fd, err := strconv.Atoi(e.Name()); err == nil && fd > 2 {
			syscall.CloseOnExec(fd)
		}
	}
}
