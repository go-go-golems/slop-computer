package doc

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/dop251/goja"
)

// workbenchExample is a js block of the agent-workbench page that is directly
// followed by a yaml block: code for bench.evaluate, and what it prints.
var workbenchExample = regexp.MustCompile("(?s)```js\n(.*?)```\n+```yaml\n(.*?)```")

// The page's examples are what people and models copy, so each one runs here,
// in order and on one bench, against the kit in apps/examples/workbench.
func TestWorkbenchPageExamples(t *testing.T) {
	page, err := FS.ReadFile("tutorials/06-agent-workbench.md")
	if err != nil {
		t.Fatal(err)
	}
	vm := goja.New()
	for _, f := range []string{"kit.js", "plan.js"} {
		src, err := os.ReadFile(filepath.Join("..", "..", "apps", "examples", "workbench", f))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := vm.RunScript(f, string(src)); err != nil {
			t.Fatalf("%s: %v", f, err)
		}
	}
	if _, err := vm.RunString(`const page = PlanBench.createPlanBench(); let printed;
		const example = code => { printed = undefined; page.evaluate(code).then(t => { printed = t }, e => { printed = 'evaluate failed: ' + e }) }`); err != nil {
		t.Fatal(err)
	}
	examples := workbenchExample.FindAllStringSubmatch(string(page), -1)
	if len(examples) < 10 {
		t.Fatalf("found %d examples with a result: is the page's format as before?", len(examples))
	}
	for _, m := range examples {
		if err := vm.Set("code", m[1]); err != nil {
			t.Fatal(err)
		}
		if _, err := vm.RunString("example(code)"); err != nil {
			t.Fatal(err)
		}
		v, err := vm.RunString("printed")
		if err != nil {
			t.Fatal(err)
		}
		if got, want := strings.TrimSpace(v.String()), strings.TrimSpace(m[2]); got != want {
			t.Errorf("the page's example\n%s\nprints\n%s\nand the page says\n%s", m[1], got, want)
		}
	}

	missing, err := vm.RunString(`[...page.bench.records.keys()].filter(n => !page.bench.help(n).text).join()`)
	if err != nil {
		t.Fatal(err)
	}
	if missing.String() != "" {
		t.Errorf("members without a text: %s", missing)
	}
}
