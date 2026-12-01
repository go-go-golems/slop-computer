package host

// Hidden acceptance suite (SLOP3-032): apps/board, from 08-briefs/board.md
// and common-interface.md alone. One subtest per rule; each makes its own
// cards. Needs eval_common_test.go.

import (
	"strings"
	"testing"
)

func TestEvalBoard(t *testing.T) {
	r := hevSetup(t, "board", []string{"Ann", "Ben", "Cat", "Dee", "Eve"}, map[string]bool{"Ann": true, "Ben": true, "Cat": true})

	add := func(t *testing.T, w *hevWho, text, column string) string {
		t.Helper()
		return hevID(t, "add", r.obj(t, w, "add", map[string]any{"text": text, "column": column}), "id")
	}
	// "Cards are documents at cards/<id> with at least the fields text,
	// column and author (the visitor id), and suggestion: {text, by} once
	// one has been made."
	card := func(t *testing.T, id string) map[string]any {
		t.Helper()
		d := r.doc(t, "cards/"+id)
		if d == nil {
			t.Fatalf("no document cards/%s", id)
		}
		return d
	}
	unchanged := func(t *testing.T, id string, before map[string]any) {
		t.Helper()
		if after := r.doc(t, "cards/"+id); !hevSame(before, after) {
			t.Errorf("cards/%s changed by a refused call: %s -> %s", id, hevJSON(before), hevJSON(after))
		}
	}

	hevCommonRules(t, r, "cards", func(t *testing.T) string { return add(t, r.trio().a, "Direct writes?", "todo") })

	// add {text, column} → {id}; the card's author is the caller.
	t.Run("add", func(t *testing.T) {
		g := r.trio()
		id := add(t, g.a, "Write the brief", "todo")
		c := card(t, id)
		hevField(t, "card", c, "text", "Write the brief")
		hevField(t, "card", c, "column", "todo")
		hevField(t, "card", c, "author", g.a.id)
	})

	// "column is todo, doing or done"
	t.Run("add columns", func(t *testing.T) {
		g := r.trio()
		for _, col := range []string{"todo", "doing", "done"} {
			hevField(t, "card in "+col, card(t, add(t, g.b, "In "+col, col)), "column", col)
		}
		r.fails(t, g.b, "add", map[string]any{"text": "Nowhere", "column": "backlog"}, "invalid_argument")
	})

	// "text 1–500 characters"
	t.Run("add text length", func(t *testing.T) {
		g := r.trio()
		r.fails(t, g.a, "add", map[string]any{"text": "", "column": "todo"}, "invalid_argument")
		r.fails(t, g.a, "add", map[string]any{"text": strings.Repeat("t", 501), "column": "todo"}, "invalid_argument")
		r.fails(t, g.a, "add", map[string]any{"column": "todo"}, "invalid_argument")
		hevField(t, "card of 1", card(t, add(t, g.a, "t", "todo")), "text", "t")
		hevField(t, "card of 500", card(t, add(t, g.a, strings.Repeat("t", 500), "todo")), "text", strings.Repeat("t", 500))
	})

	// move {id, column} → {column}: "anyone in the room"
	t.Run("move by anyone", func(t *testing.T) {
		g := r.trio()
		id := add(t, g.a, "Moving card", "todo")
		hevField(t, "move by another guest", r.obj(t, g.b, "move", map[string]any{"id": id, "column": "doing"}), "column", "doing")
		hevField(t, "card", card(t, id), "column", "doing")
		hevField(t, "move by a third guest", r.obj(t, g.c, "move", map[string]any{"id": id, "column": "done"}), "column", "done")
		hevField(t, "card", card(t, id), "column", "done")
		hevField(t, "move by the author", r.obj(t, g.a, "move", map[string]any{"id": id, "column": "todo"}), "column", "todo")
		c := card(t, id)
		hevField(t, "card", c, "column", "todo")
		hevField(t, "card after moves", c, "author", g.a.id)
	})

	t.Run("move to an unknown column", func(t *testing.T) {
		g := r.trio()
		id := add(t, g.a, "Stays put", "doing")
		before := card(t, id)
		r.fails(t, g.b, "move", map[string]any{"id": id, "column": "backlog"}, "invalid_argument")
		unchanged(t, id, before)
	})

	// edit {id, text} → {text}: "only the card's author or a store admin"
	t.Run("edit by author", func(t *testing.T) {
		g := r.trio()
		id := add(t, g.a, "Old text", "todo")
		hevField(t, "edit", r.obj(t, g.a, "edit", map[string]any{"id": id, "text": "New text"}), "text", "New text")
		c := card(t, id)
		hevField(t, "card", c, "text", "New text")
		hevField(t, "card", c, "author", g.a.id)
	})

	t.Run("edit by another guest refused", func(t *testing.T) {
		g := r.trio()
		id := add(t, g.a, "The author's words", "todo")
		before := card(t, id)
		r.fails(t, g.b, "edit", map[string]any{"id": id, "text": "Someone else's words"}, "permission_denied")
		unchanged(t, id, before)
	})

	editBy := func(t *testing.T, w *hevWho) {
		g := r.trio()
		id := add(t, g.a, "Needs moderation", "todo")
		hevField(t, "edit", r.obj(t, w, "edit", map[string]any{"id": id, "text": "Moderated"}), "text", "Moderated")
		c := card(t, id)
		hevField(t, "card", c, "text", "Moderated")
		hevField(t, "card edited by the "+w.label, c, "author", g.a.id)
	}
	t.Run("edit by store owner", func(t *testing.T) { editBy(t, r.admin) })
	t.Run("edit by store admin", func(t *testing.T) { editBy(t, r.mod) })

	// remove {id} → {removed}: "only the card's author or a store admin;
	// removed is the id"
	t.Run("remove by author", func(t *testing.T) {
		g := r.trio()
		id := add(t, g.a, "Short-lived", "done")
		hevField(t, "remove", r.obj(t, g.a, "remove", map[string]any{"id": id}), "removed", id)
	})

	t.Run("remove by another guest refused", func(t *testing.T) {
		g := r.trio()
		id := add(t, g.a, "Keep me", "todo")
		before := card(t, id)
		r.fails(t, g.b, "remove", map[string]any{"id": id}, "permission_denied")
		unchanged(t, id, before)
	})

	removeBy := func(t *testing.T, w *hevWho) {
		g := r.trio()
		id := add(t, g.a, "Spam", "todo")
		hevField(t, "remove", r.obj(t, w, "remove", map[string]any{"id": id}), "removed", id)
	}
	t.Run("remove by store owner", func(t *testing.T) { removeBy(t, r.admin) })
	t.Run("remove by store admin", func(t *testing.T) { removeBy(t, r.mod) })

	// suggest {id, text} → {by}: "stores the model's suggested text for the
	// card ... only the card's author"; the card then has suggestion {text,
	// by}. A suggestion is not the card's text until the author accepts it.
	t.Run("suggest by author", func(t *testing.T) {
		g := r.trio()
		id := add(t, g.a, "fix login bug", "todo")
		text := "Fix the login bug on the sign-in page"
		hevField(t, "suggest", r.obj(t, g.a, "suggest", map[string]any{"id": id, "text": text}), "by", g.a.id)
		c := card(t, id)
		hevHas(t, "card", c, "suggestion", map[string]any{"text": text, "by": g.a.id})
		hevField(t, "card after a suggestion", c, "text", "fix login bug")
	})

	t.Run("suggest by another guest refused", func(t *testing.T) {
		g := r.trio()
		id := add(t, g.a, "the author's card", "todo")
		before := card(t, id)
		r.fails(t, g.b, "suggest", map[string]any{"id": id, "text": "Someone else's idea"}, "permission_denied")
		unchanged(t, id, before)
	})

	t.Run("suggest by store owner refused", func(t *testing.T) {
		g := r.trio()
		id := add(t, g.a, "the author's other card", "todo")
		before := card(t, id)
		r.fails(t, r.admin, "suggest", map[string]any{"id": id, "text": "The owner's idea"}, "permission_denied")
		unchanged(t, id, before)
	})
}
