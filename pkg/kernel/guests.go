package kernel

import (
	"context"

	"github.com/go-go-golems/slop-computer/pkg/store"
)

// GuestPlaces are the stores where a guest may have left something: those
// granted to it, and those granted to every guest.
func (k *Kernel) GuestPlaces(ctx context.Context, guest string) []string {
	seen := map[string]bool{}
	var out []string
	add := func(id string) {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	if gs, err := k.People.SubjectGrants(ctx, guest); err == nil {
		for _, g := range gs {
			add(g.Store)
		}
	}
	if rows, err := k.Registry.StoresGranted(ctx, []string{"@guest"}); err == nil {
		for _, r := range rows {
			add(r.ID)
		}
	}
	return out
}

// ClaimPlaces are the stores a guest's claim is for (SLOP3-039): of its
// places, those whose app has a claim reactor (the metadata claims, set at
// activation), where the guest did something (a commit of its own), and
// that were not told of this guest yet. A store open to @guest that the
// guest never used, or only looked at, is not one.
func (k *Kernel) ClaimPlaces(ctx context.Context, guest string) []string {
	var out []string
	for _, id := range k.GuestPlaces(ctx, guest) {
		st, err := k.Store(ctx, id)
		if err != nil || st.Meta("claims") != "1" || st.Meta("claim:"+guest) != "" {
			continue
		}
		if did, err := st.CommittedBy(ctx, guest); err == nil && did {
			out = append(out, id)
		}
	}
	return out
}

// PrivateDoc is a document under data/users/<person>/ in one store.
type PrivateDoc struct {
	Store string
	Doc   store.Doc
}

// PrivateDocs are a guest's live documents under data/users/<guest>/.
func (k *Kernel) PrivateDocs(ctx context.Context, guest string) []PrivateDoc {
	var out []PrivateDoc
	for _, id := range k.GuestPlaces(ctx, guest) {
		st, err := k.Store(ctx, id)
		if err != nil {
			continue
		}
		docs, err := st.DocsSince(ctx, 0, "data/users/"+guest+"/")
		if err != nil {
			continue
		}
		for _, d := range docs {
			if d.Body != nil {
				out = append(out, PrivateDoc{id, d})
			}
		}
	}
	return out
}

// SweepGuests deletes the guests unseen since cutoff (ms), with their
// private documents and grants. It returns how many it deleted.
func (k *Kernel) SweepGuests(ctx context.Context, cutoff int64) (int, error) {
	ids, err := k.People.StaleGuests(ctx, cutoff)
	if err != nil {
		return 0, err
	}
	for _, g := range ids {
		byStore := map[string][]string{}
		for _, d := range k.PrivateDocs(ctx, g) {
			byStore[d.Store] = append(byStore[d.Store], d.Doc.Path)
		}
		for id, paths := range byStore {
			st, err := k.Store(ctx, id)
			if err != nil {
				continue
			}
			pm, err := k.systemPermit(ctx, id, "sweep", "")
			if err != nil {
				return 0, err
			}
			if _, err := st.Do(ctx, pm, func(t *store.Turn) error {
				for _, p := range paths {
					if _, err := t.DeleteDoc(p); err != nil {
						return err
					}
				}
				return nil
			}); err != nil {
				return 0, err
			}
		}
		if err := k.People.DeleteGuest(ctx, g); err != nil {
			return 0, err
		}
	}
	return len(ids), nil
}
