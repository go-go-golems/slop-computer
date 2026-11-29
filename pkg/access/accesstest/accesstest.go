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

// Minters is a fresh set of minters, as the host makes one per server:
// for tests that build identity, the actor runtime or the kernel
// themselves, and for principals a test needs (Person, Anonymous).
func Minters() (credentials, apps, kernel access.Minter) { return access.NewMinters() }

var cred, apps, kern = access.NewMinters()

// Person is person acting as themselves through door, as a session does
// (no session row: it resumes nothing).
func Person(person sysdb.Person, door string) access.Principal {
	p, err := cred.Root(access.PersonSubject(person), access.Cred{Kind: access.CredSession}, nil, "")
	if err != nil {
		panic(err)
	}
	return p.Via(door)
}

// Anonymous is a visitor who presented no credential.
func Anonymous() access.Principal {
	p, err := cred.Root(access.Subject{}, access.Cred{}, nil, "")
	if err != nil {
		panic(err)
	}
	return p
}

// Store is store id acting as itself.
func Store(id string) access.Principal {
	p, err := apps.Root(access.StoreSubject(id), access.Cred{Kind: access.CredStore}, nil, "")
	if err != nil {
		panic(err)
	}
	return p
}

// System is the kernel.
func System() access.Principal {
	p, err := kern.Root(access.SystemSubject, access.Cred{Kind: access.CredSystem}, nil, "")
	if err != nil {
		panic(err)
	}
	return p
}

// Delegate is a stored delegate (as identity loads one).
func Delegate(r access.DelegateRecord) access.Delegate {
	d, err := cred.Delegate(r)
	if err != nil {
		panic(err)
	}
	return d
}

// Permit is a write permit for store, decided for who at level: "system"
// is the kernel (owner, with the code right); anyone else is a person,
// an admin when code is true (so with the code right, and at least admin
// on the store) and a member otherwise. Its log via is "test".
func Permit(store, who string, level rt.Level, code bool) access.Permit {
	d := dir{store: store, who: who, level: level}
	p := System()
	if who != "system" {
		d.person = sysdb.Person{ID: who, Kind: "user", Name: who, Role: sysdb.RoleMember}
		if code {
			d.person.Role = sysdb.RoleAdmin
		}
		p = Person(d.person, "test")
	}
	dec, err := (&access.Checker{Dir: d}).Decide(context.Background(), p, access.Op{Store: store, Effect: access.EffectWrite})
	if err != nil || !dec.OK {
		panic("accesstest: no permit for " + who + " on " + store)
	}
	return dec.Permit.Labelled("test", "")
}

// Kernel is the kernel's permit for store.
func Kernel(store string) access.Permit { return Permit(store, "system", rt.LevelOwner, true) }
