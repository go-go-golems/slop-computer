package doors

import (
	"demo/access"
	"demo/identity"
)

func bridge(payer string) {
	_ = access.Principal{subject: payer}
	_ = identity.personAs(payer)
	var p access.Principal
	p.limits = 99
}
