package pages

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/httpx"
	"github.com/go-go-golems/slop-computer/pkg/identity"
	"github.com/go-go-golems/slop-computer/pkg/registry"
	"github.com/go-go-golems/slop-computer/pkg/store"
)

// claimDocsAtMost bounds the private documents one claim copies.
const claimDocsAtMost = 2000

// siteInvites answers POST /_site/invites {path, level, hours}: an owner
// makes an invitation to the store at path (a share link). The secret is
// in the URL, shown once.
func (s *Door) siteInvites(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Path  string `json:"path"`
		Level string `json:"level"`
		Hours int    `json:"hours"`
	}
	if err := httpx.Read(r, &in, 4<<10); err != nil {
		httpx.Fail(w, 400, "invalid_argument", "send {path, level, hours}")
		return
	}
	id, p, ok := s.managed(w, r, in.Path)
	if !ok {
		return
	}
	var until int64
	if in.Hours > 0 {
		until = time.Now().Add(time.Duration(in.Hours) * time.Hour).UnixMilli()
	}
	inv, secret, err := s.Registry.CreateInvite(r.Context(), p.ID(), "site", registry.InviteSpec{Store: id, Level: in.Level, ExpiresAt: until})
	if err != nil {
		httpx.Fail(w, 400, "invalid_argument", err.Error())
		return
	}
	httpx.JSON(w, 201, map[string]any{"invite": inv, "url": s.Cfg.Origin(r.Host) + siteReturn(in.Path) + "?k=" + url.QueryEscape(secret)})
}

// siteRevokeInvite answers POST /_site/invites/<id>/revoke {path}.
func (s *Door) siteRevokeInvite(w http.ResponseWriter, r *http.Request, inviteID string) {
	var in struct {
		Path string `json:"path"`
	}
	_ = httpx.Read(r, &in, 4<<10)
	id, p, ok := s.managed(w, r, in.Path)
	if !ok {
		return
	}
	inv, err := s.Registry.InviteByID(r.Context(), inviteID)
	if err != nil || inv.Store != id {
		httpx.Fail(w, 404, "not_found", "no such invitation here")
		return
	}
	if _, err := s.Registry.RevokeInvite(r.Context(), p.ID(), "site", inviteID); err != nil {
		failView(w, err)
		return
	}
	s.reviewViews(r.Context(), id)
	httpx.JSON(w, 200, map[string]any{"ok": true})
}

// redeemInvite gives p the level of an invitation on a store. An invite
// never lowers a level; a revoked, expired or used up one is
// invite_invalid.
func (s *Door) redeemInvite(ctx context.Context, storeID, secret string, p access.Principal) error {
	row, err := s.Registry.StoreByID(ctx, storeID)
	if err != nil {
		return err
	}
	have := s.K.Access.Level(ctx, p, row).LevelName()
	_, _, err = s.Registry.RedeemInvite(ctx, storeID, secret, p.ID(), have)
	return err
}

// claimable is what the guest a person signed in over left behind: private
// documents, grants, and data in apps that move it on a claim (review on
// PR #65: a guest in a room open to @guest may have only that). With
// nothing left, the offer is settled at once.
func (s *Door) claimable(r *http.Request, p access.Principal, sess *identity.Session) map[string]int {
	if !p.Subject().IsUser() || sess == nil || sess.FromGuest == "" {
		return nil
	}
	ctx := r.Context()
	docs := s.K.PrivateDocs(ctx, sess.FromGuest)
	grants, err := s.People.SubjectGrants(ctx, sess.FromGuest)
	if err != nil {
		return nil
	}
	apps := s.K.ClaimPlaces(ctx, sess.FromGuest)
	if len(docs) == 0 && len(grants) == 0 && len(apps) == 0 {
		if c, err := r.Cookie(s.siteCookie()); err == nil {
			_ = s.People.SettleClaim(ctx, c.Value)
		}
		return nil
	}
	places := map[string]bool{}
	for _, d := range docs {
		places[d.Store] = true
	}
	for _, g := range grants {
		places[g.Store] = true
	}
	for _, id := range apps {
		places[id] = true
	}
	return map[string]int{"docs": len(docs), "grants": len(grants), "apps": len(apps), "places": len(places)}
}

// siteClaim answers POST /_site/claim {keep}: the person keeps what the
// guest they signed in over did (its private documents, copied where they
// have none, and its grants), or leaves it to expire. Either way the offer
// is settled. Keeping also tells each of the guest's places whose app has a
// claim reactor and where the guest did something (ClaimPlaces): a claim
// change keyed by the guest's id, once per store and guest, so the app
// moves what it keeps under that id (SLOP3-039).
func (s *Door) siteClaim(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Keep bool `json:"keep"`
	}
	if err := httpx.Read(r, &in, 1024); err != nil {
		httpx.Fail(w, 400, "invalid_argument", "send {keep}")
		return
	}
	ctx := r.Context()
	p, sess := s.sitePrincipal(r)
	if !p.Subject().IsUser() || sess == nil || sess.FromGuest == "" {
		httpx.Fail(w, 404, "not_found", "there is nothing to keep")
		return
	}
	guest, user := sess.FromGuest, p.ID()
	kept, moved, told := 0, 0, 0
	if in.Keep {
		docs := s.K.PrivateDocs(ctx, guest)
		if len(docs) > claimDocsAtMost {
			docs = docs[:claimDocsAtMost]
		}
		byStore := map[string][]store.Doc{}
		var places []string
		for _, d := range docs {
			if byStore[d.Store] == nil {
				places = append(places, d.Store)
			}
			byStore[d.Store] = append(byStore[d.Store], d.Doc)
		}
		follow := map[string]bool{}
		for _, id := range s.K.ClaimPlaces(ctx, guest) {
			if byStore[id] == nil {
				places = append(places, id)
			}
			follow[id] = true
		}
		for _, id := range places {
			ds, follows := byStore[id], follow[id]
			st, err := s.K.Store(ctx, id)
			if err != nil {
				continue
			}
			pm, perr := s.K.Permit(ctx, p.Through("claim"), id) // the user, keeping what was theirs as a guest
			if perr != nil {
				failView(w, perr)
				return
			}
			_, err = st.Do(ctx, pm, func(t *store.Turn) error {
				for _, d := range ds {
					path := "data/users/" + user + "/" + strings.TrimPrefix(d.Path, "data/users/"+guest+"/")
					if _, err := t.GetDoc(path); err == nil {
						continue // theirs already: keep it
					}
					if _, err := t.SetDoc(path, d.Body, 0); err != nil {
						return err
					}
					kept++
				}
				// Read in the transaction: a retried claim (one that failed
				// after some stores) tells each store once.
				if follows && t.Meta("claim:"+guest) == "" {
					t.RecordClaim(guest)
					if err := t.SetMeta("claim:"+guest, user); err != nil {
						return err
					}
					told++
				}
				return nil
			})
			if err != nil && !errors.Is(err, store.ErrNotFound) {
				failView(w, err)
				return
			}
		}
		stores, err := s.People.MoveGrants(ctx, guest, user)
		if err != nil {
			failView(w, err)
			return
		}
		moved = len(stores)
		for _, id := range stores {
			s.reviewViews(ctx, id)
		}
	}
	if c, err := r.Cookie(s.siteCookie()); err == nil {
		_ = s.People.SettleClaim(ctx, c.Value)
	}
	httpx.JSON(w, 200, map[string]any{"kept": in.Keep, "docs": kept, "grants": moved, "apps": told})
}
