// Package client is the CLI's side of the HTTP door, and the stored logins.
package client

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-go-golems/slop-computer/pkg/cliconfig"
)

// Login is one stored server login. The file keeps slop-computer v2's
// format, so v2's CLI (installed as slop2 during the cut-over) and this one
// share ~/.config/slop/credentials.json, keyed by server URL: token is the
// bearer secret of the login's delegate and tokenId the delegate's id
// (tok_… for logins made before delegates replaced tokens, dlg_… since).
type Login struct {
	Token     string         `json:"token"`
	TokenID   string         `json:"tokenId"`
	Name      string         `json:"name"`
	User      map[string]any `json:"user,omitempty"`
	Scopes    []string       `json:"scopes"`
	ExpiresAt any            `json:"expiresAt,omitempty"`
	SavedAt   string         `json:"savedAt"`
}

// Credentials is the whole file.
type Credentials struct {
	Version int              `json:"version"`
	Default string           `json:"default"`
	Servers map[string]Login `json:"servers"`
}

// CredentialsPath is ~/.config/slop/credentials.json (or $SLOP_CREDENTIALS).
func CredentialsPath() string {
	if p := os.Getenv("SLOP_CREDENTIALS"); p != "" {
		return p
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = filepath.Join(os.Getenv("HOME"), ".config")
	}
	return filepath.Join(dir, "slop", "credentials.json")
}

// LoadCredentials reads the file (empty when missing).
func LoadCredentials() (*Credentials, error) {
	c := &Credentials{Version: 1, Servers: map[string]Login{}}
	b, err := os.ReadFile(CredentialsPath())
	if errors.Is(err, os.ErrNotExist) {
		return c, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(b, c); err != nil {
		return nil, fmt.Errorf("%s: %w", CredentialsPath(), err)
	}
	if c.Servers == nil {
		c.Servers = map[string]Login{}
	}
	return c, nil
}

// Save writes the file with mode 0600, keeping other servers' logins.
func (c *Credentials) Save() error {
	p := CredentialsPath()
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return err
	}
	b, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	tmp := p + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, p)
}

// Client calls one server.
type Client struct {
	Server string // origin, e.g. http://slop.localhost:18300
	Token  string
	HTTP   *http.Client
}

// LoginKey is the key under which server's login is stored: server itself,
// or a key that normalizes to it (logins saved before SLOP3-038 kept the
// URL as it was typed).
func (c *Credentials) LoginKey(server string) (string, bool) {
	if _, ok := c.Servers[server]; ok {
		return server, true
	}
	n := cliconfig.NormalizeURL(server)
	for k := range c.Servers {
		if cliconfig.NormalizeURL(k) == n {
			return k, true
		}
	}
	return "", false
}

// Resolve picks the server and its token, with the configuration files of
// the current directory (pkg/cliconfig): see ServerURL.
func Resolve(server string) (*Client, error) {
	cwd, _ := os.Getwd()
	cfg, err := cliconfig.Load(context.Background(), cwd)
	if err != nil {
		return nil, err
	}
	return ResolveWith(cfg, server)
}

// ResolveWith is Resolve with a loaded configuration. The token is
// $SLOP_TOKEN, or the contents of the file $SLOP_TOKEN_FILE names, or the
// login stored for the server's URL.
func ResolveWith(cfg *cliconfig.Config, server string) (*Client, error) {
	url, err := ServerURL(cfg, server)
	if err != nil {
		return nil, err
	}
	tok := os.Getenv("SLOP_TOKEN")
	if f := os.Getenv("SLOP_TOKEN_FILE"); tok == "" && f != "" {
		// a path in the environment instead of the secret (SLOP3-057: a sandboxed
		// agent printed its token with env and ps). A file that cannot be read is
		// an error: falling back to a stored login would act as someone else.
		b, err := os.ReadFile(f)
		if err != nil {
			return nil, fmt.Errorf("SLOP_TOKEN_FILE: %w", err)
		}
		if tok = strings.TrimSpace(string(b)); tok == "" {
			return nil, fmt.Errorf("SLOP_TOKEN_FILE: %s is empty", f)
		}
	}
	if tok == "" {
		creds, err := LoadCredentials()
		if err != nil {
			return nil, err
		}
		if k, ok := creds.LoginKey(url); ok {
			tok = creds.Servers[k].Token
		}
	}
	return &Client{Server: url, Token: tok, HTTP: HTTPClient(10 * time.Minute)}, nil
}

// ServerURL is the server a command talks to (SLOP3-038): server (the
// --server flag, a remote name or a URL), then $SLOP_SERVER (the same),
// then the default of the configuration files, then the default login of
// credentials.json (logins made before remotes existed).
func ServerURL(cfg *cliconfig.Config, server string) (string, error) {
	if server == "" {
		server = os.Getenv("SLOP_SERVER")
	}
	if server != "" {
		return cfg.RemoteURL(server)
	}
	u, _, err := cfg.DefaultURL()
	if err != nil || u != "" {
		return u, err
	}
	creds, err := LoadCredentials()
	if err != nil {
		return "", err
	}
	if creds.Default != "" {
		return cliconfig.NormalizeURL(creds.Default), nil
	}
	return "", errors.New("no server: run `slop auth login --server <url>`, set SLOP_SERVER, or name a default remote (slop remote add <name> <url>; slop remote default <name>)")
}

// APIError is an error answer from the server.
type APIError struct {
	Status  int
	Code    string   `json:"code"`
	Message string   `json:"message"`
	Trace   []string `json:"trace,omitempty"`
	Extra   any      `json:"extra,omitempty"`
}

func (e *APIError) Error() string {
	s := e.Code + ": " + e.Message
	for _, t := range e.Trace {
		s += "\n  " + t
	}
	return s
}

// Details is the error's extra: an actor's or a verb's fix and the values
// it allows.
func (e *APIError) Details() any { return e.Extra }

// Describe is an error as the CLI prints it: code and message, then the
// next step when the error carries one (extra.fix, from a verb or an app's
// actor; SLOP3-027 round g-1 P-1).
func Describe(err error) string {
	s := err.Error()
	if f := FixOf(err); f != "" && !strings.Contains(s, f) {
		s += "\n  fix: " + f
	}
	return s
}

// FixOf is the fix an error's details carry, or "".
func FixOf(err error) string {
	var d interface{ Details() any }
	if !errors.As(err, &d) {
		return ""
	}
	m, _ := d.Details().(map[string]any)
	f, _ := m["fix"].(string)
	return f
}

// Post sends JSON to a path and decodes the JSON answer into out, with the
// client's token as a bearer secret.
func (c *Client) Post(path string, in, out any) error {
	auth := ""
	if c.Token != "" {
		auth = "Bearer " + c.Token
	}
	return c.PostAuth(path, auth, in, out)
}

// PostAuth is Post with an explicit Authorization header ("" sends none):
// the desktop sign-in's "Desktop <launch secret>" (SLOP-014).
func (c *Client) PostAuth(path, auth string, in, out any) error {
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequest("POST", c.Server+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Slop-Via", "cli")
	if auth != "" {
		req.Header.Set("Authorization", auth)
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return err
	}
	if resp.StatusCode >= 400 {
		var w struct {
			Error *APIError `json:"error"`
		}
		if json.Unmarshal(raw, &w) == nil && w.Error != nil {
			w.Error.Status = resp.StatusCode
			return w.Error
		}
		return &APIError{Status: resp.StatusCode, Code: "http_" + fmt.Sprint(resp.StatusCode), Message: strings.TrimSpace(string(raw))}
	}
	if out == nil {
		return nil
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	return dec.Decode(out)
}

// Call runs a verb and returns its result.
func (c *Client) Call(verb string, args map[string]any) (any, error) {
	var out struct {
		Result any `json:"result"`
	}
	if err := c.Post("/api/v1/"+verb, args, &out); err != nil {
		return nil, err
	}
	return out.Result, nil
}

// CallStream runs a stream verb, handing each partial result to part as it
// arrives (SLOP3-009 step 5), and returns the result. A server that answers
// without streaming gives the result alone.
func (c *Client) CallStream(verb string, args map[string]any, part func(json.RawMessage)) (any, error) {
	b, err := json.Marshal(args)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequest("POST", c.Server+"/api/v1/"+verb, bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream, application/json")
	req.Header.Set("X-Slop-Via", "cli")
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if !strings.HasPrefix(resp.Header.Get("Content-Type"), "text/event-stream") {
		raw, err := io.ReadAll(resp.Body)
		if err != nil {
			return nil, err
		}
		return decodeAnswer(resp.StatusCode, raw)
	}
	sc := bufio.NewScanner(resp.Body)
	sc.Buffer(make([]byte, 64<<10), 16<<20)
	event := ""
	for sc.Scan() {
		line := sc.Text()
		switch {
		case strings.HasPrefix(line, "event: "):
			event = strings.TrimPrefix(line, "event: ")
		case strings.HasPrefix(line, "data: "):
			data := []byte(strings.TrimPrefix(line, "data: "))
			switch event {
			case "part":
				if part != nil {
					part(data)
				}
			case "result":
				return decodeAnswer(200, data)
			case "error":
				return decodeAnswer(500, data)
			}
		}
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	return nil, &APIError{Code: "unavailable", Message: "the stream ended without a result"}
}

// decodeAnswer reads {result} or {error} as Post does.
func decodeAnswer(status int, raw []byte) (any, error) {
	var w struct {
		Result any       `json:"result"`
		Error  *APIError `json:"error"`
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if err := dec.Decode(&w); err != nil {
		return nil, &APIError{Status: status, Code: "http_" + fmt.Sprint(status), Message: strings.TrimSpace(string(raw))}
	}
	if w.Error != nil {
		if status == 200 {
			status = 500
		}
		w.Error.Status = status
		return nil, w.Error
	}
	if status >= 400 {
		return nil, &APIError{Status: status, Code: "http_" + fmt.Sprint(status), Message: strings.TrimSpace(string(raw))}
	}
	return w.Result, nil
}
