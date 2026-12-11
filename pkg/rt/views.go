package rt

import (
	"crypto/rand"
	"encoding/base32"
	"encoding/json"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// SecretPrefix marks view secrets: the bearer a page's runtime calls with.
const SecretPrefix = "slv_"

// View lifetimes: a secret lives ViewTTL and the shell renews it; a view
// whose stream never connects is dropped after ConnectGrace, one whose
// stream went away after IdleGrace (a reload opens a new view anyway).
const (
	ViewTTL      = time.Hour
	ConnectGrace = 15 * time.Second
	IdleGrace    = 2 * time.Minute
)

// KindActor is the kind of an actor's event seen as a view of its store by
// the event's visitor (pkg/caps/db): it has no stream.
const KindActor = "actor"

// Credential is what a view acts as, as the server keeps it: an
// access.Ref or an access.Principal (rt cannot name them; pkg/access
// imports rt). ID is its subject's id.
type Credential interface{ ID() string }

// View is one open page (or agent) on a target: who, at which level, with
// which capabilities. It lives in memory only; a server restart ends every
// view and the shell opens new ones.
type View struct {
	ID      string `json:"view"`
	Secret  string `json:"-"`
	Target  string `json:"target"`
	App     string `json:"app"`
	Version int    `json:"version"`
	User    string `json:"user"` // Cred's subject: whom rules and rooms know the viewer as
	// Cred is who the view acts as (SLOP3-028 §10.4): for a page's view
	// the reference to the credential it was opened with (an access.Ref),
	// resumed on every call, so a view ends with its session or delegate;
	// for an actor's turn (KindActor) the event's principal itself.
	Cred   Credential      `json:"-"`
	Name   string          `json:"-"`
	Role   string          `json:"-"` // the viewer's role: admin, member (visitor later); policy beyond levels
	Level  Level           `json:"-"`
	Caps   Caps            `json:"-"`
	Policy map[string]bool `json:"-"` // the app policy cells for this viewer's audience, at open
	// Desktop is set when the server runs for Slop Desktop (desktop mode):
	// only then may a page get the desktop capability (SLOP-015).
	Desktop bool     `json:"-"`
	Perms   []string `json:"permissions"` // approved slop permissions
	// Space is the view's path space (SLOP3-008): its aliases and how far
	// _stores reaches. Decided at open, like Level; a change reopens it.
	Space   *Space    `json:"-"`
	Kind    string    `json:"kind"` // viewer | agent | actor (KindActor)
	Expires time.Time `json:"expiresAt"`
	Created time.Time `json:"-"`
	// Epoch is the system epoch at which Level, Role and Policy were last
	// confirmed; the server decides again when it has moved.
	Epoch atomic.Int64 `json:"-"`

	mu    sync.Mutex
	ch    chan Out
	idle  time.Time // when the last stream ended (zero: one is attached or none ever was)
	subs  map[string]Sub
	rooms map[string]*Member
	emits bucket
	// remote is, per other store this view reads, the newest rev of it its
	// stream has sent, the rev it started following from, the key the
	// stream names it by, and the viewer's level there when it started
	// following. The runtime's resume cursor counts the target's revs; a
	// remote change carries its store's key and rev on the side, the
	// runtime sends back the newest it received, and a reconnected stream
	// resumes each store from there (or from where it started following):
	// what the server wrote is not what the browser got. A changed level
	// reopens the view.
	remote map[string]remoteState
}

// Out is something a view's stream sends: a target change it filters by
// its subscriptions, or an event it sends as is.
type Out struct {
	Change  *Change
	Store   string    // the store the commit is in ("" or the view's target: its own)
	Rev     int64     // a whole commit: its rev, and the doc changes in it
	Changes []*Change // (possibly none the view can see)
	Type    string
	Data    any
}

// Change is a committed document write. Patch is set when it is small next
// to the body (diff sync); Body is nil for a delete.
type Change struct {
	Rev     int64           `json:"rev"`
	Path    string          `json:"path"`
	Version int64           `json:"version"`
	Body    json.RawMessage `json:"body,omitempty"`
	Patch   *Patch          `json:"patch,omitempty"`
	Base    int64           `json:"base,omitempty"`
	Deleted bool            `json:"deleted,omitempty"`
}

// Sub is one db subscription of a view: a document, or a collection whose
// changes all reach the view (the runtime evaluates filters and limits).
type Sub struct {
	ID   string `json:"sub"`
	Path string `json:"path"`
	Coll bool   `json:"coll"`
}

// Covers reports whether a change at doc path p reaches this subscription.
func (s Sub) Covers(p string) bool {
	if s.Coll {
		return CollOf(p) == s.Path
	}
	return s.Path == p
}

// Member is a view's presence in one room.
type Member struct {
	Presence map[string]any
	At       int64 // unix ms of the last change
}

// Peer is a room member as pages see it (isMe and sameTab are the runtime's).
type Peer struct {
	Peer      string         `json:"peer"`
	By        *string        `json:"by"`
	Kind      string         `json:"kind"`
	Guest     bool           `json:"guest"`
	Presence  map[string]any `json:"presence"`
	UpdatedAt int64          `json:"updatedAt"`
}

// Attach starts a stream: a new channel replaces (and closes) an older
// stream's.
func (v *View) Attach() <-chan Out {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.ch != nil {
		close(v.ch)
	}
	v.ch = make(chan Out, 512)
	v.idle = time.Time{}
	return v.ch
}

// Detach ends the stream that owns ch.
func (v *View) Detach(ch <-chan Out) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.ch != nil && (<-chan Out)(v.ch) == ch {
		close(v.ch)
		v.ch = nil
		v.idle = time.Now()
	}
}

// Send queues o on the view's stream. A full queue ends the stream: the
// runtime reconnects and catches up from the table.
func (v *View) Send(o Out) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.ch == nil {
		return
	}
	select {
	case v.ch <- o:
	default:
		close(v.ch)
		v.ch = nil
		v.idle = time.Now()
	}
}

// Subscribe registers a subscription; false past MaxSubscriptions.
func (v *View) Subscribe(s Sub) bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	if _, ok := v.subs[s.ID]; !ok && len(v.subs) >= MaxSubscriptions {
		return false
	}
	v.subs[s.ID] = s
	return true
}

func (v *View) Unsubscribe(id string) {
	v.mu.Lock()
	defer v.mu.Unlock()
	delete(v.subs, id)
}

// Wants reports whether a change at path reaches the view.
func (v *View) Wants(path string) bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	for _, s := range v.subs {
		if s.Covers(path) {
			return true
		}
	}
	return false
}

type remoteState struct {
	rev   int64 // the newest rev the stream sent
	base  int64 // the rev the view started following from
	key   string
	level Level
}

// Watch starts following another store from rev (the head read before the
// subscription's documents), where the viewer holds level, unless the view
// already follows it.
func (v *View) Watch(store string, rev int64, level Level) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.remote == nil {
		v.remote = map[string]remoteState{}
	}
	if _, ok := v.remote[store]; !ok {
		v.remote[store] = remoteState{rev: rev, base: rev, key: strconv.Itoa(len(v.remote) + 1), level: level}
	}
}

// RemoteKey is the key the stream names a followed store by: opaque to the
// page, which need not learn store ids through an alias.
func (v *View) RemoteKey(store string) string {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.remote[store].key
}

// Watching reports whether the view follows store, and how far it got.
func (v *View) Watching(store string) (int64, bool) {
	v.mu.Lock()
	defer v.mu.Unlock()
	r, ok := v.remote[store]
	return r.rev, ok
}

// Caught records that the stream sent store's changes up to rev.
func (v *View) Caught(store string, rev int64) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if r, ok := v.remote[store]; ok && rev > r.rev {
		r.rev = rev
		v.remote[store] = r
	}
}

// Resume lists the other stores the view follows, each with the rev a
// reconnected stream resumes it from: the newest the runtime says it
// received (confirmed, by store key), or the rev the view started
// following from when it confirmed none. Never the rev the stream sent: a
// write the connection accepted may not have reached the browser.
func (v *View) Resume(confirmed map[string]int64) map[string]int64 {
	v.mu.Lock()
	defer v.mu.Unlock()
	out := make(map[string]int64, len(v.remote))
	for k, r := range v.remote {
		out[k] = max(r.base, min(confirmed[r.key], r.rev))
	}
	return out
}

// RemoteLevels lists the other stores the view follows, with the viewer's
// level on each when it started following.
func (v *View) RemoteLevels() map[string]Level {
	v.mu.Lock()
	defer v.mu.Unlock()
	out := make(map[string]Level, len(v.remote))
	for k, r := range v.remote {
		out[k] = r.level
	}
	return out
}

// Subs lists the view's subscriptions.
func (v *View) Subs() []Sub {
	v.mu.Lock()
	defer v.mu.Unlock()
	out := make([]Sub, 0, len(v.subs))
	for _, s := range v.subs {
		out = append(out, s)
	}
	return out
}

// AllowEmit takes one token of the emit budget (40 a second, burst 80).
func (v *View) AllowEmit(now time.Time) bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.emits.take(now, 40, 80)
}

type bucket struct {
	tokens float64
	at     time.Time
}

func (b *bucket) take(now time.Time, rate, burst float64) bool {
	if b.at.IsZero() {
		b.tokens = burst
	} else {
		b.tokens = min(burst, b.tokens+now.Sub(b.at).Seconds()*rate)
	}
	b.at = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// Registry holds the open views.
type Registry struct {
	mu       sync.Mutex
	byID     map[string]*View
	bySecret map[string]*View
	// gone remembers, for an hour, why a view closed (by id and by
	// secret), so a page still using it hears the reason, not only
	// "closed or expired" (SLOP3-026 R-16).
	gone map[string]gone
	// OnClose runs (outside the lock) for every view that closes, with the
	// rooms it was in, so the server can tell the remaining peers.
	OnClose func(v *View, rooms []string)
}

func NewRegistry() *Registry {
	return &Registry{byID: map[string]*View{}, bySecret: map[string]*View{}, gone: map[string]gone{}}
}

type gone struct {
	why string
	at  time.Time
}

// goneFor is how long a closed view's reason is kept.
const goneFor = time.Hour

// Why is the reason the view with this id or secret closed ("" when it is
// unknown: never opened, or closed over an hour ago).
func (r *Registry) Why(key string) string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if v := r.bySecret[key]; v != nil && time.Now().After(v.Expires) {
		return "it expired (not renewed for " + ViewTTL.String() + ")"
	}
	return r.gone[key].why
}

func token(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return strings.ToLower(strings.TrimRight(base32.StdEncoding.EncodeToString(b), "="))
}

// Open registers v with a fresh id and secret.
func (r *Registry) Open(v *View) *View {
	now := time.Now()
	v.ID, v.Secret = "v"+token(10), SecretPrefix+token(20)
	v.Created, v.Expires = now, now.Add(ViewTTL)
	v.subs, v.rooms = map[string]Sub{}, map[string]*Member{}
	r.mu.Lock()
	r.byID[v.ID], r.bySecret[v.Secret] = v, v
	r.mu.Unlock()
	return v
}

// Lookup finds a live view by its secret.
func (r *Registry) Lookup(secret string) *View {
	r.mu.Lock()
	defer r.mu.Unlock()
	v := r.bySecret[secret]
	if v == nil || time.Now().After(v.Expires) {
		return nil
	}
	return v
}

// Get finds a view by id.
func (r *Registry) Get(id string) *View {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.byID[id]
}

// Renew extends a view's secret.
func (r *Registry) Renew(v *View) {
	r.mu.Lock()
	v.Expires = time.Now().Add(ViewTTL)
	r.mu.Unlock()
}

// Of lists the views of a target.
func (r *Registry) Of(target string) []*View {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []*View
	for _, v := range r.byID {
		if v.Target == target {
			out = append(out, v)
		}
	}
	return out
}

// Reaching lists the views a commit of store concerns: its own views, and
// views of other stores that follow it.
func (r *Registry) Reaching(store string) []*View {
	r.mu.Lock()
	all := make([]*View, 0, len(r.byID))
	for _, v := range r.byID {
		all = append(all, v)
	}
	r.mu.Unlock()
	var out []*View
	for _, v := range all {
		if v.Target == store {
			out = append(out, v)
		} else if _, ok := v.Watching(store); ok {
			out = append(out, v)
		}
	}
	return out
}

// Where lists the views matching fn.
func (r *Registry) Where(fn func(*View) bool) []*View {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []*View
	for _, v := range r.byID {
		if fn(v) {
			out = append(out, v)
		}
	}
	return out
}

// Close ends a view: revoked tells its stream why.
func (r *Registry) Close(v *View, revoked bool) { r.CloseFor(v, revoked, "") }

// CloseFor ends a view and remembers why (Why), for calls still using it.
func (r *Registry) CloseFor(v *View, revoked bool, why string) {
	if why == "" {
		why = "it was closed"
	}
	r.mu.Lock()
	_, ok := r.byID[v.ID]
	delete(r.byID, v.ID)
	delete(r.bySecret, v.Secret)
	if ok {
		g := gone{why: why, at: time.Now()}
		r.gone[v.ID], r.gone[v.Secret] = g, g
	}
	r.mu.Unlock()
	if !ok {
		return
	}
	if revoked {
		v.Send(Out{Type: "revoked", Data: map[string]any{}})
	}
	v.mu.Lock()
	rooms := make([]string, 0, len(v.rooms))
	for name := range v.rooms {
		rooms = append(rooms, name)
	}
	v.rooms = map[string]*Member{}
	v.mu.Unlock()
	if r.OnClose != nil {
		r.OnClose(v, rooms)
	}
}

// Sweep closes views that expired, never connected, or lost their stream
// a while ago.
func (r *Registry) Sweep(now time.Time) {
	dead := map[*View]string{}
	r.mu.Lock()
	for k, g := range r.gone {
		if now.Sub(g.at) > goneFor {
			delete(r.gone, k)
		}
	}
	for _, v := range r.byID {
		v.mu.Lock()
		switch {
		case now.After(v.Expires):
			dead[v] = "it expired (not renewed for " + ViewTTL.String() + ")"
		case v.ch == nil && v.idle.IsZero() && now.Sub(v.Created) > ConnectGrace:
			dead[v] = "the page never connected to it within " + ConnectGrace.String()
		case v.ch == nil && !v.idle.IsZero() && now.Sub(v.idle) > IdleGrace:
			dead[v] = "the page lost its connection " + IdleGrace.String() + " ago"
		}
		v.mu.Unlock()
	}
	r.mu.Unlock()
	for v, why := range dead {
		r.CloseFor(v, false, why)
	}
}

// Join puts v in a room ("" is the lobby); false past MaxRooms.
func (v *View) Join(room string) bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	if _, ok := v.rooms[room]; ok {
		return true
	}
	if room != "" && len(v.rooms) > MaxRooms {
		return false
	}
	v.rooms[room] = &Member{Presence: map[string]any{}, At: time.Now().UnixMilli()}
	return true
}

// Leave takes v out of a room; false when it was not in it.
func (v *View) Leave(room string) bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	_, ok := v.rooms[room]
	delete(v.rooms, room)
	return ok
}

// In reports whether v is in a room.
func (v *View) In(room string) bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	_, ok := v.rooms[room]
	return ok
}

// SetPresence merges a patch (null removes a field) into v's presence in a
// room and checks the 4 KiB bound of the merged object.
func (v *View) SetPresence(room string, patch map[string]any) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	m, ok := v.rooms[room]
	if !ok {
		return errNotInRoom
	}
	next := make(map[string]any, len(m.Presence)+len(patch))
	for k, x := range m.Presence {
		next[k] = x
	}
	for k, x := range patch {
		if x == nil {
			delete(next, k)
		} else {
			next[k] = x
		}
	}
	raw, err := json.Marshal(next)
	if err != nil || len(raw) > MaxPresence || Depth(next) > 8 {
		return errPresence
	}
	if string(raw) != string(canon(m.Presence)) {
		m.Presence, m.At = next, time.Now().UnixMilli()
	}
	return nil
}

// AsPeer is v as a member of room, or false when it is not in it.
func (v *View) AsPeer(room string) (Peer, bool) {
	v.mu.Lock()
	defer v.mu.Unlock()
	m, ok := v.rooms[room]
	// A peer is someone with the page open now: a view whose stream went
	// away is kept for IdleGrace, so a reconnect resumes it, but it is
	// nobody's peer meanwhile.
	if !ok || v.ch == nil {
		return Peer{}, false
	}
	// Guest: an anonymous visitor (store.VisitorPrefix; rt does not import store).
	p := Peer{Peer: v.ID, Kind: v.Kind, Guest: strings.HasPrefix(v.User, "vis_"), Presence: m.Presence, UpdatedAt: m.At}
	if v.Caps.Declared["user"] && v.User != "" {
		by := v.User
		p.By = &by
	}
	return p, true
}

type rtError string

func (e rtError) Error() string { return string(e) }

const (
	errNotInRoom = rtError("not in this room")
	errPresence  = rtError("presence is a JSON object of at most 4 KiB and 8 levels")
)
