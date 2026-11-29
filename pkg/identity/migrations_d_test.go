package identity_test

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"sort"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// schemaBefore is a system.db with every migration before the one named
// (a prefix such as "015") applied, and rows put in by seed; then the rest
// run as sysdb.Open runs them.
func schemaBefore(t *testing.T, before string, seed ...string) *sysdb.DB {
	t.Helper()
	path := filepath.Join(t.TempDir(), "system.db")
	raw, err := sql.Open("sqlite3", "file:"+path+"?_foreign_keys=on")
	if err != nil {
		t.Fatal(err)
	}
	names, _ := filepath.Glob("../sysdb/migrations/*.sql")
	sort.Strings(names)
	if _, err := raw.Exec(`CREATE TABLE _schema (name TEXT PRIMARY KEY, at INTEGER NOT NULL)`); err != nil {
		t.Fatal(err)
	}
	for _, n := range names {
		if filepath.Base(n) >= before {
			break
		}
		body, err := os.ReadFile(n)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := raw.Exec(string(body)); err != nil {
			t.Fatalf("%s: %v", n, err)
		}
		if _, err := raw.Exec(`INSERT INTO _schema (name, at) VALUES (?, 0)`, "migrations/"+filepath.Base(n)); err != nil {
			t.Fatal(err)
		}
	}
	for _, q := range seed {
		if _, err := raw.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	_ = raw.Close()
	db, err := sysdb.Open(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

// The grant issuer migration (015): a link grant's issuer is the link's
// creator, any other grant's its created_by, and the kernel's the system.
// A direct grant made by its own subject (a claimed guest grant, whose
// created_by MoveGrants used to overwrite) is the system's.
func TestGrantsMigrateWithIssuers(t *testing.T) {
	db := schemaBefore(t, "015",
		`INSERT INTO people (id, kind, email, role, created_at, last_seen_at) VALUES ('usr_olga', 'user', 'o@x', 'member', 1, 1), ('usr_ana', 'user', 'a@x', 'member', 1, 1), ('usr_cleo', 'user', 'c@x', 'member', 1, 1), ('vis_1', 'guest', NULL, 'guest', 1, 1)`,
		`INSERT INTO stores (id, owner, created_at) VALUES ('notes', 'usr_olga', 1)`,
		`INSERT INTO links (id, store, level, token_hash, created_by, created_at) VALUES ('lnk_1', 'notes', 'view', 'h', 'usr_ana', 1)`,
		`INSERT INTO grants (store, subject, level, via, created_by, created_at) VALUES
			('notes', 'usr_ana', 'admin', 'direct', 'usr_olga', 1),
			('notes', 'vis_1', 'view', 'lnk_1', 'vis_1', 1),
			('notes', '@member', 'view', 'direct', NULL, 1),
			('notes', 'usr_olga', 'view', 'direct', '', 1),
			('notes', 'usr_cleo', 'interact', 'direct', 'usr_cleo', 1)`)
	got := map[string]string{}
	rows, err := db.Query(`SELECT subject, issuer FROM grants`)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var s, i string
		if err := rows.Scan(&s, &i); err != nil {
			t.Fatal(err)
		}
		got[s] = i
	}
	want := map[string]string{"usr_ana": "usr_olga", "vis_1": "usr_ana", "@member": "system", "usr_olga": "system", "usr_cleo": "system"}
	for s, i := range want {
		if got[s] != i {
			t.Fatalf("issuers: %v, want %v", got, want)
		}
	}
}

// The invites migration (016): every share link becomes an invite with its
// id, secret hash, level, lifetime and creator (now its issuer); used
// counts the grants it gave; links is gone. Its grants keep pointing at it.
func TestLinksMigrateToInvites(t *testing.T) {
	db := schemaBefore(t, "016",
		`INSERT INTO people (id, kind, email, role, created_at, last_seen_at) VALUES ('usr_olga', 'user', 'o@x', 'member', 1, 1), ('vis_1', 'guest', NULL, 'guest', 1, 1)`,
		`INSERT INTO stores (id, owner, created_at) VALUES ('notes', 'usr_olga', 1)`,
		`INSERT INTO links (id, store, level, token_hash, created_by, created_at, expires_at, revoked_at) VALUES
			('lnk_a', 'notes', 'interact', 'ha', 'usr_olga', 5, 99, NULL), ('lnk_b', 'notes', 'view', 'hb', 'usr_olga', 6, NULL, 7)`,
		`INSERT INTO grants (store, subject, level, via, issuer, created_by, created_at) VALUES ('notes', 'vis_1', 'interact', 'lnk_a', 'usr_olga', 'vis_1', 1)`)
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE name = 'links'`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("links still there: %d %v", n, err)
	}
	type row struct {
		level, issuer, hash   string
		used                  int
		created               int64
		expires, revoked, max sql.NullInt64
	}
	got := map[string]row{}
	rows, err := db.Query(`SELECT id, level, issuer, secret_hash, used, created_at, expires_at, revoked_at, max_uses FROM invites`)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var id string
		var r row
		if err := rows.Scan(&id, &r.level, &r.issuer, &r.hash, &r.used, &r.created, &r.expires, &r.revoked, &r.max); err != nil {
			t.Fatal(err)
		}
		got[id] = r
	}
	a, b := got["lnk_a"], got["lnk_b"]
	if len(got) != 2 || a.level != "interact" || a.issuer != "usr_olga" || a.hash != "ha" || a.used != 1 || a.created != 5 ||
		a.expires.Int64 != 99 || a.revoked.Valid || a.max.Valid ||
		b.level != "view" || b.hash != "hb" || b.used != 0 || b.expires.Valid || b.revoked.Int64 != 7 {
		t.Fatalf("invites: %+v", got)
	}
}
