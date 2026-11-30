//go:build unix && !linux

package jseval

import "syscall"

// sysProcAttr: the worker's own process group (no Pdeathsig outside Linux).
func sysProcAttr() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{Setpgid: true}
}

// fdDir lists the server's open file descriptors.
const fdDir = "/dev/fd"
