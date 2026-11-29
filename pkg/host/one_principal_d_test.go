package host

// SLOP3-028 slice D: invitations (guide 9.6) and grants whose issuer must
// stay live (D3), through the real doors.

import (
	"strings"
	"testing"
	"time"
)

// An admin of a store (by the owner's grant, not the owner) invites
// someone who never signs up: opening the link makes a guest with the
// level, issued by the admin; the guest's cookie brings the same guest
// back; the email is recorded; revoking ends it; and when the inviter is
// demoted below the level, the invitee loses it, as share links did.
func TestInvitationMakesAGuestAndDiesWithItsInviter(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	olga := h.tokenFor("olga@example.com")
	ana := h.tokenFor("ana@example.com")
	anaID := personID(t, h, "ana@example.com")
	live := linkStore(t, h, admin, olga)
	h.call(olga, "grant.set", map[string]any{"store": "notes", "subject": anaID, "level": "admin"})

	inv := h.call(ana, "invite.new", map[string]any{"store": "notes", "level": "interact", "email": "bea@example.com", "uses": 2}).(map[string]any)
	row := inv["invite"].(map[string]any)
	if row["issuer"] != anaID || row["email"] != "bea@example.com" || row["maxUses"] != 2.0 || !strings.HasPrefix(row["id"].(string), "inv_") {
		t.Fatalf("invite = %v", row)
	}
	g := h.site(live)
	st, v := openView(g, live, "/notes", inv["secret"].(string))
	if st != 200 || v["level"] != "interact" || !strings.HasPrefix(v["user"].(string), "vis_") {
		t.Fatalf("redeem: %d %v", st, v)
	}
	guest := v["user"].(string)
	// The cookie brings the same guest back, and opening the link again
	// uses nothing.
	if st, v := openView(g, live, "/notes", inv["secret"].(string)); st != 200 || v["user"] != guest {
		t.Fatalf("again: %d %v", st, v)
	}
	ls := h.call(ana, "invite.ls", map[string]any{"store": "notes"}).([]any)
	if len(ls) != 1 || ls[0].(map[string]any)["used"] != 1.0 || ls[0].(map[string]any)["uses"] != 1.0 {
		t.Fatalf("invite.ls = %v", ls)
	}
	var grant map[string]any
	for _, x := range h.call(olga, "grant.ls", map[string]any{"store": "notes"}).([]any) {
		if m := x.(map[string]any); m["subject"] == guest {
			grant = m
		}
	}
	if grant == nil || grant["via"] != row["id"] || grant["issuer"] != anaID || grant["level"] != "interact" {
		t.Fatalf("the guest's grant: %v", grant)
	}

	// Ana drops to view: below the invitation's level, so it stops counting.
	h.call(olga, "grant.set", map[string]any{"store": "notes", "subject": anaID, "level": "view"})
	if st, v := openView(g, live, "/notes", ""); st == 200 {
		t.Fatalf("the inviter holds view, yet the guest opens at %v", v["level"])
	}
	why := h.call(admin, "explain.can", map[string]any{"store": "notes", "subject": guest}).(map[string]any)
	if !strings.Contains(fmtAny(why["trace"]), "ignored: its issuer "+anaID+" no longer holds interact") {
		t.Fatalf("explain: %v", why["trace"])
	}
	// Back to admin: it counts again.
	h.call(olga, "grant.set", map[string]any{"store": "notes", "subject": anaID, "level": "admin"})
	if st, v := openView(g, live, "/notes", ""); st != 200 || v["level"] != "interact" {
		t.Fatalf("the inviter is admin again: %d %v", st, v)
	}

	// Revoking it removes its grants and refuses it.
	h.call(ana, "invite.rm", map[string]any{"id": row["id"]})
	if st, _ := openView(g, live, "/notes", ""); st == 200 {
		t.Fatal("the revoked invitation's guest still opens the store")
	}
	if st, v := openView(h.site(live), live, "/notes", inv["secret"].(string)); st != 403 || v["error"].(map[string]any)["code"] != "invite_invalid" {
		t.Fatalf("a revoked invitation: %d %v", st, v)
	}
	// Only a store's admins invite.
	bob := h.tokenFor("bob@example.com")
	h.call(olga, "grant.set", map[string]any{"store": "notes", "subject": personID(t, h, "bob@example.com"), "level": "interact"})
	h.fail(bob, "invite.new", map[string]any{"store": "notes", "level": "view"}, "permission_denied")
}

// An invitation with a bound on its uses lets in that many people; an
// expired one refuses newcomers and its grants stop counting.
func TestInvitationsUsedUpOrExpiredRefuse(t *testing.T) {
	h := newHarness(t)
	admin := h.tokenFor("admin@example.com", "read", "write", "admin")
	live := linkStore(t, h, admin, admin)

	once := h.call(admin, "invite.new", map[string]any{"store": "notes", "level": "view", "uses": 1}).(map[string]any)
	first := h.site(live)
	if st, v := openView(first, live, "/notes", once["secret"].(string)); st != 200 || v["level"] != "view" {
		t.Fatalf("first use: %d %v", st, v)
	}
	if st, v := openView(h.site(live), live, "/notes", once["secret"].(string)); st != 403 || v["error"].(map[string]any)["code"] != "invite_invalid" {
		t.Fatalf("used up: %d %v", st, v)
	}
	if st, _ := openView(first, live, "/notes", ""); st != 200 {
		t.Fatal("the first guest's grant must stand after the invitation is used up")
	}

	brief := h.call(admin, "invite.new", map[string]any{"store": "notes", "level": "interact", "hours": 1}).(map[string]any)
	early := h.site(live)
	if st, v := openView(early, live, "/notes", brief["secret"].(string)); st != 200 || v["level"] != "interact" {
		t.Fatalf("before it expires: %d %v", st, v)
	}
	later := time.Now().Add(2 * time.Hour)
	h.sys.Now = func() time.Time { return later }
	if st, v := openView(h.site(live), live, "/notes", brief["secret"].(string)); st != 403 || v["error"].(map[string]any)["code"] != "invite_invalid" {
		t.Fatalf("expired: %d %v", st, v)
	}
	if st, v := openView(early, live, "/notes", ""); st == 200 && v["level"] == "interact" {
		t.Fatalf("an expired invitation's grant still counts: %v", v)
	}
	h.fail(admin, "invite.new", map[string]any{"store": "notes", "level": "admin"}, "invalid_argument")
}
