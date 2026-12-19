package rt

import (
	"encoding/json"
	"fmt"
	"path"
	"regexp"
	"sort"
	"strings"
)

// Manifest is the runtime part of a page version's slop.json:
//
//	{"capabilities": {"db": {"rules": [...], "stores": "view"}, "user": {"scopes": ["profile"]},
//	  "room": {"topics": {"ops": "interact"}}, "assets": {}, "downloads": true,
//	  "comments": {"composer_only": true}, "artifact": {}, "sample": {"images": true},
//	  "slop": {"permissions": ["versions:push"]}}}
//
// Every name but slop, agent and agents is the contract's; those are
// slop's own extensions: the management API, for apps an admin approved,
// server-held agent sessions (SLOP3-025), granted like sample, and pairing
// agents for the person in the page (use('agents') in the actor,
// SLOP3-028 §9.5), under the agents policy cell.
type Manifest struct {
	Capabilities map[string]json.RawMessage `json:"capabilities"`
}

// Caps is a parsed, validated capability set.
type Caps struct {
	Declared   map[string]bool
	Rules      Rules
	RuleList   []Rule
	Scopes     map[string]bool  // user scopes: profile, email
	Topics     map[string]Level // room topics opened below admin
	Composer   bool             // comments: composer_only
	Images     bool             // sample: images
	Stores     Level            // db: stores, how far the app asks to reach _stores/<id>/… (SLOP3-008)
	Files      string           // files: project, "_stores" or one of the store's aliases (SLOP3-008)
	Permission []string         // slop: management API permissions
	Desktop    *Desktop         // desktop: Slop Desktop's desktop file (SLOP-015)
}

// Desktop is the desktop capability (SLOP-015): the file Slop Desktop runs
// for a store of the app (entry), the files it may import or read while it
// builds its plan (include), the desktop features it may use, and the
// highest level the installation's credential holds on its store.
type Desktop struct {
	Entry    string   `json:"entry"`
	Include  []string `json:"include"`
	Features []string `json:"features"`
	Level    string   `json:"level"`
}

// DesktopFeatures are the features an app may declare (web/desktop-api's
// FEATURES).
var DesktopFeatures = []string{"tray", "menu", "windows", "shortcuts", "notifications", "files", "drop", "dock", "timers", "widgets"}

// ContractCaps are the capability names a manifest may declare. permissions
// is built in and never declared.
var ContractCaps = map[string]bool{"artifact": true, "assets": true, "comments": true, "db": true, "downloads": true,
	"files": true, "mcp": true, "room": true, "sample": true, "user": true, "slop": true, "agent": true, "agents": true,
	"desktop": true}

var topicRe = regexp.MustCompile(`^[a-z][a-z0-9_.-]{0,47}$`)

// ParseManifest reads the capabilities of a version manifest (raw slop.json).
// A version without capabilities is not an app: Declared is empty.
func ParseManifest(raw []byte, slopPermissions map[string]string) (Caps, error) {
	c := Caps{Declared: map[string]bool{}, Scopes: map[string]bool{}, Topics: map[string]Level{}}
	var m Manifest
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &m); err != nil {
			return c, fmt.Errorf("slop.json: %v", err)
		}
	}
	rules, err := CompileRules(nil)
	if err != nil {
		return c, err
	}
	c.Rules = rules
	for name, cfg := range m.Capabilities {
		if !ContractCaps[name] {
			names := make([]string, 0, len(ContractCaps))
			for n := range ContractCaps {
				names = append(names, n)
			}
			sort.Strings(names)
			return c, fmt.Errorf("capabilities: unknown capability %q (the capabilities are %s)", name, strings.Join(names, ", "))
		}
		c.Declared[name] = true
		switch name {
		case "db":
			var d struct {
				Rules  []Rule `json:"rules"`
				Stores string `json:"stores"`
			}
			if err := unmarshalCfg(cfg, &d); err != nil {
				return c, fmt.Errorf("capabilities.db: %v", err)
			}
			if d.Stores != "" {
				l, ok := ParseLevel(d.Stores)
				if !ok || l < LevelView || l > LevelAdmin {
					return c, fmt.Errorf("capabilities.db.stores: %q is not view, interact or admin", d.Stores)
				}
				c.Stores = l
			}
			if c.Rules, err = CompileRules(d.Rules); err != nil {
				return c, fmt.Errorf("capabilities.db: %v", err)
			}
			c.RuleList = d.Rules
		case "files":
			var f struct {
				Project string `json:"project"`
			}
			if err := unmarshalCfg(cfg, &f); err != nil {
				return c, fmt.Errorf("capabilities.files: %v", err)
			}
			if f.Project != StoresRoot && (!segmentRe.MatchString(f.Project) || Reserved(f.Project)) {
				return c, fmt.Errorf("capabilities.files.project: %q is not _stores or an alias name", f.Project)
			}
			c.Files = f.Project
		case "user":
			var u struct {
				Scopes []string `json:"scopes"`
			}
			if err := unmarshalCfg(cfg, &u); err != nil {
				return c, fmt.Errorf("capabilities.user: %v", err)
			}
			for _, s := range u.Scopes {
				if s != "profile" && s != "email" {
					return c, fmt.Errorf("capabilities.user: unknown scope %q", s)
				}
				c.Scopes[s] = true
			}
		case "room":
			var r struct {
				Topics map[string]string `json:"topics"`
			}
			if err := unmarshalCfg(cfg, &r); err != nil {
				return c, fmt.Errorf("capabilities.room: %v", err)
			}
			if len(r.Topics) > MaxTopics {
				return c, fmt.Errorf("capabilities.room: at most %d topics", MaxTopics)
			}
			for t, lv := range r.Topics {
				l, ok := ParseLevel(lv)
				if !topicRe.MatchString(t) || !ok || (l != LevelInteract && l != LevelAdmin) {
					return c, fmt.Errorf("capabilities.room: topic %q: level must be interact or admin", t)
				}
				c.Topics[t] = l
			}
		case "comments":
			var cm struct {
				ComposerOnly bool `json:"composer_only"`
			}
			if err := unmarshalCfg(cfg, &cm); err != nil {
				return c, fmt.Errorf("capabilities.comments: %v", err)
			}
			c.Composer = cm.ComposerOnly
		case "sample":
			var s struct {
				Images bool `json:"images"`
			}
			if err := unmarshalCfg(cfg, &s); err != nil {
				return c, fmt.Errorf("capabilities.sample: %v", err)
			}
			c.Images = s.Images
		case "slop":
			var s struct {
				Permissions []string `json:"permissions"`
			}
			if err := unmarshalCfg(cfg, &s); err != nil {
				return c, fmt.Errorf("capabilities.slop: %v", err)
			}
			for _, p := range s.Permissions {
				if _, ok := slopPermissions[p]; !ok {
					return c, fmt.Errorf("capabilities.slop: unknown permission %q", p)
				}
			}
			c.Permission = append([]string(nil), s.Permissions...)
			sort.Strings(c.Permission)
		case "desktop":
			d, err := parseDesktop(cfg)
			if err != nil {
				return c, fmt.Errorf("capabilities.desktop: %v", err)
			}
			c.Desktop = d
		}
	}
	return c, nil
}

// IsApp reports whether the version declares any capability.
func (c Caps) IsApp() bool { return len(c.Declared) > 0 }

// unmarshalCfg accepts true, {} or an object.
func unmarshalCfg(raw json.RawMessage, dst any) error {
	if len(raw) == 0 || string(raw) == "true" || string(raw) == "null" {
		return nil
	}
	return json.Unmarshal(raw, dst)
}

// SlopPermissions are the management API permissions an app can ask for in
// its "slop" capability, in plain words for the approval dialog. Users,
// tokens and the audit log are never grantable; an admin approves each app
// version's list.
var SlopPermissions = map[string]string{
	"artifacts:read": "see artifacts and projects",
	"versions:read":  "read every version's files and records",
	"versions:push":  "push new versions of any artifact and move main",
	"routes:read":    "see every route and its history",
	"routes:write":   "point, add, remove and undo routes on every host",
	"threads:read":   "read comment threads",
	"threads:write":  "comment, reply and resolve threads",
	"events:read":    "follow live changes",
}

// parseDesktop reads capabilities.desktop: {entry, include, features, level}.
func parseDesktop(raw json.RawMessage) (*Desktop, error) {
	var d Desktop
	if err := unmarshalCfg(raw, &d); err != nil {
		return nil, err
	}
	if d.Entry == "" {
		d.Entry = "desktop.js"
	}
	ext := path.Ext(d.Entry)
	if !relPath(d.Entry) || (ext != ".js" && ext != ".mjs" && ext != ".ts") {
		return nil, fmt.Errorf("entry: %q is not a .js, .mjs or .ts file in the tree", d.Entry)
	}
	if len(d.Include) == 0 {
		d.Include = []string{d.Entry}
	}
	if len(d.Include) > 16 {
		return nil, fmt.Errorf("include: at most 16 globs")
	}
	for _, g := range d.Include {
		if g == "" || strings.HasPrefix(g, "/") || strings.Contains(g, "..") {
			return nil, fmt.Errorf("include: %q is not a relative glob in the tree", g)
		}
	}
	seen := map[string]bool{}
	features := []string{}
	for _, f := range d.Features {
		known := false
		for _, k := range DesktopFeatures {
			known = known || k == f
		}
		if !known {
			return nil, fmt.Errorf("features: unknown %q (the features are %s)", f, strings.Join(DesktopFeatures, ", "))
		}
		if !seen[f] {
			seen[f] = true
			features = append(features, f)
		}
	}
	sort.Strings(features)
	d.Features = features
	switch d.Level {
	case "":
		d.Level = "interact"
	case "view", "interact", "admin":
	default:
		return nil, fmt.Errorf("level: %q is not view, interact or admin", d.Level)
	}
	return &d, nil
}

// relPath reports a clean relative path inside the tree.
func relPath(p string) bool {
	return p != "" && !strings.HasPrefix(p, "/") && !strings.Contains(p, "..") && !strings.Contains(p, "\\")
}
