package identity

import (
	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// Accounts holds this domain's queries over system.db (SLOP3-010 PR 2).
type Accounts struct {
	*sysdb.DB
	// mint is the credentials minter: identity is where people's and
	// anonymous visitors' principals come from (Authenticate, Resume, As).
	mint    access.Minter
	sealKey []byte // Seal's key, this process's only
}

// NewAccounts is the domain over db, minting with m (the host's
// credentials minter).
func NewAccounts(db *sysdb.DB, m access.Minter) *Accounts {
	return &Accounts{DB: db, mint: m, sealKey: newSealKey()}
}
