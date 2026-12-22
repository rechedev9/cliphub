package syncclient_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/store"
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

func TestSyncOfflineDeleteCannotEraseNewWorkspaceNotes(t *testing.T) {
	ctx := t.Context()
	login := syncLogin(t)
	pc, laptop := newDevice(t, "PC"), newDevice(t, "Laptop")
	m := pc.addMatch(t, strings.Repeat("cd", 32))
	pc.join(t, login)
	laptop.join(t, login)
	checkSync(t, pc.repos.Library.DeleteDemo(ctx, m.DemoID))
	const count = 510
	for i := range count {
		n := library.Annotation{MatchID: m.ID, Round: 1, Tick: 100 + i, Text: "new note"}
		checkSync(t, laptop.repos.Library.CreateAnnotation(ctx, &n))
	}
	checkSync(t, laptop.client.Sync(ctx))
	for range 2 {
		if err := pc.client.Sync(ctx); !errors.Is(err, store.ErrSyncDeletedParent) {
			t.Fatalf("delete should conflict with new notes, got %v", err)
		}
		if st := pc.client.Status(ctx); st.Pending == 0 || st.LastError == "" {
			t.Fatal("pending deletion was silently acknowledged")
		}
	}
	checkSync(t, laptop.client.Sync(ctx))
	fresh := newDevice(t, "Fresh")
	fresh.join(t, login)
	for _, d := range []*device{laptop, fresh} {
		if got := len(d.notes(t, m.ID.String())); got != count {
			t.Fatalf("only %d of %d synced notes survived", got, count)
		}
	}
	checkSync(t, laptop.repos.Library.DeleteDemo(ctx, m.DemoID))
	checkSync(t, laptop.client.Sync(ctx))
	checkSync(t, pc.client.Sync(ctx))
	if st := pc.client.Status(ctx); st.Pending != 0 || st.LastError != "" {
		t.Fatalf("sync did not resume after both devices deleted the match: %+v", st)
	}
}

func TestSyncTwinDemoTitle(t *testing.T) {
	for _, remote := range []string{"", "different"} {
		t.Run("remote_"+remote, func(t *testing.T) {
			ctx := t.Context()
			login := syncLogin(t)
			pc, laptop := newDevice(t, "PC"), newDevice(t, "Laptop")
			sha := strings.Repeat("ab", 32)
			a, b := pc.addMatch(t, sha), laptop.addMatch(t, sha)
			title := "Review with coach"
			_, err := pc.repos.Library.UpdateDemo(ctx, a.DemoID, library.DemoPatch{Title: &remote})
			checkSync(t, err)
			_, err = laptop.repos.Library.UpdateDemo(ctx, b.DemoID, library.DemoPatch{Title: &title})
			checkSync(t, err)
			pc.join(t, login)
			_, err = laptop.client.Connect(ctx, login)
			checkSync(t, err)
			err = laptop.client.Sync(ctx)
			if remote != "" {
				if !errors.Is(err, store.ErrSyncConflict) {
					t.Fatalf("expected conflicting titles, got %v", err)
				}
				d, err := laptop.repos.Library.GetDemo(ctx, b.DemoID)
				checkSync(t, err)
				if d.Title != title || laptop.client.Status(ctx).Pending == 0 {
					t.Fatal("conflict lost the local title")
				}
				return
			}
			checkSync(t, err)
			checkSync(t, pc.client.Sync(ctx))
			for _, d := range []*device{pc, laptop} {
				demo, err := d.repos.Library.GetDemo(ctx, a.DemoID)
				checkSync(t, err)
				if demo.Title != title || d.client.Status(ctx).Pending != 0 {
					t.Fatalf("adopted title = %q", demo.Title)
				}
			}
		})
	}
}

func TestSyncFreshDeviceReceivesAParentLoggedAfterItsChild(t *testing.T) {
	ctx := t.Context()
	login := syncLogin(t)
	pc := newDevice(t, "PC")
	m := pc.addMatch(t, strings.Repeat("ef", 32))
	const count = 510
	for i := range count {
		n := library.Annotation{MatchID: m.ID, Round: 1, Tick: 100 + i, Text: "note"}
		checkSync(t, pc.repos.Library.CreateAnnotation(ctx, &n))
	}
	pc.join(t, login)
	team := library.Team{Name: "Late team"}
	checkSync(t, pc.repos.Library.CreateTeam(ctx, &team))
	if _, err := pc.repos.DB().ExecContext(ctx, `UPDATE library_match_teams SET team_id = ? WHERE match_id = ?`, team.ID.String(), m.ID.String()); err != nil {
		t.Fatal(err)
	}
	checkSync(t, pc.client.Sync(ctx))
	fresh := newDevice(t, "Fresh")
	fresh.join(t, login)
	if got := len(fresh.notes(t, m.ID.String())); got != count {
		t.Fatalf("fresh device has %d of %d notes", got, count)
	}
	var linked int
	checkSync(t, fresh.repos.DB().QueryRowContext(ctx, `SELECT COUNT(*) FROM library_match_teams WHERE team_id = ?`, team.ID.String()).Scan(&linked))
	if linked == 0 {
		t.Fatal("the match lost its team")
	}
}

func TestSyncOfflineTeamDeleteDoesNotPauseOnAnOptionalLink(t *testing.T) {
	ctx := t.Context()
	login := syncLogin(t)
	pc, laptop := newDevice(t, "PC"), newDevice(t, "Laptop")
	m := pc.addMatch(t, strings.Repeat("ce", 32))
	team := library.Team{Name: "Old team"}
	checkSync(t, pc.repos.Library.CreateTeam(ctx, &team))
	pc.join(t, login)
	laptop.join(t, login)
	if _, err := laptop.repos.DB().ExecContext(ctx, `UPDATE library_match_teams SET team_id = ? WHERE match_id = ?`, team.ID.String(), m.ID.String()); err != nil {
		t.Fatal(err)
	}
	checkSync(t, laptop.client.Sync(ctx))
	if _, err := pc.repos.DB().ExecContext(ctx, `DELETE FROM library_teams WHERE id = ?`, team.ID.String()); err != nil {
		t.Fatal(err)
	}
	checkSync(t, pc.client.Sync(ctx))
	if st := pc.client.Status(ctx); st.Pending != 0 || st.LastError != "" {
		t.Fatalf("sync paused on an optional link: %+v", st)
	}
}
