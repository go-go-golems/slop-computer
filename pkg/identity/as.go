package identity

import (
	"context"
	"errors"
	"strings"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// ErrNotAdmin refuses As to anyone but a platform admin acting with admin
// power.
var ErrNotAdmin = errors.New("only platform admins act as someone else")

// As is admin acting as person (SLOP3-028 D8, root switch #5 of §10.5),
// for actor.call --as: person is "anonymous" (a visitor without a
// credential), a person's usr_… id or an email. It is the one place where
// one person's request acts with another's authority, so:
//
//   - only a platform admin by audience may: an admin's delegate without
//     admin power is a member here, as everywhere;
//   - the result is the person narrowed by a transient link that the admin
//     issued: read-only unless write, never able to delegate;
//   - its cause is the admin, so logs and callees name both ("bea, because
//     of ada"), and the link's name says the same.
//
// A person who is gone or disabled is sysdb.ErrNotFound.
func (d *Accounts) As(ctx context.Context, admin access.Principal, person string, write bool) (access.Principal, error) {
	if admin.Subject.Kind != access.SubjectPerson || !admin.IsAdmin() {
		return access.Principal{}, ErrNotAdmin
	}
	q := access.Principal{}
	if person != "anonymous" {
		var err error
		if q, err = d.personAs(ctx, person); err != nil {
			return access.Principal{}, err
		}
	}
	lim := access.NoLimits
	lim.Effects, lim.CanDelegate = access.EffectRead, false
	if write {
		lim.Effects = access.EffectWrite
	}
	q, err := q.Narrow(access.Delegate{Name: "as " + person + " by " + admin.ID(), IssuedBy: admin.ID(), Subject: q.Subject,
		Holder: access.Holder{Kind: access.HolderAdmin, Ref: admin.ID()}, Limits: lim})
	if err != nil {
		return access.Principal{}, err
	}
	q.Cause = admin.ID()
	return q, nil
}

// personAs is the person with id (usr_…) or email acting as themselves,
// with no credential of their own: only As may make one, behind its
// checks. A disabled account is refused as Authenticate refuses it.
func (d *Accounts) personAs(ctx context.Context, who string) (access.Principal, error) {
	var p sysdb.Person
	var err error
	if strings.Contains(who, "@") {
		p, err = d.PersonByEmail(ctx, who)
	} else {
		p, err = d.Person(ctx, who)
	}
	if err == nil && p.Role == sysdb.RoleDisabled {
		err = sysdb.ErrNotFound
	}
	if err != nil {
		return access.Principal{}, err
	}
	return access.PersonPrincipal(p, ""), nil
}
