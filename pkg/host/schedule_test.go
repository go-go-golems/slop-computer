package host

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/kernel"
)

// A deleted store's schedule goes with it, and the scheduler drops a
// schedule whose store is gone (rows left behind by older servers) instead
// of firing it every second.
func TestScheduleOfDeletedStore(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	ctx := context.Background()
	past := time.Now().Add(-time.Minute).UnixMilli()
	due := func() []string {
		ids, err := h.k.Registry.DueSchedules(ctx, time.Now().UnixMilli())
		if err != nil {
			t.Fatal(err)
		}
		return ids
	}

	h.call(admin, "store.new", map[string]any{"id": "doomed"})
	if err := h.k.Registry.SetSchedule(ctx, "doomed", past); err != nil {
		t.Fatal(err)
	}
	h.call(admin, "store.rm", map[string]any{"id": "doomed"})
	if ids := due(); slices.Contains(ids, "doomed") {
		t.Fatalf("store.rm left its schedule: due = %v", ids)
	}

	if err := h.k.Registry.SetSchedule(ctx, "ghost", past); err != nil {
		t.Fatal(err)
	}
	if err := h.a.Fire(ctx, "ghost", ""); !errors.Is(err, kernel.ErrNoStore) {
		t.Fatalf("Fire(ghost) = %v, want ErrNoStore", err)
	}
	if ids := due(); slices.Contains(ids, "ghost") {
		t.Fatalf("Fire left the orphan schedule: due = %v", ids)
	}
}
