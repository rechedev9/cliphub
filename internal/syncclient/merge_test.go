package syncclient_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/syncclient"
)

func syncLogin(t *testing.T) syncclient.ConnectInput {
	t.Helper()
	hub, box := startHub(t)
	login := syncclient.ConnectInput{ServerURL: hub.URL, Login: "team@example.test", Password: "synthetic test passphrase"}
	postJSON(t, hub.URL+"/auth/signup", map[string]string{"email": login.Login, "username": "team", "password": login.Password})
	postJSON(t, hub.URL+"/auth/confirm", map[string]string{"token": box.token(t, login.Login, "Confirma"), "password": login.Password})
	return login
}

func checkSync(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func (d *device) join(t *testing.T, login syncclient.ConnectInput) {
	t.Helper()
	_, err := d.client.Connect(t.Context(), login)
	checkSync(t, err)
	checkSync(t, d.client.Sync(t.Context()))
}

func TestSyncMergesReportFieldsAndStopsOnConflictingNotes(t *testing.T) {
	ctx := t.Context()
	login := syncLogin(t)
	pc, laptop := newDevice(t, "PC"), newDevice(t, "Laptop")
	m := pc.addMatch(t, strings.Repeat("da", 32))
	team := library.Team{Name: "Test"}
	checkSync(t, pc.repos.Library.CreateTeam(ctx, &team))
	r := library.Report{Title: "one", Notes: "original", TeamID: team.ID, MatchIDs: []uuid.UUID{m.ID}}
	checkSync(t, pc.repos.Library.CreateReport(ctx, &r))
	pc.join(t, login)
	laptop.join(t, login)
	title, notes := "renamed", "revised"
	_, err := laptop.repos.Library.UpdateReport(ctx, r.ID, library.ReportPatch{Title: &title})
	checkSync(t, err)
	checkSync(t, laptop.client.Sync(ctx))
	_, err = pc.repos.Library.UpdateReport(ctx, r.ID, library.ReportPatch{Notes: &notes})
	checkSync(t, err)
	checkSync(t, pc.client.Sync(ctx))
	checkSync(t, laptop.client.Sync(ctx))
	for _, d := range []*device{pc, laptop} {
		after, err := d.repos.Library.GetReport(ctx, r.ID)
		checkSync(t, err)
		if after.Notes != notes || after.Title != title || d.client.Status(ctx).Pending != 0 {
			t.Fatalf("merge lost edits: %+v", after)
		}
	}
	a, b := "first edit", "second edit"
	_, err = pc.repos.Library.UpdateReport(ctx, r.ID, library.ReportPatch{Notes: &a})
	checkSync(t, err)
	_, err = laptop.repos.Library.UpdateReport(ctx, r.ID, library.ReportPatch{Notes: &b})
	checkSync(t, err)
	checkSync(t, laptop.client.Sync(ctx))
	for range 2 {
		if err := pc.client.Sync(ctx); err == nil {
			t.Fatal("conflict reported as success")
		}
		after, err := pc.repos.Library.GetReport(ctx, r.ID)
		checkSync(t, err)
		st := pc.client.Status(ctx)
		if after.Notes != a || st.Pending == 0 || st.LastError == "" {
			t.Fatalf("local edit lost or unreported: %q, pending %d", after.Notes, st.Pending)
		}
	}
	_, err = pc.repos.Library.UpdateReport(ctx, r.ID, library.ReportPatch{Notes: &b})
	checkSync(t, err)
	checkSync(t, pc.client.Sync(ctx))
}

func TestSyncReconnectKeepsEditsAcrossPages(t *testing.T) {
	ctx := context.Background()
	login := syncLogin(t)
	pc := newDevice(t, "PC")
	m := pc.addMatch(t, strings.Repeat("ba", 32))
	notes := make([]library.Annotation, 510)
	for i := range notes {
		notes[i] = library.Annotation{MatchID: m.ID, Round: 1, Tick: 100 + i, Text: "before"}
		checkSync(t, pc.repos.Library.CreateAnnotation(ctx, &notes[i]))
	}
	pc.join(t, login)
	checkSync(t, pc.client.Disconnect(ctx))
	after := "after"
	for _, n := range notes {
		_, err := pc.repos.Library.UpdateAnnotation(ctx, n.ID, library.AnnotationPatch{Text: &after})
		checkSync(t, err)
	}
	pc.join(t, login)
	laptop := newDevice(t, "Laptop")
	laptop.join(t, login)
	for _, d := range []*device{pc, laptop} {
		got := d.notes(t, m.ID.String())
		if len(got) != len(notes) || d.client.Status(ctx).Pending != 0 {
			t.Fatalf("got %d notes or unpushed edits", len(got))
		}
		for _, v := range got {
			if v != after {
				t.Fatalf("stale annotation: %q", v)
			}
		}
	}
}

func TestDamagedSyncLinkStartsDisconnected(t *testing.T) {
	p := filepath.Join(t.TempDir(), "clipmind-sync.json")
	for _, raw := range []string{"", "{", `{"refresh_token":"partial","pull_cursor":"bad"}`} {
		checkSync(t, os.WriteFile(p, []byte(raw), 0600))
		c, err := syncclient.New(syncclient.Config{StatePath: p})
		checkSync(t, err)
		if s := c.Status(t.Context()); s.Connected || s.LastError == "" {
			t.Fatal("expected disconnected account and a visible error")
		}
	}
}

func TestSyncDoesNotCascadeDeleteUnsentNote(t *testing.T) {
	ctx := t.Context()
	login := syncLogin(t)
	pc, laptop := newDevice(t, "PC"), newDevice(t, "Laptop")
	m := pc.addMatch(t, strings.Repeat("cb", 32))
	pc.join(t, login)
	laptop.join(t, login)
	n := library.Annotation{MatchID: m.ID, Round: 1, Tick: 100, Text: "unsent"}
	checkSync(t, pc.repos.Library.CreateAnnotation(ctx, &n))
	checkSync(t, laptop.repos.Library.DeleteDemo(ctx, m.DemoID))
	checkSync(t, laptop.client.Sync(ctx))
	if err := pc.client.Sync(ctx); err == nil {
		t.Fatal("remote delete hid an unsent note")
	}
	kept, err := pc.repos.Library.GetAnnotation(ctx, n.ID)
	checkSync(t, err)
	if kept.Text != n.Text || pc.client.Status(ctx).Pending == 0 {
		t.Fatal("unsent note lost")
	}
}
