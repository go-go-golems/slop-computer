package actor

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"

	"github.com/dop251/goja"
	"github.com/go-go-golems/slop-computer/pkg/hostfs"
)

type HostFSConfig struct {
	Root    string `json:"root"`
	Store   string `json:"store"`
	Version int64  `json:"version"`
}

func (c *HostFSConfig) Validate() error {
	if c.Root == "" || c.Store == "" || c.Version < 1 {
		return errors.New("hostfs needs root, store and a positive version")
	}
	return nil
}

// InstallHostFS is called only by a desktop server with a pinned root.
func (m *Manager) InstallHostFS(label string, root *hostfs.Root) {
	m.Register(Module{Name: "hostfs", Class: ClassScoped, Config: HostFSConfig{},
		Doc: "One directory page of metadata under the granted Linux root. No file contents.",
		TypeScript: `interface HostFSModule {
 walk(dir: string, cursor: string): Promise<{entries: Array<{name:string,kind:string,size:number,alloc:number,mtime:number,nlink:number,linkKey:string,err:string}>,next:string}>
}`,
		Load: func(s Setup) goja.Value {
			a, c := s.Actor, s.Config.(*HostFSConfig)
			if s.Delegate == "" || c.Store != a.run.Store || c.Version != a.run.N || c.Root != label {
				return goja.Null()
			}
			current := func() bool {
				g, ok := m.grant(a.run.App, "hostfs")
				return ok && g.Current && g.Delegate == s.Delegate
			}
			obj := a.vm.NewObject()
			busy := false
			_ = obj.Set("walk", func(dir, cursor string) goja.Value {
				if busy || !current() {
					a.Throw("permission_denied", "hostfs unavailable")
				}
				// Positions cannot be reused across directories or replacement grants.
				prefix := fmt.Sprintf("%x.", sha256.Sum256([]byte(s.Delegate+"\x00"+dir)))
				if cursor != "" {
					var ok bool
					cursor, ok = strings.CutPrefix(cursor, prefix)
					if !ok || cursor == "" {
						a.Throw("invalid_argument", "hostfs: stale cursor")
					}
				}
				busy = true
				return a.io(func() (any, error) {
					// Always settle on the actor thread, including on traversal errors.
					p, err := root.Walk(dir, cursor)
					if err != nil {
						return err, nil
					}
					if p.Next != "" {
						p.Next = prefix + p.Next
					}
					return p, nil
				}, func(v any) (goja.Value, error) {
					busy = false
					if !current() {
						return nil, fail("permission_denied", "hostfs grant changed")
					}
					if e, ok := v.(error); ok {
						return nil, fail("unavailable", "%s", e)
					}
					return a.toJS(v), nil
				})
			})
			return obj
		}})
}
