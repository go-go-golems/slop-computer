package kernel_test

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/go-go-golems/slop-computer/pkg/access/accesstest"
	"github.com/go-go-golems/slop-computer/pkg/config"
	"github.com/go-go-golems/slop-computer/pkg/kernel"
	"github.com/go-go-golems/slop-computer/pkg/store"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// A store deleted while a request activates it: that activation fails on the
// closed connection. The failure belongs to the deleted store, so a store
// made again under the same id, with the same snapshot, starts clean. No
// actor manager runs here, so the only activation is the test's own.
func TestStoreDeletedDuringActivation(t *testing.T) {
	for name, againFirst := range map[string]bool{"made again after the failure": false, "made again before the failure": true} {
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()
			cfg := &config.Config{Local: true, Data: t.TempDir()}
			cfg.Defaults()
			sys, err := sysdb.Open(ctx, filepath.Join(cfg.Data, "system.db"))
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = sys.Close() })
			credentials, _, kern := accesstest.Minters()
			k, err := kernel.New(cfg, sys, credentials, kern)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(k.Close)
			system := accesstest.System()
			create := func(id, app string) *store.Store {
				t.Helper()
				_, s, err := k.CreateStore(ctx, system, kernel.NewStore{ID: id, App: app, Owner: "usr_1"})
				if err != nil {
					t.Fatal(err)
				}
				return s
			}
			if _, err := create("app", "").Do(ctx, accesstest.Kernel("app"), func(turn *store.Turn) error {
				if _, err := turn.PutFile("tree", "index.html", []byte("<p>hi"), ""); err != nil {
					return err
				}
				_, err := turn.Snapshot("one", "main")
				return err
			}); err != nil {
				t.Fatal(err)
			}
			create("inst", "app")

			activating, deleted := make(chan struct{}), make(chan struct{})
			k.Activate = func(context.Context, *store.Turn, kernel.Running) error {
				close(activating)
				<-deleted
				return nil // recording the version fails: the connection is closed
			}
			late := make(chan error, 1)
			go func() { _, err := k.Running(ctx, "inst"); late <- err }()
			<-activating
			k.Activate = nil
			if err := k.DeleteStore(ctx, system, "inst"); err != nil {
				t.Fatal(err)
			}
			if againFirst {
				create("inst", "app")
			}
			close(deleted)
			if err := <-late; !errors.Is(err, kernel.ErrNoStore) {
				t.Errorf("the activation of the deleted store: %v", err)
			}
			if !againFirst {
				create("inst", "app")
			}
			if r, err := k.Running(ctx, "inst"); err != nil || r.Broken() != "" || !r.Usable() {
				t.Fatalf("the store made again: %+v, broken %q, %v", r, r.Broken(), err)
			}
		})
	}
}
