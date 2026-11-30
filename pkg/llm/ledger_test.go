package llm

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

func usage(t *testing.T, d *Ledger, account string) (int64, int64) { // used, reserved
	t.Helper()
	p := Period(d.Now())
	return d.LLMUsed(context.Background(), account, p), d.LLMReserved(context.Background(), account, p)
}

// Ledger writes are not authority: they must not move the epoch (which
// would make every open view decide again on every model round).
func TestReservationsDoNotMoveEpoch(t *testing.T) {
	d := openTestDB(t)
	ctx := context.Background()
	before := d.Epoch()
	h, err := d.Reserve(ctx, Charge{Account: "usr_a"}, nil, 10, 20, "c1/0")
	if err != nil {
		t.Fatal(err)
	}
	if err := d.Settle(ctx, h.ID, 25); err != nil {
		t.Fatal(err)
	}
	if d.Epoch() != before {
		t.Fatalf("epoch moved %d -> %d", before, d.Epoch())
	}
	if used, reserved := usage(t, d, "usr_a"); used != 25 || reserved != 0 {
		t.Fatalf("used %d reserved %d", used, reserved)
	}
}

// A hold whose outcome never arrives is charged in full once it expires.
func TestHoldExpiresAtFullAmount(t *testing.T) {
	d := openTestDB(t)
	ctx := context.Background()
	limit := int64(100)
	h, err := d.Reserve(ctx, Charge{Account: "usr_a"}, &limit, 10, 30, "c1/0")
	if err != nil || h.Amount != 40 || h.Output != 30 {
		t.Fatalf("hold %+v, %v", h, err)
	}
	if n, _ := d.ExpireHolds(ctx); n != 0 {
		t.Fatalf("expired %d before its time", n)
	}
	later := time.Now().Add(HoldTTL + time.Minute)
	d.Now = func() time.Time { return later }
	if n, err := d.ExpireHolds(ctx); n != 1 || err != nil {
		t.Fatalf("expired %d, %v", n, err)
	}
	if used, reserved := usage(t, d, "usr_a"); used != 40 || reserved != 0 {
		t.Fatalf("used %d reserved %d", used, reserved)
	}
	// Settling it late changes nothing: it is closed.
	if err := d.Settle(ctx, h.ID, 1); err != nil {
		t.Fatal(err)
	}
	if used, _ := usage(t, d, "usr_a"); used != 40 {
		t.Fatalf("a closed hold settled again: used %d", used)
	}
}

// A retried reservation (same key) returns the hold it made, reserving
// nothing more.
func TestRetryReusesHold(t *testing.T) {
	d := openTestDB(t)
	ctx := context.Background()
	limit := int64(100)
	a, err := d.Reserve(ctx, Charge{Account: "usr_a"}, &limit, 10, 30, "c1/0")
	if err != nil {
		t.Fatal(err)
	}
	b, err := d.Reserve(ctx, Charge{Account: "usr_a"}, &limit, 10, 30, "c1/0")
	if err != nil || b != a {
		t.Fatalf("retry: %+v vs %+v, %v", b, a, err)
	}
	if _, reserved := usage(t, d, "usr_a"); reserved != 40 {
		t.Fatalf("reserved %d after a retry", reserved)
	}
}

// Parallel reservations never set aside more than the limit, and the
// output cap shrinks to what is left: spent + reserved ≤ limit always.
func TestConcurrentReservationsStayWithinLimit(t *testing.T) {
	d := openTestDB(t)
	ctx := context.Background()
	limit := int64(500)
	var wg sync.WaitGroup
	var mu sync.Mutex
	var holds []Hold
	refused := 0
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			h, err := d.Reserve(ctx, Charge{Account: "usr_a"}, &limit, 20, 80, fmt.Sprintf("c%d/0", i))
			mu.Lock()
			defer mu.Unlock()
			switch {
			case errors.Is(err, ErrQuota):
				refused++
			case err != nil:
				t.Error(err)
			default:
				holds = append(holds, h)
			}
		}(i)
	}
	wg.Wait()
	var sum int64
	for _, h := range holds {
		sum += h.Amount
		if h.Output <= 0 || h.Output > 80 {
			t.Fatalf("output cap %d", h.Output)
		}
	}
	if _, reserved := usage(t, d, "usr_a"); reserved != sum || sum > limit {
		t.Fatalf("reserved %d, holds %d, limit %d", reserved, sum, limit)
	}
	if len(holds) == 0 || refused == 0 {
		t.Fatalf("%d holds, %d refused: the limit must bind", len(holds), refused)
	}
	// Each settles at its full output: still within the limit.
	for _, h := range holds {
		if err := d.Settle(ctx, h.ID, h.Amount); err != nil {
			t.Fatal(err)
		}
	}
	if used, reserved := usage(t, d, "usr_a"); used > limit || reserved != 0 {
		t.Fatalf("used %d reserved %d", used, reserved)
	}
}

func openTestDB(t *testing.T) *Ledger {
	t.Helper()
	d, err := sysdb.Open(context.Background(), filepath.Join(t.TempDir(), "system.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = d.Close() })
	return NewLedger(d)
}

// A person's own row wins, even when off; otherwise the most generous row
// that is on among their groups: no budget beats any budget, a bigger
// budget beats a smaller one, a row that is off adds nothing.
func TestLLMRowThroughGroups(t *testing.T) {
	d := openTestDB(t)
	ctx := context.Background()
	n := func(v int64) *int64 { return &v }
	set := func(subject string, on bool, budget *int64) {
		t.Helper()
		if err := d.SetLLM(ctx, "admin", "test", subject, on, budget); err != nil {
			t.Fatal(err)
		}
	}
	set("@member", true, n(500))
	set("@subscriber", true, n(5000))
	if got := d.LLMFor(ctx, "usr_sam", "subscriber"); !got.Allowed || *got.Budget != 5000 || got.Source != "@subscriber" {
		t.Fatalf("subscriber: %+v", got)
	}
	if got := d.LLMFor(ctx, "usr_mia", "member"); !got.Allowed || *got.Budget != 500 {
		t.Fatalf("member: %+v", got)
	}
	set("@subscriber", false, nil)
	if got := d.LLMFor(ctx, "usr_sam", "subscriber"); !got.Allowed || *got.Budget != 500 || got.Source != "@member" {
		t.Fatalf("an @subscriber row that is off adds nothing: %+v", got)
	}
	set("@admin", true, nil)
	if got := d.LLMFor(ctx, "usr_ana", "admin"); !got.Allowed || got.Budget != nil {
		t.Fatalf("no budget beats any budget: %+v", got)
	}
	set("usr_ana", false, nil)
	if got := d.LLMFor(ctx, "usr_ana", "admin"); got.Allowed {
		t.Fatalf("a person's own row wins, even off: %+v", got)
	}
	if got := d.LLMFor(ctx, "usr_g", "guest"); got.Allowed {
		t.Fatalf("no row for guests: %+v", got)
	}
}

// A delegate's budget (SLOP3-028 phase 6): a hold reserves on every
// budgeted link of the chain as on the account, settling charges each
// link's spent, a round's output is capped by the least a link has left,
// and once a link is spent the next round is refused, naming it.
func TestDelegateBudgetsChargeEveryLink(t *testing.T) {
	d := openTestDB(t)
	ctx := context.Background()
	for _, r := range []struct {
		id     string
		budget int64
	}{{"dlg_root", 1000}, {"dlg_mid", -1}, {"dlg_cell", 100}} {
		if _, err := d.ExecContext(ctx, `INSERT INTO delegates (id, subject, issued_by, holder_kind, name, budget, created_at)
			VALUES (?, 'usr_a', 'usr_a', 'bearer', ?, ?, 1)`, r.id, r.id+" name", r.budget); err != nil {
			t.Fatal(err)
		}
	}
	link := func(id string) (spent, reserved int64) {
		t.Helper()
		if err := d.QueryRowContext(ctx, `SELECT spent, reserved FROM delegates WHERE id = ?`, id).Scan(&spent, &reserved); err != nil {
			t.Fatal(err)
		}
		return
	}
	c := Charge{Account: "usr_a", Links: []string{"dlg_root", "dlg_cell"}}
	h, err := d.Reserve(ctx, c, nil, 10, 500, "c1/0")
	if err != nil || h.Output != 90 || h.Amount != 100 {
		t.Fatalf("hold %+v, %v: the cell's 100 caps the round", h, err)
	}
	if s, r := link("dlg_root"); s != 0 || r != 100 {
		t.Fatalf("root while held: spent %d reserved %d", s, r)
	}
	if err := d.Settle(ctx, h.ID, 60); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string]int64{"dlg_root": 60, "dlg_cell": 60, "dlg_mid": 0} {
		if s, r := link(id); s != want || r != 0 {
			t.Errorf("%s after settling: spent %d reserved %d, want spent %d", id, s, r, want)
		}
	}
	if used, _ := usage(t, d, "usr_a"); used != 60 {
		t.Errorf("the account's usage: %d", used)
	}
	// 40 left on the cell: an input of 40 leaves nothing for output.
	_, err = d.Reserve(ctx, c, nil, 40, 10, "c2/0")
	var be *BudgetError
	if !errors.As(err, &be) || be.Link != "dlg_cell" || be.Budget != 100 || be.Spent != 60 {
		t.Fatalf("over the cell's budget: %v", err)
	}
	if err := d.CheckLinks(ctx, c.Links); err != nil {
		t.Fatalf("40 left is not spent: %v", err)
	}
	h, err = d.Reserve(ctx, c, nil, 10, 0, "c3/0")
	if err != nil || h.Output != 30 {
		t.Fatalf("the rest: %+v, %v", h, err)
	}
	_ = d.Settle(ctx, h.ID, -1)
	if err := d.CheckLinks(ctx, c.Links); !errors.As(err, &be) || be.Link != "dlg_cell" {
		t.Fatalf("a spent cell: %v", err)
	}
	// The root still has 900: a chain without the cell is fine.
	if _, err := d.Reserve(ctx, Charge{Account: "usr_a", Links: []string{"dlg_root"}}, nil, 10, 10, "c4/0"); err != nil {
		t.Fatalf("the root alone: %v", err)
	}
}
