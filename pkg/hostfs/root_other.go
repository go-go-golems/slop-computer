//go:build !linux

package hostfs

import "errors"

func Open(string) (*Root, error)                { return nil, errors.New("hostfs needs Linux openat2") }
func (*Root) Walk(string, string) (Page, error) { return Page{}, ErrDirectory }
