package recording

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSteamRootFromCS2Path(t *testing.T) {
	cs2 := filepath.FromSlash("D:/SteamLibrary/steamapps/common/Counter-Strike Global Offensive/game/bin/win64/cs2.exe")
	if got, want := steamRootFromCS2Path(cs2), filepath.FromSlash("D:/SteamLibrary"); got != want {
		t.Errorf("steamRootFromCS2Path = %q, want %q", got, want)
	}
	if got := steamRootFromCS2Path(filepath.FromSlash("C:/tools/cs2.exe")); got != "" {
		t.Errorf("steamRootFromCS2Path outside steamapps = %q, want empty", got)
	}
}

func TestRecoverSettingsJournalAfterKilledCapture(t *testing.T) {
	dir := t.TempDir()
	journal := filepath.Join(t.TempDir(), "capture-settings", "journal.json")
	originals := map[string]string{
		"cs2_video.txt":                             "\"setting.fullscreen\" \"1\"",
		"cs2_machine_convars.vcfg":                  "\"spec_show_xray\" \"1\"",
		"cs2_user_convars_0_slot0.vcfg_lastclouded": "\"crosshair\" \"true\"",
	}
	for name, body := range originals {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := BeginSettingsJournal(journal, []string{dir}, nil); err != nil {
		t.Fatal(err)
	}
	for name := range originals {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("changed by the capture"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	dead := func(int) (bool, error) { return false, nil }
	if err := RecoverSettingsJournal(journal, dead); err != nil {
		t.Fatal(err)
	}
	for name, want := range originals {
		got, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil || string(got) != want {
			t.Fatalf("%s = %q (%v), want %q", name, got, err, want)
		}
	}
}

func TestRestoredJournalDoesNotBlockNewSteamAccounts(t *testing.T) {
	journal := filepath.Join(t.TempDir(), "journal.json")
	first, second := t.TempDir(), t.TempDir()
	previous, err := BeginSettingsJournal(journal, []string{first}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := previous.Restore(); err != nil {
		t.Fatal(err)
	}
	if _, err := BeginSettingsJournal(journal, []string{first, second}, nil); err != nil {
		t.Fatalf("new account after a restored journal: %v", err)
	}
}

func TestUnreadableJournalDoesNotBlockCaptures(t *testing.T) {
	journal := filepath.Join(t.TempDir(), "journal.json")
	if err := os.WriteFile(journal, []byte(`{"schema_version":`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := BeginSettingsJournal(journal, []string{t.TempDir()}, nil); err != nil {
		t.Fatalf("capture after a truncated journal: %v", err)
	}
}

func TestWaitForCS2ExitKeepsTheJournalWhileCS2Runs(t *testing.T) {
	open := func(string) (bool, error) { return true, nil }
	if err := waitForCS2Exit(0, open); err == nil {
		t.Fatal("waitForCS2Exit = nil while cs2.exe runs")
	}
}

func TestRestoreLeavesCloudCopiesAnOlderJournalDidNotSave(t *testing.T) {
	dir := t.TempDir()
	journal, err := BeginSettingsJournal(filepath.Join(t.TempDir(), "journal.json"), []string{dir}, nil)
	if err != nil {
		t.Fatal(err)
	}
	cloud := filepath.Join(dir, "cs2_user_convars_0_slot0.vcfg_lastclouded")
	if err := os.WriteFile(cloud, []byte("cloud"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := journal.Restore(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(cloud); err != nil {
		t.Fatalf("cloud copy moved away: %v", err)
	}
}
