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

// workbenchVM is a JS engine with the kit and the example of apps/examples/workbench.
func workbenchVM(t *testing.T) *goja.Runtime {
	t.Helper()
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
	return vm
}

// The page's examples are what people and models copy, so each one runs here,
// in order and on one bench, against the kit in apps/examples/workbench.
func TestWorkbenchPageExamples(t *testing.T) {
	page, err := FS.ReadFile("tutorials/06-agent-workbench.md")
	if err != nil {
		t.Fatal(err)
	}
	vm := workbenchVM(t)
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

// What the page promises beyond its examples. Each case is the body of an async
// function that returns a text.
func TestWorkbenchBehaviour(t *testing.T) {
	const helpers = `
		const make = (text, host) => { const b = PlanBench.createPlanBench(host); if (text) { b.st.files['plan.js'] = text; b.run(); } return b };
		const edited = (b, find, replace) => { b.st.files['plan.js'] = b.st.files['plan.js'].replace(find, replace); return String(b.run().changed) };
		const button = () => { const on = []; return { aborted: false, addEventListener: (_, f) => on.push(f),
			removeEventListener: (_, f) => on.splice(on.indexOf(f), 1), press() { this.aborted = true; on.slice().forEach(f => f()) } } };
		const ask = open => ({ changed() {}, ask: () => new Promise(done => { open.answer = done }) });
		const later = async () => { for (let i = 0; i < 50; i++) await null };`
	cases := []struct{ name, js, want string }{
		{"a rehearsal follows the waiting steps, not the text",
			`const b = make("return plan('x').steps(step('dump').runs('d'), step('web').deploys('web').after('api'), step('api').deploys('api').after('dump').check('health', { accept: ms => ms < 200 }))");
			 b.st.readings.health = 450; const r = await b.bench.api.rehearse(); return r.stopped + '; done ' + r.done + '; left ' + r.left`,
			"at step api; done dump; left api,web"},
		{"a step waits for what a left-out step waited for",
			`const b = make("return plan('x').steps(step('c').after('b'), step('b').after('a').when(() => false), step('a').after())");
			 return b.st.ir.steps.map(s => s.id + ' after ' + (s.after.join() || 'nothing')).join('; ')`,
			"a after nothing; c after a"},
		{"steps that wait for each other are an error",
			`return make("return plan('x').steps(step('a').after('b'), step('b').after('a'))").st.problem`,
			"These steps wait for each other: a, b. A step without .after() waits for the one before it; .after() without a name waits for nothing."},
		{"the receipt shows a changed condition",
			`return edited(make(), 'ms < 200', 'ms < 500')`,
			"step api: health check: accept ms => ms < 200 → accept ms => ms < 500"},
		{"the receipt shows a second check of the same type",
			`return edited(make(), "check('smoke')", "check('smoke').check('smoke')")`,
			"step web: + smoke check"},
		{"a value inside a lambda cannot be compared, and the receipt says so",
			`const b = make("const limit = 200; return plan('x').steps(step('api').check('health', { accept: ms => ms < limit }))"); return edited(b, '= 200', '= 500')`,
			"nothing that can be compared. If a value inside an accept lambda is new, only a rehearsal shows it."},
		{"two rehearsals at once do not mix",
			`const b = make(), r = await Promise.all([b.bench.api.rehearse(), b.bench.api.rehearse()]); return r.map(x => x.done).join(' | ')`,
			"dump,db,queue,api,web | dump,db,queue,api,web"},
		{"Stop during a question ends the code, also when it catches the error",
			`const open = {}, b = make('', ask(open)), stop = button(), tool = b.bench.tool({ scope: b.scope });
			 const r = tool.execute({ code: "bench.readings.set('health', 1); try { await bench.ask('?') } catch {} bench.params.set({ replicas: 7 })" }, { signal: stop });
			 await later(); stop.press(); open.answer(null); const text = await r; await later();
			 return text.split('\n')[0] + ' / ' + /readings.set/.test(text) + ' / ' + b.st.ir.params.replicas`,
			"error: Stopped before it was finished. Nothing after this point has run. / true / 3"},
		{"Stop frees the page from code that never ends",
			`const b = make(), stop = button(); b.bench.tool().execute({ code: 'await new Promise(() => {})' }, { signal: stop });
			 await later(); stop.press(); return await b.evaluate('return 1')`,
			"result: 1"},
		{"a later Stop does not touch code that has finished",
			`const b = make(), stop = button(), tool = b.bench.tool({ scope: b.scope });
			 await tool.execute({ code: "bench.use(fragment('f', { steps: { all() { return bench.steps().count() } } }))" }, { signal: stop });
			 stop.press(); return await b.evaluate('return bench.steps().all()')`,
			"result: 5"},
		{"a fragment works for the call that uses it",
			`const b = make(), stop = button(), tool = b.bench.tool({ scope: b.scope });
			 await tool.execute({ code: "bench.use(fragment('f', { steps: { slow() { return bench.readings.set('health', 450) } } }))" });
			 const text = await tool.execute({ code: "bench.steps().slow(); return 'ok'" }); b.st.readings.health = 1;
			 const r = tool.execute({ code: 'await null; await null; await null; bench.steps().slow()' }, { signal: stop }); await null; stop.press(); await r; await later();
			 return /readings.set/.test(text) + ' / ' + b.st.readings.health`,
			"true / 1"},
		{"calls that take turns are refused, and then end the run",
			`let ended = false; const tool = make().bench.tool({ stop: () => { ended = true } }), out = [];
			 for (const code of ['return 1', 'return 2', 'return 1', 'return 2', 'return 1', 'return 2']) out.push(await tool.execute({ code }).then(t => /^same:/m.test(t) ? 'same' : 'new', () => 'refused'));
			 return out.join() + ' / ' + ended`,
			"new,new,same,same,refused,refused / true"},
		{"a new result starts the count of repeated calls again",
			`const tool = make().bench.tool(), out = [];
			 for (const code of ['return 1', 'return 1', 'return 3', 'return 1', 'return 4', 'return 1']) out.push(await tool.execute({ code }).then(t => /^same:/m.test(t) ? 'same' : 'new', () => 'refused'));
			 return out.join()`,
			"new,same,new,same,new,same"},
		{"read-only stops the agent, not the person",
			`const b = make(); b.bench.readOnly = true; const text = await b.bench.tool().execute({ code: 'bench.params.set({ replicas: 5 })' });
			 b.bench.api.params.set({ replicas: 4 }); return /read-only/.test(text) + ' / ' + b.st.ir.params.replicas`,
			"true / 4"},
		{"what the person changes meanwhile is not the work of the code",
			`const open = {}, b = make('', ask(open)), r = b.evaluate("return (await bench.ask('?')).answer"); await later();
			 b.bench.api.readings.set('health', 9); open.answer({ answer: 'yes' }); const text = await r;
			 return /^changed:/m.test(text) + ' / ' + /^changed by the person meanwhile:\n  - readings.set:/m.test(text)`,
			"false / true"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			vm := workbenchVM(t)
			v, err := vm.RunString(helpers + "\n(async () => {" + c.js + "\n})()")
			if err != nil {
				t.Fatal(err)
			}
			p, ok := v.Export().(*goja.Promise)
			if !ok {
				t.Fatal("the case returned no promise")
			}
			if p.State() != goja.PromiseStateFulfilled || p.Result().String() != c.want {
				t.Errorf("state %v\ngot  %v\nwant %s", p.State(), p.Result(), c.want)
			}
		})
	}
}
