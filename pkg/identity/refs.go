package identity

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"strings"

	"github.com/go-go-golems/slop-computer/pkg/access"
)

// sealedRef is a Ref's stored form, before the seal.
type sealedRef struct {
	Subject   string          `json:"s"`
	Kind      access.CredKind `json:"k"`
	SessionID string          `json:"ses,omitempty"`
	Chain     []string        `json:"c,omitempty"`
}

// Seal is r as a string a row can keep (a preview row does), sealed with
// this process's key: ResumeSealed takes only what Seal made, so a row
// cannot name someone's session or delegates by their ids (SLOP3-028
// §10.4). The key is not stored, so a sealed ref ends with the process,
// as a page view does.
func (d *Accounts) Seal(r access.Ref) string {
	b, _ := json.Marshal(sealedRef{Subject: r.ID(), Kind: r.Kind(), SessionID: r.SessionID(), Chain: r.Chain()})
	body := base64.RawURLEncoding.EncodeToString(b)
	return body + "." + base64.RawURLEncoding.EncodeToString(d.mac(body))
}

// ResumeSealed is Resume of a ref that Seal made; anything else, or a ref
// whose credential ended, is ErrUnauthenticated.
func (d *Accounts) ResumeSealed(ctx context.Context, sealed string) (access.Principal, error) {
	body, sig, ok := strings.Cut(sealed, ".")
	got, err := base64.RawURLEncoding.DecodeString(sig)
	if !ok || err != nil || !hmac.Equal(got, d.mac(body)) {
		return access.Principal{}, ErrUnauthenticated
	}
	raw, err := base64.RawURLEncoding.DecodeString(body)
	var sr sealedRef
	if err != nil || json.Unmarshal(raw, &sr) != nil {
		return access.Principal{}, ErrUnauthenticated
	}
	ref, err := d.mint.Ref(sr.Subject, sr.Kind, sr.SessionID, sr.Chain)
	if err != nil {
		return access.Principal{}, err
	}
	return d.Resume(ctx, ref)
}

func (d *Accounts) mac(body string) []byte {
	m := hmac.New(sha256.New, d.sealKey)
	m.Write([]byte(body))
	return m.Sum(nil)
}

// newSealKey is a fresh key for Seal.
func newSealKey() []byte {
	k := make([]byte, 32)
	if _, err := rand.Read(k); err != nil {
		panic("identity: no randomness for the seal key: " + err.Error())
	}
	return k
}
