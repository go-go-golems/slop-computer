package jseval

import "syscall"

// sysProcAttr: the worker's own process group, so the server kills it and
// anything it started with one signal, and SIGKILL when the server dies.
func sysProcAttr() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGKILL}
}

// fdDir lists the server's open file descriptors.
const fdDir = "/proc/self/fd"
