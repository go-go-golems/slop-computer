package store

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/access/accesstest"
	"github.com/go-go-golems/slop-computer/pkg/blobs"
	"github.com/go-go-golems/slop-computer/pkg/rt"
)

func openTest(t *testing.T) *Store {
	t.Helper()
	dir := t.TempDir()
	b, err := blobs.Open(filepath.Join(dir, "blobs"))
	if err != nil {
		t.Fatal(err)
	}
	s, err := Open(context.Background(), "st_test", filepath.Join(dir, "st_test.db"), b)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(s.Close)
	return s
}

var me = accesstest.Permit("st_test", "usr_me", rt.LevelOwner, true)

func TestDocsAndLog(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	var commits []*Commit
	s.OnCommit = func(c *Commit) { commits = append(commits, c) }

	c, err := s.Do(ctx, me, func(t *Turn) error {
		if _, err := t.SetDoc("notes/a", map[string]any{"title": "a", "n": 1}, 0); err != nil {
			return err
		}
		_, err := t.SetDoc("notes/b", map[string]any{"title": "b", "n": 2}, 0)
		return err
	})
	if err != nil || c == nil || c.Rev != 1 || len(c.Changes) != 2 {
		t.Fatalf("commit = %+v, %v", c, err)
	}
	if len(commits) != 1 || commits[0].Rev != 1 {
		t.Fatalf("OnCommit saw %+v", commits)
	}

	// A turn that changes nothing gets no rev.
	c, err = s.Do(ctx, me, func(t *Turn) error { _, err := t.GetDoc("notes/a"); return err })
	if err != nil || c != nil {
		t.Fatalf("read-only turn = %+v, %v", c, err)
	}

	// Conditional writes, merge, delete.
	_, err = s.Do(ctx, me, func(t *Turn) error { _, err := t.SetDoc("notes/a", map[string]any{"x": 1}, 7); return err })
	var de *DocError
	if !errors.As(err, &de) || !strings.Contains(de.Msg, "conflict") {
		t.Fatalf("conditional write err = %v", err)
	}
	c, err = s.Do(ctx, me, func(t *Turn) error {
		if _, err := t.UpdateDoc("notes/a", map[string]any{"tag": "x"}); err != nil {
			return err
		}
		_, err := t.DeleteDoc("notes/b")
		return err
	})
	if err != nil || c.Rev != 2 {
		t.Fatalf("rev 2 = %+v, %v", c, err)
	}
	d, err := s.GetDoc(ctx, "notes/a", Everything)
	if err != nil || d.Body["tag"] != "x" || d.Version != 2 {
		t.Fatalf("merged doc = %+v, %v", d, err)
	}
	if _, err := s.GetDoc(ctx, "notes/b", Everything); !errors.Is(err, ErrNotFound) {
		t.Fatalf("deleted doc err = %v", err)
	}
	docs, err := s.Query(ctx, rt.Query{Coll: "notes"}, Everything)
	if err != nil || len(docs) != 1 {
		t.Fatalf("query = %+v, %v", docs, err)
	}
	since, _ := s.DocsSince(ctx, 1, "notes/")
	if len(since) != 2 || since[1].Body != nil {
		t.Fatalf("since = %+v", since)
	}

	// A failing turn rolls back.
	_, err = s.Do(ctx, me, func(t *Turn) error {
		_, _ = t.SetDoc("notes/c", map[string]any{}, 0)
		return errors.New("boom")
	})
	if err == nil {
		t.Fatal("expected error")
	}
	if _, err := s.GetDoc(ctx, "notes/c", Everything); !errors.Is(err, ErrNotFound) {
		t.Fatalf("rolled-back doc err = %v", err)
	}
	log, err := s.Log(ctx, 0, 10)
	if err != nil || len(log) != 2 || log[0].Principal != "usr_me" || len(log[1].Changes) != 2 {
		t.Fatalf("log = %+v, %v", log, err)
	}
	if s.Head() != 2 {
		t.Fatalf("head = %d", s.Head())
	}
}

func TestAppSQLAuthorizer(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)

	// Migrations may create app tables, not kernel ones.
	c, err := s.Do(ctx, me, func(t *Turn) error {
		_, err := t.Exec(CallerMigration, `CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, by TEXT DEFAULT (slop_principal()))`)
		return err
	})
	if err != nil || c == nil || c.Changes[0].Kind != "schema" {
		t.Fatalf("migration = %+v, %v", c, err)
	}
	for _, q := range []string{
		`CREATE TABLE _evil (x)`,
		`CREATE TEMP TABLE t (x)`,
		`ATTACH DATABASE ':memory:' AS other`,
		// An app-named trigger or index on a kernel table: a trigger there
		// would run its body inside the kernel's own (unchecked) writes.
		`CREATE TRIGGER inject AFTER INSERT ON _docs BEGIN INSERT INTO _meta (key, value) VALUES ('x', 'y'); END`,
		`CREATE INDEX docs_by ON _docs (path)`,
	} {
		_, err := s.Do(ctx, me, func(t *Turn) error { _, err := t.Exec(CallerMigration, q); return err })
		if err == nil {
			t.Errorf("%s: expected denial", q)
		}
	}

	// Actors write app tables; slop_principal() sees the turn's principal.
	c, err = s.Do(ctx, me, func(t *Turn) error {
		_, err := t.Exec(CallerActor, `INSERT INTO items (name) VALUES (?)`, "one")
		return err
	})
	if err != nil || len(c.Changes) != 1 || c.Changes[0].Key != "items" {
		t.Fatalf("actor insert = %+v, %v", c, err)
	}
	rows, err := s.ReadQuery(ctx, `SELECT name, by FROM items`)
	if err != nil || len(rows) != 1 || rows[0]["by"] != "usr_me" {
		t.Fatalf("rows = %+v, %v", rows, err)
	}
	for _, q := range []string{
		`DELETE FROM _docs`,
		`UPDATE _meta SET value = 'x'`,
		`CREATE TABLE more (x)`,
		`DROP TABLE items`,
		`PRAGMA writable_schema = 1`,
		`COMMIT`,
	} {
		_, err := s.Do(ctx, me, func(t *Turn) error { _, err := t.Exec(CallerActor, q); return err })
		if err == nil {
			t.Errorf("actor %s: expected denial", q)
		}
	}
	// Reads of kernel tables and recursive CTEs are fine.
	_, err = s.Do(ctx, me, func(t *Turn) error {
		if _, err := t.Query(CallerActor, `SELECT count(*) FROM _docs`); err != nil {
			return err
		}
		_, err := t.Query(CallerActor, `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 5) SELECT i FROM n`)
		return err
	})
	if err != nil {
		t.Fatalf("actor reads: %v", err)
	}
	// Admin reads cannot write.
	_, err = s.Do(ctx, me, func(t *Turn) error { _, err := t.Exec(CallerAdminRead, `DELETE FROM items`); return err })
	if err == nil {
		t.Fatal("admin-read delete: expected denial")
	}

	// A read-only actor (database with readOnly, SLOP3-012) reads and takes
	// savepoints; it writes nothing, not even through Query.
	_, err = s.Do(ctx, me, func(t *Turn) error {
		if _, err := t.Query(CallerActorRead, `SELECT name FROM items`); err != nil {
			return err
		}
		if _, err := t.Query(CallerActorRead, `PRAGMA data_version`); err != nil {
			return err
		}
		for _, q := range []string{`SAVEPOINT r1`, `ROLLBACK TO r1`, `RELEASE r1`} {
			if _, err := t.Exec(CallerActorRead, q); err != nil {
				return fmt.Errorf("%s: %w", q, err)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("actor-read reads: %v", err)
	}
	for _, q := range []string{
		`INSERT INTO items (name) VALUES ('x')`,
		`UPDATE items SET name = 'y'`,
		`DELETE FROM items`,
		`INSERT INTO items (name) VALUES ('z') RETURNING id`,
		`CREATE TABLE more (x)`,
		`ATTACH DATABASE ':memory:' AS other`,
	} {
		_, err := s.Do(ctx, me, func(t *Turn) error { _, err := t.Query(CallerActorRead, q); return err })
		if err == nil {
			t.Errorf("actor-read %s: expected denial", q)
		}
	}
}

func TestFilesAndSnapshots(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	_, err := s.Do(ctx, me, func(t *Turn) error {
		if _, err := t.PutFile("tree", "app.json", []byte(`{"name":"x"}`), ""); err != nil {
			return err
		}
		if _, err := t.PutFile("tree", "index.html", []byte(`<h1>hi</h1>`), ""); err != nil {
			return err
		}
		n, err := t.Snapshot("first", "")
		if n != 1 {
			t.Summary = "unexpected"
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Do(ctx, me, func(t *Turn) error {
		if _, err := t.PutFile("tree", "index.html", []byte(`<h1>bye</h1>`), ""); err != nil {
			return err
		}
		if _, err := t.PutFile("tree", "../x", nil, ""); err == nil {
			t.Summary = "bad path accepted"
		}
		_, err := t.Snapshot("second", "")
		return err
	}); err != nil {
		t.Fatal(err)
	}
	refs, _ := s.Refs(ctx)
	if refs["main"] != 2 {
		t.Fatalf("refs = %v", refs)
	}
	snaps, _ := s.Snapshots(ctx)
	if len(snaps) != 2 || snaps[0].Tree == snaps[1].Tree {
		t.Fatalf("snapshots = %+v", snaps)
	}
	f, err := s.SnapshotFile(ctx, 1, "index.html")
	if err != nil {
		t.Fatal(err)
	}
	b, _ := s.ReadFile(f)
	if string(b) != "<h1>hi</h1>" || !strings.HasPrefix(f.Type, "text/html") {
		t.Fatalf("snapshot 1 index = %q %s", b, f.Type)
	}
	// Rolling back moves the ref.
	if _, err := s.Do(ctx, me, func(t *Turn) error { return t.MoveRef("main", 1) }); err != nil {
		t.Fatal(err)
	}
	n, _ := s.Ref(ctx, "main")
	if n != 1 {
		t.Fatalf("main = %d", n)
	}
	if !ValidFilePath("a/b.txt") || ValidFilePath("/a") || ValidFilePath("a/../b") || ValidFilePath("") {
		t.Fatal("ValidFilePath")
	}
}

// SLOP3-023: inside a turn, SnapshotFiles reads through the turn (it sees
// a snapshot the turn made), ResetTree makes the tree equal to a snapshot
// writing only what differs, RemoveRef drops a ref and keeps its
// snapshots, and refs have checked names.
func TestTurnSnapshotsAndRefs(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	treeOf := func(t *Turn) string {
		fs, err := t.TreeFiles()
		if err != nil {
			panic(err)
		}
		var b strings.Builder
		for _, f := range fs {
			fmt.Fprintf(&b, "%s=%s ", f.Path, f.SHA256[:6])
		}
		return b.String()
	}
	put := func(t *Turn, p, text string) {
		if _, err := t.PutFile("tree", p, []byte(text), ""); err != nil {
			panic(err)
		}
	}
	var n1, n2 int64
	var tree1 string
	if _, err := s.Do(ctx, me, func(t *Turn) error {
		put(t, "a.txt", "a")
		put(t, "b.txt", "b")
		var err error
		if n1, err = t.Snapshot("one", "draft"); err != nil {
			return err
		}
		tree1 = treeOf(t)
		// read through the turn: the snapshot made above is visible
		fs, err := t.SnapshotFiles(n1)
		if err != nil || len(fs) != 2 || fs[0].Path != "a.txt" {
			return fmt.Errorf("SnapshotFiles(%d) in the turn = %v, %v", n1, fs, err)
		}
		if fs, _ := t.SnapshotFiles(0); len(fs) != 0 {
			return fmt.Errorf("SnapshotFiles(0) = %v", fs)
		}
		if ok, _ := t.HasSnapshot(n1); !ok {
			return errors.New("HasSnapshot(n1) = false")
		}
		if ok, _ := t.HasSnapshot(n1 + 1); ok {
			return errors.New("HasSnapshot(n1+1) = true")
		}
		put(t, "a.txt", "a2")
		if _, err := t.RemoveFile("tree", "b.txt"); err != nil {
			return err
		}
		put(t, "c.txt", "c")
		n2, err = t.Snapshot("two", "draft")
		return err
	}); err != nil {
		t.Fatal(err)
	}

	// ResetTree(n1): a.txt back, b.txt back, c.txt gone; ResetTree(n1)
	// again writes nothing; ResetTree(0) empties the tree.
	c, err := s.Do(ctx, me, func(t *Turn) error {
		if err := t.ResetTree(n1); err != nil {
			return err
		}
		if got := treeOf(t); got != tree1 {
			return fmt.Errorf("tree after ResetTree(%d) = %q, want %q", n1, got, tree1)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Changes) != 3 { // put a.txt, put b.txt, remove c.txt
		t.Fatalf("ResetTree changes = %+v", c.Changes)
	}
	if c, err := s.Do(ctx, me, func(t *Turn) error { return t.ResetTree(n1) }); err != nil || c != nil {
		t.Fatalf("a tree already at n1: commit %+v, %v", c, err)
	}
	if _, err := s.Do(ctx, me, func(t *Turn) error {
		if err := t.ResetTree(0); err != nil {
			return err
		}
		if got := treeOf(t); got != "" {
			return fmt.Errorf("tree after ResetTree(0) = %q", got)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	// Ref names.
	for _, ok := range []string{"main", "draft", "proposal/p8k2x1", "a.b-c_d", "x/1/2/3"} {
		if !ValidRefName(ok) {
			t.Errorf("ValidRefName(%q) = false", ok)
		}
	}
	for _, bad := range []string{"", "1", "42", "Main", "-x", ".x", "x/", "/x", "x//y", "x/.y", "x y", "a/b/c/d/e", strings.Repeat("x", 64)} {
		if ValidRefName(bad) {
			t.Errorf("ValidRefName(%q) = true", bad)
		}
	}
	if _, err := s.Do(ctx, me, func(t *Turn) error { return t.MoveRef("Draft", n1) }); err == nil || !strings.Contains(err.Error(), "ref name") {
		t.Fatalf("MoveRef to a bad name: %v", err)
	}

	// RemoveRef: the ref goes, its snapshots stay; a second remove is false.
	c, err = s.Do(ctx, me, func(t *Turn) error {
		if ok, err := t.RemoveRef("draft"); err != nil || !ok {
			return fmt.Errorf("RemoveRef = %v, %v", ok, err)
		}
		if ok, err := t.RemoveRef("draft"); err != nil || ok {
			return fmt.Errorf("RemoveRef again = %v, %v", ok, err)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Changes) != 1 || c.Changes[0].Kind != "ref" || c.Changes[0].Op != "remove" {
		t.Fatalf("RemoveRef changes = %+v", c.Changes)
	}
	if refs, _ := s.Refs(ctx); len(refs) != 0 {
		t.Fatalf("refs = %v", refs)
	}
	if fs, _ := s.SnapshotFiles(ctx, n2); len(fs) != 2 {
		t.Fatalf("snapshot %d after RemoveRef = %v", n2, fs)
	}
}

// An export round trip keeps BLOB cells as BLOBs, byte for byte (through
// JSON, as import.folder receives a bundle).
func TestExportKeepsBlobs(t *testing.T) {
	ctx := context.Background()
	src, dst := openTest(t), openTest(t)
	raw := []byte{0x00, 0xff, 0xfe, 'h', 'i', 0x80}
	if _, err := src.Do(ctx, me, func(t *Turn) error {
		if _, err := t.Exec(CallerMigration, `CREATE TABLE bins (id INTEGER PRIMARY KEY, data BLOB, note TEXT) STRICT`); err != nil {
			return err
		}
		_, err := t.Exec(CallerActor, `INSERT INTO bins (data, note) VALUES (?, 'x')`, raw)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	b, err := src.Export(ctx)
	if err != nil {
		t.Fatal(err)
	}
	j, _ := json.Marshal(b)
	var back Bundle
	dec := json.NewDecoder(bytes.NewReader(j))
	dec.UseNumber()
	if err := dec.Decode(&back); err != nil {
		t.Fatal(err)
	}
	if _, err := dst.Do(ctx, me, func(t *Turn) error { return t.Restore(&back) }); err != nil {
		t.Fatalf("restore: %v", err)
	}
	rows, err := dst.ReadQuery(ctx, `SELECT typeof(data) AS kind, hex(data) AS hex, note FROM bins`)
	if err != nil || len(rows) != 1 {
		t.Fatalf("rows = %v, %v", rows, err)
	}
	if rows[0]["kind"] != "blob" || rows[0]["hex"] != "00FFFE686980" || rows[0]["note"] != "x" {
		t.Fatalf("after the round trip: %v", rows[0])
	}
}

// No app-authored SQL runs as the kernel. A trigger or a foreign key
// cascade runs inside the statement that set it off, with its authority;
// so the kernel never writes app tables, and app tables may not reference
// kernel tables (a document delete would cascade into them).
func TestNoAppSQLRunsAsTheKernel(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	migrate := func(q string) error {
		_, err := s.Do(ctx, me, func(t *Turn) error { _, err := t.Exec(CallerMigration, q); return err })
		return err
	}
	if err := migrate(`CREATE TABLE notes (path TEXT REFERENCES _docs(path) ON DELETE CASCADE)`); err == nil {
		t.Fatal("an app table referencing _docs: expected denial")
	}
	// References between app tables are fine, and kernel work goes on.
	if err := migrate(`CREATE TABLE parent (id TEXT PRIMARY KEY)`); err != nil {
		t.Fatal(err)
	}
	if err := migrate(`CREATE TABLE kid (p TEXT REFERENCES parent(id) ON DELETE CASCADE)`); err != nil {
		t.Fatal(err)
	}
	if err := migrate(`CREATE TRIGGER kid_gone AFTER DELETE ON kid BEGIN INSERT INTO parent (id) VALUES ('again'); END`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Do(ctx, me, func(t *Turn) error { _, err := t.SetDoc("notes/a", map[string]any{"x": 1}, 0); return err }); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Do(ctx, me, func(t *Turn) error { _, err := t.DeleteDoc("notes/a"); return err }); err != nil {
		t.Fatal(err)
	}
	// The kernel itself may not write an app table (its triggers would run
	// as the kernel).
	if _, err := s.Do(ctx, me, func(t *Turn) error { _, err := t.Exec(CallerKernel, `DELETE FROM parent`); return err }); err == nil {
		t.Fatal("a kernel write to an app table: expected denial")
	}
}

// D9 lives in the store: without the code right, a turn cannot change the
// tree or refs of a store that holds app.json, nor write app.json anywhere.
func TestStoreGuardsAppCode(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	member := accesstest.Permit("st_test", "usr_m", rt.LevelAdmin, false) // no code right
	do := func(who access.Permit, fn func(t *Turn) error) error { _, err := s.Do(ctx, who, fn); return err }
	put := func(p string) func(t *Turn) error {
		return func(t *Turn) error { _, err := t.PutFile("tree", p, []byte("x"), ""); return err }
	}
	snap := func(t *Turn) error { _, err := t.Snapshot("s", ""); return err }

	// A store without app code: trees, snapshots and assets are anyone's.
	if err := do(member, put("index.html")); err != nil {
		t.Fatal(err)
	}
	if err := do(member, snap); err != nil {
		t.Fatal(err)
	}
	if err := do(member, put("app.json")); !errors.Is(err, ErrAppCode) {
		t.Fatalf("writing app.json without the right: %v", err)
	}
	// Once the tree holds app.json, every tree and ref change needs it.
	if err := do(me, put("app.json")); err != nil {
		t.Fatal(err)
	}
	for name, fn := range map[string]func(t *Turn) error{
		"put":      put("index.html"),
		"remove":   func(t *Turn) error { _, err := t.RemoveFile("tree", "app.json"); return err },
		"snapshot": snap,
		"move ref": func(t *Turn) error { return t.MoveRef("draft", 1) },
	} {
		if err := do(member, fn); !errors.Is(err, ErrAppCode) {
			t.Errorf("%s in an app store without the right: %v", name, err)
		}
	}
	if err := do(member, func(t *Turn) error { _, err := t.PutFile("assets", "a.txt", []byte("x"), ""); return err }); err != nil {
		t.Fatalf("assets are not app code: %v", err)
	}
	if err := do(me, snap); err != nil {
		t.Fatal(err)
	}
}

// A turn needs a permit for this store: the zero permit and a permit for
// another store write nothing; a permit that does not write may read but
// rolls back any change (SLOP3-028 §10.3).
func TestDoNeedsAPermitForItself(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	set := func(t *Turn) error { _, err := t.SetDoc("notes/p", map[string]any{"n": 1}, 0); return err }
	if _, err := s.Do(ctx, access.Permit{}, set); !errors.Is(err, ErrNoPermit) {
		t.Fatalf("the zero permit: %v", err)
	}
	if _, err := s.Do(ctx, accesstest.Permit("other", "usr_me", rt.LevelOwner, true), set); !errors.Is(err, ErrNoPermit) {
		t.Fatalf("a permit for another store: %v", err)
	}
	ro := accesstest.Permit("st_test", "usr_me", rt.LevelOwner, true).ReadOnly()
	if _, err := s.Do(ctx, ro, set); !errors.Is(err, ErrReadOnly) {
		t.Fatalf("a read permit's write: %v", err)
	}
	if _, err := s.Do(ctx, ro, func(t *Turn) error { _, err := t.GetDoc("notes/p"); return err }); !errors.Is(err, ErrNotFound) {
		t.Fatalf("a read permit's read: %v (the write above must have rolled back)", err)
	}
	c, err := s.Do(ctx, me, set)
	if err != nil || c.Principal != "usr_me" || c.Via != "test" {
		t.Fatalf("a permit for this store: %+v %v", c, err)
	}
}
