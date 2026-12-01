package host

// Hidden acceptance suite (SLOP3-032): apps/qa, from 08-briefs/qa.md and
// common-interface.md alone. One subtest per rule; each asks its own
// questions (the queue subtests look only at their own questions' places).
// Needs eval_common_test.go.

import (
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestEvalQA(t *testing.T) {
	r := hevSetup(t, "qa", []string{"Ann", "Ben", "Cat", "Dee", "Eve"}, map[string]bool{"Ann": true, "Ben": true, "Cat": true})

	ask := func(t *testing.T, w *hevWho, text string) string {
		t.Helper()
		return hevID(t, "ask", r.obj(t, w, "ask", map[string]any{"text": text}), "id")
	}
	// "Questions are documents at questions/<id> with at least the fields
	// text, author (the visitor id), votes and state (open, answered or
	// hidden), plus answer: {text, by} and draft: {text, by} once made."
	question := func(t *testing.T, id string) map[string]any {
		t.Helper()
		d := r.doc(t, "questions/"+id)
		if d == nil {
			t.Fatalf("no document questions/%s", id)
		}
		return d
	}
	// queue {} → [{id, text, votes, author, name, state}]
	queue := func(t *testing.T, w *hevWho) []map[string]any {
		t.Helper()
		res := r.ok(t, w, "queue", map[string]any{})
		list, ok := res.([]any)
		if !ok {
			t.Fatalf("queue: want an array, got %s", hevJSON(res))
		}
		out := []map[string]any{}
		for _, x := range list {
			m, ok := x.(map[string]any)
			if !ok {
				t.Fatalf("queue: an entry is not an object: %s", hevJSON(x))
			}
			out = append(out, m)
		}
		return out
	}
	entry := func(q []map[string]any, id string) map[string]any {
		for _, e := range q {
			if e["id"] == id {
				return e
			}
		}
		return nil
	}
	// order is the ids of q that are in ids, in the queue's order.
	order := func(q []map[string]any, ids ...string) []string {
		in := map[string]bool{}
		for _, id := range ids {
			in[id] = true
		}
		out := []string{}
		for _, e := range q {
			if id, _ := e["id"].(string); in[id] {
				out = append(out, id)
			}
		}
		return out
	}
	votesIn := func(t *testing.T, id string) any {
		t.Helper()
		e := entry(queue(t, r.guests["Ann"]), id) // any guest reads the queue
		if e == nil {
			t.Fatalf("question %s not in the queue", id)
		}
		return e["votes"]
	}
	inQueue := func(t *testing.T, id string) bool {
		t.Helper()
		return entry(queue(t, r.guests["Ben"]), id) != nil
	}
	noField := func(t *testing.T, what string, d map[string]any, key string) {
		t.Helper()
		if d[key] != nil {
			t.Errorf("%s: %s = %s after refused calls", what, key, hevJSON(d[key]))
		}
	}

	hevCommonRules(t, r, "questions", func(t *testing.T) string { return ask(t, r.trio().a, "Direct writes?") })

	// ask {text} → {id}: an open question by the caller, with no votes yet
	// (the document's votes may be a count or a collection of voters).
	t.Run("ask", func(t *testing.T) {
		g := r.trio()
		id := ask(t, g.a, "What is slop?")
		q := question(t, id)
		hevField(t, "question", q, "text", "What is slop?")
		hevField(t, "question", q, "author", g.a.id)
		hevField(t, "question", q, "state", "open")
		v, ok := q["votes"]
		switch x := v.(type) {
		case float64:
			ok = ok && x == 0
		case []any:
			ok = ok && len(x) == 0
		case map[string]any:
			ok = ok && len(x) == 0
		default:
			ok = false
		}
		if !ok {
			t.Errorf("question: votes = %s, want no votes yet (0, [] or {})", hevJSON(v))
		}
	})

	// "text 1–1000 characters"
	t.Run("ask text length", func(t *testing.T) {
		g := r.trio()
		r.fails(t, g.a, "ask", map[string]any{"text": ""}, "invalid_argument")
		r.fails(t, g.a, "ask", map[string]any{"text": strings.Repeat("w", 1001)}, "invalid_argument")
		r.fails(t, g.a, "ask", map[string]any{}, "invalid_argument")
		hevField(t, "question of 1", question(t, ask(t, g.a, "?")), "text", "?")
		hevField(t, "question of 1000", question(t, ask(t, g.a, strings.Repeat("w", 1000))), "text", strings.Repeat("w", 1000))
	})

	// upvote {id} → {votes}
	t.Run("upvote", func(t *testing.T) {
		g := r.trio()
		id := ask(t, g.a, "Upvote me?")
		hevField(t, "one upvote", r.obj(t, g.b, "upvote", map[string]any{"id": id}), "votes", 1)
		hevField(t, "a second person's upvote", r.obj(t, g.c, "upvote", map[string]any{"id": id}), "votes", 2)
		if v := votesIn(t, id); !hevSame(v, 2) {
			t.Errorf("queue: votes = %s, want 2", hevJSON(v))
		}
	})

	// "one vote per person per question (again: no change)"
	// The count is unchanged whatever the second call answers...
	t.Run("upvote again no change", func(t *testing.T) {
		g := r.trio()
		id := ask(t, g.a, "Upvote me twice?")
		hevField(t, "first upvote", r.obj(t, g.b, "upvote", map[string]any{"id": id}), "votes", 1)
		r.try(t, g.b, "upvote", map[string]any{"id": id})
		if v := votesIn(t, id); !hevSame(v, 1) {
			t.Errorf("queue after a second upvote by the same person: votes = %s, want 1", hevJSON(v))
		}
	})

	// ...and the brief's "(again: no change)" reads as a call that
	// succeeds and answers the unchanged count (not an error).
	t.Run("upvote again succeeds", func(t *testing.T) {
		g := r.trio()
		id := ask(t, g.a, "Upvote me twice, politely?")
		r.obj(t, g.c, "upvote", map[string]any{"id": id})
		hevField(t, "second upvote", r.obj(t, g.c, "upvote", map[string]any{"id": id}), "votes", 1)
	})

	// "not on your own question (invalid_argument)"
	t.Run("upvote own question refused", func(t *testing.T) {
		g := r.trio()
		id := ask(t, g.a, "Can I upvote myself?")
		r.fails(t, g.a, "upvote", map[string]any{"id": id}, "invalid_argument")
		if v := votesIn(t, id); !hevSame(v, 0) {
			t.Errorf("queue: votes = %s, want 0", hevJSON(v))
		}
	})

	// answer {id, text} → {state: 'answered'}: "store admins only"; the
	// question then has answer {text, by}.
	answerBy := func(t *testing.T, w *hevWho) {
		g := r.trio()
		id := ask(t, g.a, "Who answers?")
		hevField(t, "answer", r.obj(t, w, "answer", map[string]any{"id": id, "text": "The moderators."}), "state", "answered")
		q := question(t, id)
		hevField(t, "question", q, "state", "answered")
		hevHas(t, "question", q, "answer", map[string]any{"text": "The moderators.", "by": w.id})
		if inQueue(t, id) {
			t.Errorf("an answered question is in the queue")
		}
	}
	t.Run("answer by store owner", func(t *testing.T) { answerBy(t, r.admin) })
	t.Run("answer by store admin", func(t *testing.T) { answerBy(t, r.mod) })

	t.Run("answer by guests refused", func(t *testing.T) {
		g := r.trio()
		id := ask(t, g.a, "May I answer?")
		r.fails(t, g.a, "answer", map[string]any{"id": id, "text": "Yes."}, "permission_denied")
		r.fails(t, g.b, "answer", map[string]any{"id": id, "text": "Yes."}, "permission_denied")
		q := question(t, id)
		hevField(t, "question", q, "state", "open")
		noField(t, "question", q, "answer")
	})

	// hide {id} → {state: 'hidden'}: "the asker or a store admin"
	// w nil: the asker.
	hideBy := func(t *testing.T, w *hevWho) {
		g := r.trio()
		if w == nil {
			w = g.a
		}
		id := ask(t, g.a, "Hide me?")
		hevField(t, "hide", r.obj(t, w, "hide", map[string]any{"id": id}), "state", "hidden")
		hevField(t, "question", question(t, id), "state", "hidden")
		if inQueue(t, id) {
			t.Errorf("a hidden question is in the queue")
		}
	}
	t.Run("hide by asker", func(t *testing.T) { hideBy(t, nil) })
	t.Run("hide by store owner", func(t *testing.T) { hideBy(t, r.admin) })
	t.Run("hide by store admin", func(t *testing.T) { hideBy(t, r.mod) })

	t.Run("hide by another guest refused", func(t *testing.T) {
		g := r.trio()
		id := ask(t, g.a, "Not yours to hide?")
		r.fails(t, g.b, "hide", map[string]any{"id": id}, "permission_denied")
		hevField(t, "question", question(t, id), "state", "open")
		if !inQueue(t, id) {
			t.Errorf("an open question is not in the queue")
		}
	})

	// draft {id, text} → {by}: "stores the model's draft answer ... store
	// admins only"; the question then has draft {text, by}. A draft does
	// not answer the question.
	draftBy := func(t *testing.T, w *hevWho) {
		g := r.trio()
		id := ask(t, g.a, "Draft an answer?")
		hevField(t, "draft", r.obj(t, w, "draft", map[string]any{"id": id, "text": "A draft."}), "by", w.id)
		q := question(t, id)
		hevHas(t, "question", q, "draft", map[string]any{"text": "A draft.", "by": w.id})
		hevField(t, "question after a draft", q, "state", "open")
	}
	t.Run("draft by store owner", func(t *testing.T) { draftBy(t, r.admin) })
	t.Run("draft by store admin", func(t *testing.T) { draftBy(t, r.mod) })

	t.Run("draft by guests refused", func(t *testing.T) {
		g := r.trio()
		id := ask(t, g.a, "May I draft?")
		r.fails(t, g.a, "draft", map[string]any{"id": id, "text": "My draft."}, "permission_denied")
		r.fails(t, g.b, "draft", map[string]any{"id": id, "text": "Another guest's draft."}, "permission_denied")
		noField(t, "question", question(t, id), "draft")
	})

	// "open questions, most votes first, then oldest first"
	t.Run("queue order", func(t *testing.T) {
		g := r.trio()
		pause := func() { time.Sleep(15 * time.Millisecond) } // distinct creation times
		q1 := ask(t, g.a, "Q1: oldest, no votes")
		pause()
		q2 := ask(t, g.b, "Q2: one vote")
		pause()
		q3 := ask(t, g.a, "Q3: two votes")
		pause()
		q4 := ask(t, g.c, "Q4: newest, no votes")
		r.obj(t, g.a, "upvote", map[string]any{"id": q2})
		r.obj(t, g.b, "upvote", map[string]any{"id": q3})
		r.obj(t, g.c, "upvote", map[string]any{"id": q3})
		want := []string{q3, q2, q1, q4}
		// The data separates the rule from its likely wrong variants.
		for name, wrong := range map[string][]string{
			"oldest first":              {q1, q2, q3, q4},
			"newest first":              {q4, q3, q2, q1},
			"most votes, then newest":   {q3, q2, q4, q1},
			"fewest votes, then oldest": {q1, q4, q2, q3},
		} {
			if reflect.DeepEqual(want, wrong) {
				t.Fatalf("test data does not separate %q", name)
			}
		}
		for _, w := range []*hevWho{g.b, r.admin} {
			if got := order(queue(t, w), q1, q2, q3, q4); !reflect.DeepEqual(got, want) {
				t.Errorf("queue read by %s: order %v, want %v (Q3 two votes, Q2 one, Q1 then Q4 none)", w.label, got, want)
			}
		}
	})

	// "open questions": hidden and answered ones are not in the queue,
	// whatever their votes.
	t.Run("queue excludes hidden and answered", func(t *testing.T) {
		g := r.trio()
		open := ask(t, g.a, "Still open")
		hidden := ask(t, g.b, "Hidden by its asker")
		answered := ask(t, g.c, "Answered by the owner")
		for _, w := range []*hevWho{g.a, g.c} {
			r.obj(t, w, "upvote", map[string]any{"id": hidden})
		}
		for _, w := range []*hevWho{g.a, g.b} {
			r.obj(t, w, "upvote", map[string]any{"id": answered})
		}
		r.obj(t, g.b, "hide", map[string]any{"id": hidden})
		r.obj(t, r.admin, "answer", map[string]any{"id": answered, "text": "Done."})
		q := queue(t, g.c)
		if got := order(q, open, hidden, answered); !reflect.DeepEqual(got, []string{open}) {
			t.Errorf("queue holds %v of [open hidden answered] = %v, want only the open one", got, []string{open, hidden, answered})
		}
		for _, e := range q {
			if e["state"] != "open" {
				t.Errorf("queue entry not open: %s", hevJSON(e))
			}
		}
	})

	// queue entries: {id, text, votes, author, name, state}; name is the
	// asker's display name.
	t.Run("queue fields", func(t *testing.T) {
		g := r.trio()
		id := ask(t, g.a, "Which fields?")
		r.obj(t, g.b, "upvote", map[string]any{"id": id})
		e := entry(queue(t, g.c), id)
		if e == nil {
			t.Fatalf("question %s not in the queue", id)
		}
		hevField(t, "queue entry", e, "id", id)
		hevField(t, "queue entry", e, "text", "Which fields?")
		hevField(t, "queue entry", e, "votes", 1)
		hevField(t, "queue entry", e, "author", g.a.id)
		hevField(t, "queue entry", e, "name", g.a.label)
		hevField(t, "queue entry", e, "state", "open")
	})
}
