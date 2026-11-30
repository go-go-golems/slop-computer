package identity

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/access"
	"github.com/go-go-golems/slop-computer/pkg/ids"
	"github.com/go-go-golems/slop-computer/pkg/sysdb"
)

// DeviceCode is a pending CLI login.
type DeviceCode struct {
	UserCode   string   `json:"userCode"`
	Name       string   `json:"name"`
	Scopes     []string `json:"scopes"`
	Days       int      `json:"days"`
	ApprovedBy string   `json:"approvedBy,omitempty"`
	Denied     bool     `json:"denied"`
	ExpiresAt  int64    `json:"expiresAt"`
}

// DeviceMinutes is how long a device login waits for approval.
const DeviceMinutes = 10

// StartDevice records a device login and returns the device secret.
func (d *Accounts) StartDevice(ctx context.Context, name string, scopes []string, days int) (string, DeviceCode, error) {
	secret := ids.Secret("dev_")
	now := d.NowMs()
	dc := DeviceCode{UserCode: ids.UserCode(), Name: name, Scopes: scopes, Days: days,
		ExpiresAt: now + DeviceMinutes*int64(time.Minute/time.Millisecond)}
	_, err := d.ExecContext(ctx, `INSERT INTO device_codes (device_hash, user_code, name, scopes, days, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		ids.Hash(secret), dc.UserCode, name, strings.Join(scopes, " "), days, now, dc.ExpiresAt)
	return secret, dc, err
}

func scanDevice(row interface{ Scan(...any) error }) (DeviceCode, error) {
	var dc DeviceCode
	var scopes string
	var by sql.NullString
	err := row.Scan(&dc.UserCode, &dc.Name, &scopes, &dc.Days, &by, &dc.Denied, &dc.ExpiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return dc, sysdb.ErrNotFound
	}
	dc.Scopes = sysdb.SplitScopes(scopes)
	dc.ApprovedBy = by.String
	return dc, err
}

const deviceCols = `user_code, name, scopes, days, approved_by, denied, expires_at`

// DeviceByUserCode returns a live device login by the code people type.
func (d *Accounts) DeviceByUserCode(ctx context.Context, code string) (DeviceCode, error) {
	dc, err := scanDevice(d.QueryRowContext(ctx, `SELECT `+deviceCols+` FROM device_codes WHERE user_code = ? AND expires_at > ?`,
		strings.ToUpper(strings.TrimSpace(code)), d.NowMs()))
	return dc, err
}

// ApproveDevice approves a device login with a root delegate minted by
// from (the approving session) with the limits scopes ask for and a
// lifetime of days (0: never), or denies it. A CLI login may make narrower
// delegates, as a token could make narrower tokens.
func (d *Accounts) ApproveDevice(ctx context.Context, code string, from access.Principal, scopes []string, days int, deny bool) error {
	dc, err := d.DeviceByUserCode(ctx, code)
	if err != nil {
		return err
	}
	if dc.ApprovedBy != "" || dc.Denied {
		return errors.New("this login was already decided")
	}
	if deny {
		_, err := d.ExecContext(ctx, `UPDATE device_codes SET denied = 1 WHERE user_code = ?`, dc.UserCode)
		return err
	}
	lim := access.ScopeLimits(scopes, 0)
	lim.CanDelegate = true
	row, secret, err := d.Mint(ctx, from, DelegateSpec{Name: dc.Name, Limits: lim, Lifetime: time.Duration(days) * Day, login: true})
	if err != nil {
		return err
	}
	_, err = d.ExecContext(ctx, `UPDATE device_codes SET approved_by = ?, delegate_id = ?, secret_plain = ?, scopes = ? WHERE user_code = ?`,
		from.ID(), row.ID, secret, strings.Join(scopes, " "), dc.UserCode)
	return err
}

// ErrPending means a device login is not decided yet; ErrDenied that it was refused.
var (
	ErrPending = errors.New("authorization_pending")
	ErrDenied  = errors.New("access_denied")
)

// PollDevice returns the delegate's secret once a device login is
// approved, with the delegate and the scopes approved. The secret is
// handed out exactly once.
func (d *Accounts) PollDevice(ctx context.Context, deviceSecret string) (string, DelegateRow, []string, error) {
	var delegateID, plain sql.NullString
	var scopes string
	var denied bool
	var exp int64
	err := d.QueryRowContext(ctx, `SELECT delegate_id, secret_plain, scopes, denied, expires_at FROM device_codes WHERE device_hash = ?`,
		ids.Hash(deviceSecret)).Scan(&delegateID, &plain, &scopes, &denied, &exp)
	none := DelegateRow{}
	if errors.Is(err, sql.ErrNoRows) {
		return "", none, nil, sysdb.ErrNotFound
	}
	if err != nil {
		return "", none, nil, err
	}
	switch {
	case denied:
		return "", none, nil, ErrDenied
	case !delegateID.Valid && exp <= d.NowMs():
		return "", none, nil, sysdb.ErrNotFound
	case !delegateID.Valid:
		return "", none, nil, ErrPending
	case !plain.Valid:
		return "", none, nil, sysdb.ErrNotFound // already collected
	}
	if _, err := d.ExecContext(ctx, `UPDATE device_codes SET secret_plain = NULL WHERE device_hash = ?`, ids.Hash(deviceSecret)); err != nil {
		return "", none, nil, err
	}
	row, err := d.Delegate(ctx, delegateID.String)
	return plain.String, row, sysdb.SplitScopes(scopes), err
}
