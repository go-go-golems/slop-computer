package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/access"
)

// ErrNoPermit refuses a turn without a permit for this store: the zero
// permit, or one decided for another store.
var ErrNoPermit = errors.New("no permit for this store")

// ErrReadOnly refuses a turn that changed something under a permit that
// does not write (its effect was read, or the credential's limits are).
var ErrReadOnly = errors.New("this turn may only read: its permit does not write")

// Change is one changed thing in a commit.
type Change struct {
	Kind    string `json:"kind"` // doc file table ref snapshot schema meta claim
	Key     string `json:"key"`
	Op      string `json:"op"`
	Version int64  `json:"version,omitempty"`

	// For doc changes, in memory only (never stored): the body written
	// (nil when deleted) and the one it replaced, so live views can be
	// sent a patch without reading the store again.
	Body []byte `json:"-"`
	Prev []byte `json:"-"`
}

// Commit is what one turn wrote.
type Commit struct {
	Store     string   `json:"store"`
	Epoch     int64    `json:"epoch"`
	Rev       int64    `json:"rev"`
	At        int64    `json:"at"`
	Principal string   `json:"principal"`
	Cause     string   `json:"cause,omitempty"` // who made the store act as itself, when it did
	Via       string   `json:"via"`
	App       string   `json:"app,omitempty"`
	Summary   string   `json:"summary,omitempty"`
	Changes   []Change `json:"changes"`
}

// Turn is one transaction on the store's writer.
type Turn struct {
	s       *Store
	ctx     context.Context
	permit  access.Permit
	Now     int64
	Rev     int64 // the rev this turn's commit gets, if it changes anything
	Summary string
	caller  string
	changes []Change
	tables  map[string]bool
	schema  bool
	live    int // live documents, counted on first need (-1: not yet)
}

// Do runs fn as one turn, with a permit for this store (access.Checker
// Decide makes them; nothing else can): the log's principal, cause, via
// and app, the level slop_level() sees and the right to change app code
// all come from it. On success it commits; a turn that changed anything
// gets the next rev and a log entry, and OnCommit is called with the
// commit afterwards. On error everything rolls back; a permit that does
// not write rolls back a turn that changed anything (ErrReadOnly).
func (s *Store) Do(ctx context.Context, pm access.Permit, fn func(t *Turn) error) (*Commit, error) {
	if !pm.For(s.ID) {
		return nil, fmt.Errorf("store %s: %w", s.ID, ErrNoPermit)
	}
	s.mu.Lock()
	c, err := s.doLocked(ctx, pm, fn)
	s.mu.Unlock()
	if err == nil && c != nil && s.OnCommit != nil {
		s.OnCommit(c)
	}
	return c, err
}

//nolint:nonamedreturns // the deferred recover turns a panic in fn into err
func (s *Store) doLocked(ctx context.Context, pm access.Permit, fn func(t *Turn) error) (c *Commit, err error) {
	if _, err := s.w.ExecContext(ctx, `BEGIN IMMEDIATE`); err != nil {
		return nil, err
	}
	t := &Turn{s: s, ctx: ctx, permit: pm, Now: time.Now().UnixMilli(), caller: CallerKernel, tables: map[string]bool{}, live: -1}
	if err := s.w.QueryRowContext(ctx, `SELECT coalesce(max(rev), 0) + 1 FROM _log`).Scan(&t.Rev); err != nil {
		_, _ = s.w.ExecContext(context.Background(), `ROLLBACK`)
		return nil, err
	}
	s.cur = t
	defer func() {
		s.cur = nil
		if r := recover(); r != nil {
			_, _ = s.w.ExecContext(context.Background(), `ROLLBACK`)
			err = fmt.Errorf("turn panicked: %v", r)
		}
	}()
	if err := fn(t); err != nil {
		_, _ = s.w.ExecContext(context.Background(), `ROLLBACK`)
		return nil, err
	}
	t.caller = CallerKernel
	if t.schema {
		if err := t.checkAppForeignKeys(); err != nil {
			_, _ = s.w.ExecContext(context.Background(), `ROLLBACK`)
			return nil, err
		}
	}
	changes := t.allChanges()
	if len(changes) > 0 && !pm.Writes() {
		_, _ = s.w.ExecContext(context.Background(), `ROLLBACK`)
		return nil, ErrReadOnly
	}
	if len(changes) > 0 {
		if err := t.writeLog(changes); err != nil {
			_, _ = s.w.ExecContext(context.Background(), `ROLLBACK`)
			return nil, err
		}
	}
	if _, err := s.w.ExecContext(ctx, `COMMIT`); err != nil {
		_, _ = s.w.ExecContext(context.Background(), `ROLLBACK`)
		return nil, err
	}
	if len(changes) == 0 {
		return nil, nil
	}
	return &Commit{Store: s.ID, Epoch: s.Epoch(), Rev: t.Rev, At: t.Now, Principal: pm.ID(), Cause: pm.Cause(), Via: pm.ViaLabel(), App: pm.App(),
		Summary: t.Summary, Changes: changes}, nil
}

func (t *Turn) allChanges() []Change {
	out := append([]Change{}, t.changes...)
	names := make([]string, 0, len(t.tables))
	for n := range t.tables {
		names = append(names, n)
	}
	sort.Strings(names)
	for _, n := range names {
		out = append(out, Change{Kind: "table", Key: n, Op: "write"})
	}
	if t.schema {
		out = append(out, Change{Kind: "schema", Key: "", Op: "migrate"})
	}
	return out
}

func (t *Turn) writeLog(changes []Change) error {
	summary := t.Summary
	if summary == "" {
		summary = summarize(changes)
	}
	if _, err := t.s.w.ExecContext(t.ctx, `INSERT INTO _log (rev, at, principal, cause, via, app, summary) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		t.Rev, t.Now, t.permit.ID(), nullStr(t.permit.Cause()), t.permit.ViaLabel(), nullStr(t.permit.App()), summary); err != nil {
		return err
	}
	for i, c := range changes {
		var v any
		if c.Version != 0 {
			v = c.Version
		}
		if _, err := t.s.w.ExecContext(t.ctx, `INSERT INTO _changes (rev, seq, kind, key, op, version) VALUES (?, ?, ?, ?, ?, ?)`,
			t.Rev, i, c.Kind, c.Key, c.Op, v); err != nil {
			return err
		}
	}
	t.Summary = summary
	return nil
}

func summarize(cs []Change) string {
	if len(cs) == 1 {
		return cs[0].Op + " " + cs[0].Kind + " " + cs[0].Key
	}
	kinds := map[string]int{}
	for _, c := range cs {
		kinds[c.Kind]++
	}
	parts := []string{}
	for _, k := range []string{"doc", "file", "table", "snapshot", "ref", "schema", "meta"} {
		if n := kinds[k]; n > 0 {
			parts = append(parts, fmt.Sprintf("%d %s", n, k))
		}
	}
	return strings.Join(parts, ", ")
}

// record adds a change to the turn.
func (t *Turn) record(c Change) { t.changes = append(t.changes, c) }

// RecordClaim records that a guest's claim reached this store (SLOP3-039):
// a change of kind claim keyed by the guest's id, in the commit of the
// person who kept what the guest did. The app's claim reactor receives it
// and moves what the app keeps under the guest's id. Only the kernel calls
// it; pages and actors write documents, files and tables.
func (t *Turn) RecordClaim(guest string) { t.record(Change{Kind: "claim", Key: guest, Op: "claim"}) }

// By is who acts in the turn (its permit's principal): usr_…, vis_…,
// store:<id>, system.
func (t *Turn) By() string { return t.permit.ID() }

// Context is the turn's context.
func (t *Turn) Context() context.Context { return t.ctx }

// WithCaller runs fn with statements authorized as caller.
func (t *Turn) WithCaller(caller string, fn func() error) error {
	prev := t.caller
	t.caller = caller
	defer func() { t.caller = prev }()
	return fn()
}

// Exec runs app SQL as the given caller (actor, migration, admin-write).
func (t *Turn) Exec(caller, q string, args ...any) (sql.Result, error) {
	var res sql.Result
	err := t.WithCaller(caller, func() error {
		var err error
		res, err = t.s.w.ExecContext(t.ctx, q, args...)
		return err
	})
	return res, err
}

// Query runs app SQL as caller and returns rows as maps.
func (t *Turn) Query(caller, q string, args ...any) ([]map[string]any, error) {
	var out []map[string]any
	err := t.WithCaller(caller, func() error {
		rows, err := t.s.w.QueryContext(t.ctx, q, args...)
		if err != nil {
			return err
		}
		out, err = scanMaps(rows, 10000)
		return err
	})
	return out, err
}

// QueryTable runs app SQL as caller and returns its column names, its rows
// in column order (BLOBs as strings, as Query returns them) and how many
// rows it wrote (SQLite's total_changes() before and after).
func (t *Turn) QueryTable(caller, q string, args ...any) ([]string, [][]any, int64, error) {
	var cols []string
	var out [][]any
	var written int64
	err := t.WithCaller(caller, func() error {
		var before int64
		if err := t.s.w.QueryRowContext(t.ctx, `SELECT total_changes()`).Scan(&before); err != nil {
			return err
		}
		rows, err := t.s.w.QueryContext(t.ctx, q, args...)
		if err != nil {
			return err
		}
		defer func() { _ = rows.Close() }()
		if cols, err = rows.Columns(); err != nil {
			return err
		}
		for rows.Next() {
			if len(out) >= 10000 {
				return fmt.Errorf("more than %d rows", 10000)
			}
			r := make([]any, len(cols))
			ptrs := make([]any, len(cols))
			for i := range r {
				ptrs[i] = &r[i]
			}
			if err := rows.Scan(ptrs...); err != nil {
				return err
			}
			for i, v := range r {
				if b, ok := v.([]byte); ok {
					r[i] = string(b)
				}
			}
			out = append(out, r)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		if err := rows.Close(); err != nil { // before total_changes() on the same connection
			return err
		}
		var after int64
		if err := t.s.w.QueryRowContext(t.ctx, `SELECT total_changes()`).Scan(&after); err != nil {
			return err
		}
		written = after - before
		return nil
	})
	return cols, out, written, err
}

// SetMeta writes a _meta value as part of the turn.
func (t *Turn) SetMeta(key, value string) error {
	if _, err := t.s.w.ExecContext(t.ctx, `INSERT INTO _meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, key, value); err != nil {
		return err
	}
	t.record(Change{Kind: "meta", Key: key, Op: "set"})
	return nil
}

// Meta reads a _meta value inside the turn.
func (t *Turn) Meta(key string) string {
	var v string
	_ = t.s.w.QueryRowContext(t.ctx, `SELECT value FROM _meta WHERE key = ?`, key).Scan(&v)
	return v
}

// scanMaps reads rows into maps, converting []byte (a BLOB) to string.
func scanMaps(rows *sql.Rows, limit int) ([]map[string]any, error) {
	return scanRows(rows, limit, func(b []byte) any { return string(b) })
}

// scanRows reads rows into maps; blob converts BLOB values.
func scanRows(rows *sql.Rows, limit int, blob func([]byte) any) ([]map[string]any, error) {
	defer func() { _ = rows.Close() }()
	cols, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	out := []map[string]any{}
	for rows.Next() {
		if len(out) >= limit {
			return nil, fmt.Errorf("more than %d rows", limit)
		}
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		m := make(map[string]any, len(cols))
		for i, c := range cols {
			if b, ok := vals[i].([]byte); ok {
				m[c] = blob(b)
			} else {
				m[c] = vals[i]
			}
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// ReadQuery runs a read-only statement on a reader connection (no slop_*
// functions there). Used by verbs that list kernel tables.
func (s *Store) ReadQuery(ctx context.Context, q string, args ...any) ([]map[string]any, error) {
	rows, err := s.ro.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	return scanMaps(rows, 10000)
}

func nullStr(s string) any {
	if s == "" {
		return nil
	}
	return s
}
