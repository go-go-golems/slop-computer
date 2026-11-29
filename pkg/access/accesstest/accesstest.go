// Package accesstest gives tests what only the host has in a running
// server: permits for a store they open themselves. Only _test.go files
// may import it (internal/archtest checks).
package accesstest

import (
	"context"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/rt"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// dir is a directory of one store, granting who level (owner: the
// store's owner), and of one person.
type dir struct {
	store, who string
	level      rt.Level
	person     sysdb.Person
}

func (d dir) StoreByID(_ context.Context, id string) (sysdb.StoreRow, error) {
	if id != d.store {
		return sysdb.StoreRow{}, sysdb.ErrNotFound
	}
	row := sysdb.StoreRow{ID: id}
	if d.level == rt.LevelOwner {
		row.Owner = d.who
	}
	return row, nil
}

func (d dir) Grants(context.Context, string) ([]sysdb.Grant, error) {
	if d.level == rt.LevelOwner || d.who == "system" {
		return nil, nil
	}
	return []sysdb.Grant{{Store: d.store, Subject: d.who, Level: d.level.String(), Via: "test"}}, nil
}

func (d dir) Person(_ context.Context, id string) (sysdb.Person, error) {
	if id == d.person.ID {
		return d.person, nil
	}
	return sysdb.Person{}, sysdb.ErrNotFound
}

func (dir) NowMs() int64 { return 0 }

// Permit is a write permit for store, decided for who at level: "system"
// is the kernel (owner, with the code right); anyone else is a person,
// an admin when code is true (so with the code right, and at least admin
// on the store) and a member otherwise. Its log via is "test".
func Permit(store, who string, level rt.Level, code bool) access.Permit {
	d := dir{store: store, who: who, level: level}
	var p access.Principal
	if who == "system" {
		p = access.Principal{Subject: access.SystemSubject, Cred: access.Cred{Kind: access.CredSystem}}
	} else {
		d.person = sysdb.Person{ID: who, Kind: "user", Name: who, Role: sysdb.RoleMember}
		if code {
			d.person.Role = sysdb.RoleAdmin
		}
		p = access.PersonPrincipal(d.person, "test")
	}
	dec, err := (&access.Checker{Dir: d}).Decide(context.Background(), p, access.Op{Store: store, Effect: access.EffectWrite})
	if err != nil || !dec.OK {
		panic("accesstest: no permit for " + who + " on " + store)
	}
	return dec.Permit.Labelled("test", "")
}

// Kernel is the kernel's permit for store.
func Kernel(store string) access.Permit { return Permit(store, "system", rt.LevelOwner, true) }
