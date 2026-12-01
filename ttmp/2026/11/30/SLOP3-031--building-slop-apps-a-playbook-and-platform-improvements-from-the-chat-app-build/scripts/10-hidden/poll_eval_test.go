package host

// Hidden acceptance suite (SLOP3-032): apps/poll, from 08-briefs/poll.md
// and common-interface.md alone. One subtest per rule; each makes its own
// polls. Needs eval_common_test.go.

import (
	"strings"
	"testing"
)

func TestEvalPoll(t *testing.T) {
	r := hevSetup(t, "poll", []string{"Ann", "Ben", "Cat", "Dee", "Eve"}, map[string]bool{"Ann": true, "Ben": true, "Cat": true})

	newPoll := func(t *testing.T, w *hevWho, q string, opts ...string) string {
		t.Helper()
		if len(opts) == 0 {
			opts = []string{"Red", "Green", "Blue"}
		}
		return hevID(t, "create", r.obj(t, w, "create", map[string]any{"question": q, "options": opts}), "id")
	}
	results := func(t *testing.T, w *hevWho, id string) map[string]any {
		t.Helper()
		return r.obj(t, w, "results", map[string]any{"poll": id})
	}
	create := func(q any, opts any) map[string]any {
		m := map[string]any{}
		if q != nil {
			m["question"] = q
		}
		if opts != nil {
			m["options"] = opts
		}
		return m
	}
	opts := func(n int, f func(i int) string) []string {
		out := []string{}
		for i := 0; i < n; i++ {
			out = append(out, f(i))
		}
		return out
	}
	letter := func(i int) string { return string(rune('A' + i)) }

	hevCommonRules(t, r, "polls", func(t *testing.T) string { return newPoll(t, r.trio().a, "Direct writes?") })

	// create {question, options} → {id}; "Polls are documents at polls/<id>."
	t.Run("create", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Lunch?", "Pizza", "Sushi", "Tacos")
		if r.doc(t, "polls/"+id) == nil {
			t.Errorf("no document polls/%s", id)
		}
	})

	// "question 1–200 characters"
	t.Run("create question length", func(t *testing.T) {
		g := r.trio()
		yn := []string{"Yes", "No"}
		r.fails(t, g.a, "create", create("", yn), "invalid_argument")
		r.fails(t, g.a, "create", create(strings.Repeat("q", 201), yn), "invalid_argument")
		r.fails(t, g.a, "create", create(nil, yn), "invalid_argument")
		r.obj(t, g.a, "create", create("Q", yn))
		r.obj(t, g.a, "create", create(strings.Repeat("q", 200), yn))
	})

	// "2–10 options"
	t.Run("create option count", func(t *testing.T) {
		g := r.trio()
		r.fails(t, g.a, "create", create("Count?", []string{}), "invalid_argument")
		r.fails(t, g.a, "create", create("Count?", []string{"Only"}), "invalid_argument")
		r.fails(t, g.a, "create", create("Count?", opts(11, letter)), "invalid_argument")
		r.fails(t, g.a, "create", create("Count?", nil), "invalid_argument")
		r.obj(t, g.a, "create", create("Two?", opts(2, letter)))
		r.obj(t, g.a, "create", create("Ten?", opts(10, letter)))
	})

	// "each 1–100 characters"
	t.Run("create option length", func(t *testing.T) {
		g := r.trio()
		r.fails(t, g.a, "create", create("Len?", []string{"Yes", ""}), "invalid_argument")
		r.fails(t, g.a, "create", create("Len?", []string{"Yes", strings.Repeat("o", 101)}), "invalid_argument")
		r.obj(t, g.a, "create", create("Len?", []string{"Y", strings.Repeat("o", 100)}))
	})

	// "distinct"
	t.Run("create options distinct", func(t *testing.T) {
		g := r.trio()
		r.fails(t, g.a, "create", create("Twice?", []string{"Yes", "No", "Yes"}), "invalid_argument")
	})

	// vote {poll, option} → {option}; "option is a 0-based index";
	// "counts[i] is the number of votes for option i".
	t.Run("vote", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Colour?")
		hevField(t, "vote", r.obj(t, g.b, "vote", map[string]any{"poll": id, "option": 2}), "option", 2)
		res := results(t, g.a, id)
		hevField(t, "results", res, "counts", []int{0, 0, 1})
		hevField(t, "results", res, "total", 1)
	})

	t.Run("vote option out of range", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Range?")
		r.fails(t, g.b, "vote", map[string]any{"poll": id, "option": -1}, "invalid_argument")
		r.fails(t, g.b, "vote", map[string]any{"poll": id, "option": 3}, "invalid_argument")
		res := results(t, g.a, id)
		hevField(t, "results after refused votes", res, "counts", []int{0, 0, 0})
		hevField(t, "results after refused votes", res, "total", 0)
	})

	t.Run("vote option not an integer", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Half?")
		r.fails(t, g.b, "vote", map[string]any{"poll": id, "option": 1.5}, "invalid_argument")
		hevField(t, "results after a refused vote", results(t, g.a, id), "total", 0)
	})

	// "one vote per person per poll, a second vote replaces the first"
	t.Run("second vote replaces", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Change?")
		r.obj(t, g.c, "vote", map[string]any{"poll": id, "option": 0})
		hevField(t, "second vote", r.obj(t, g.c, "vote", map[string]any{"poll": id, "option": 2}), "option", 2)
		res := results(t, g.a, id)
		hevField(t, "results after a changed vote", res, "counts", []int{0, 0, 1})
		hevField(t, "results after a changed vote", res, "total", 1)
		r.obj(t, g.c, "vote", map[string]any{"poll": id, "option": 2})
		res = results(t, g.a, id)
		hevField(t, "results after the same vote again", res, "counts", []int{0, 0, 1})
		hevField(t, "results after the same vote again", res, "total", 1)
	})

	// Votes from several people (three guests through their pages and the
	// store's owner through the CLI) add up per option.
	t.Run("counts across people", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Everyone?")
		r.obj(t, g.a, "vote", map[string]any{"poll": id, "option": 1})
		r.obj(t, g.b, "vote", map[string]any{"poll": id, "option": 1})
		r.obj(t, g.c, "vote", map[string]any{"poll": id, "option": 0})
		r.obj(t, r.admin, "vote", map[string]any{"poll": id, "option": 2})
		for _, w := range []*hevWho{g.c, r.admin} {
			res := results(t, w, id)
			hevField(t, "results read by "+w.label, res, "counts", []int{1, 2, 1})
			hevField(t, "results read by "+w.label, res, "total", 4)
		}
	})

	// "conflict on a closed poll"
	t.Run("vote on closed poll", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Closing?")
		r.obj(t, g.b, "vote", map[string]any{"poll": id, "option": 0})
		r.obj(t, g.a, "close", map[string]any{"poll": id})
		r.fails(t, g.c, "vote", map[string]any{"poll": id, "option": 1}, "conflict")
		r.fails(t, g.b, "vote", map[string]any{"poll": id, "option": 1}, "conflict")
		res := results(t, g.a, id)
		hevField(t, "results of a closed poll", res, "counts", []int{1, 0, 0})
		hevField(t, "results of a closed poll", res, "total", 1)
		hevField(t, "results of a closed poll", res, "closed", true)
	})

	// close {poll} → {closed: true}: "only the poll's creator or a store admin"
	t.Run("close by creator", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Mine to close?")
		hevField(t, "close", r.obj(t, g.a, "close", map[string]any{"poll": id}), "closed", true)
		hevField(t, "results", results(t, g.b, id), "closed", true)
	})

	t.Run("close by another guest refused", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Not yours?")
		r.fails(t, g.b, "close", map[string]any{"poll": id}, "permission_denied")
		hevField(t, "results", results(t, g.a, id), "closed", false)
		r.obj(t, g.c, "vote", map[string]any{"poll": id, "option": 0}) // still open
	})

	t.Run("close by store owner", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Owner closes?")
		hevField(t, "close", r.obj(t, r.admin, "close", map[string]any{"poll": id}), "closed", true)
		hevField(t, "results", results(t, g.a, id), "closed", true)
	})

	t.Run("close by store admin", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Admin closes?")
		hevField(t, "close", r.obj(t, r.mod, "close", map[string]any{"poll": id}), "closed", true)
		hevField(t, "results", results(t, g.a, id), "closed", true)
	})

	// results {poll} → {question, options, counts, total, closed, summary}
	t.Run("results", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Which day?", "Mon", "Tue")
		res := results(t, g.b, id)
		hevField(t, "results", res, "question", "Which day?")
		hevField(t, "results", res, "options", []string{"Mon", "Tue"})
		hevField(t, "results", res, "counts", []int{0, 0})
		hevField(t, "results", res, "total", 0)
		hevField(t, "results", res, "closed", false)
	})

	// "summary is null or {text, by}": null before anyone saved one.
	t.Run("results summary null", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "No summary yet?")
		hevField(t, "results", results(t, g.b, id), "summary", nil)
	})

	// saveSummary {poll, text} → {by}: "by is that person"; results then
	// carry summary {text, by}, "by the visitor id of the person who asked".
	t.Run("saveSummary", func(t *testing.T) {
		g := r.trio()
		id := newPoll(t, g.a, "Summarise me?")
		r.obj(t, g.b, "vote", map[string]any{"poll": id, "option": 0})
		text := "One vote, for Red."
		hevField(t, "saveSummary", r.obj(t, g.c, "saveSummary", map[string]any{"poll": id, "text": text}), "by", g.c.id)
		hevHas(t, "results", results(t, g.a, id), "summary", map[string]any{"text": text, "by": g.c.id})
	})
}
