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
func TestGrantsMigrateWithIssuers(t *testing.T) {
	db := schemaBefore(t, "015",
		`INSERT INTO people (id, kind, email, role, created_at, last_seen_at) VALUES ('usr_olga', 'user', 'o@x', 'member', 1, 1), ('usr_ana', 'user', 'a@x', 'member', 1, 1), ('vis_1', 'guest', NULL, 'guest', 1, 1)`,
		`INSERT INTO stores (id, owner, created_at) VALUES ('notes', 'usr_olga', 1)`,
		`INSERT INTO links (id, store, level, token_hash, created_by, created_at) VALUES ('lnk_1', 'notes', 'view', 'h', 'usr_ana', 1)`,
		`INSERT INTO grants (store, subject, level, via, created_by, created_at) VALUES
			('notes', 'usr_ana', 'admin', 'direct', 'usr_olga', 1),
			('notes', 'vis_1', 'view', 'lnk_1', 'vis_1', 1),
			('notes', '@member', 'view', 'direct', NULL, 1),
			('notes', 'usr_olga', 'view', 'direct', '', 1)`)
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
	want := map[string]string{"usr_ana": "usr_olga", "vis_1": "usr_ana", "@member": "system", "usr_olga": "system"}
	for s, i := range want {
		if got[s] != i {
			t.Fatalf("issuers: %v, want %v", got, want)
		}
	}
}
