// Experiment: does goja's Interrupt stop each kind of runaway program, and how
// fast? Interrupt is checked by the VM between instructions, so code stuck
// inside one native builtin (a regexp, a huge repeat) may not be stopped.
package main

import (
	"fmt"
	"runtime"
	"time"

	"github.com/dop251/goja"
)

func run(name, src string) {
	vm := goja.New()
	t := time.AfterFunc(200*time.Millisecond, func() { vm.Interrupt("timeout") })
	defer t.Stop()
	var before runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&before)
	start := time.Now()
	_, err := vm.RunString(src)
	el := time.Since(start)
	var after runtime.MemStats
	runtime.ReadMemStats(&after)
	res := "finished"
	if err != nil {
		res = fmt.Sprintf("error: %.60s", err.Error())
	}
	fmt.Printf("%-28s returned after %8v (interrupt at 200ms); heap grew %6d MiB; %s\n",
		name, el.Round(time.Millisecond), (int64(after.HeapAlloc)-int64(before.HeapAlloc))>>20, res)
}

func main() {
	run("plain loop", `for(;;){}`)
	run("array growth (bounded)", `const a=[]; for(let i=0;i<2e7;i++) a.push(i); a.length`)
	run("one big repeat", `const s='x'.repeat(2**28); s.length`)
	run("regexp backtracking", `/(a+)+$/.test('a'.repeat(27)+'b')`)
}
