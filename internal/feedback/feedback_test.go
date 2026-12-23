package feedback

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCleanRejectsWhatTheInboxCannotUse(t *testing.T) {
	for name, sub := range map[string]Submission{
		"unknown kind":  {Kind: "spam", Message: "hola"},
		"blank message": {Kind: KindBug, Message: " \n\x00\u202e"},
		"long message":  {Kind: KindBug, Message: strings.Repeat("ñ", MaxMessageRunes+1)},
		"long contact":  {Kind: KindBug, Message: "hola", Contact: strings.Repeat("a", MaxContactRunes+1)},
	} {
		if _, err := Clean(sub); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestCleanDropsTerminalCodesAndPrivateLogText(t *testing.T) {
	got, err := Clean(Submission{
		Kind:          KindBug,
		Message:       "  falla\x1b[31m al\r\nrenderizar\u202e ",
		Contact:       "luis\n@discord",
		StudioVersion: "5.40.0 <x>",
		SupportCode:   "nope",
		Log:           `open C:\Users\luis\demo.dem: token=abc 76561198000000001 a@b.com`,
	})
	if err != nil {
		t.Fatal(err)
	}
	if got.Message != "falla[31m al\nrenderizar" || got.Contact != "luis @discord" || got.StudioVersion != "" || got.SupportCode != "" {
		t.Fatalf("cleaned = %+v", got)
	}
	for _, private := range []string{"luis", "abc", "76561198000000001", "a@b.com"} {
		if strings.Contains(got.Log, private) {
			t.Errorf("log keeps %q: %q", private, got.Log)
		}
	}
}

func TestEncodeShortensTheLogToFitTheEdgeLimit(t *testing.T) {
	sub, err := Clean(Submission{
		Kind:    KindBug,
		Message: strings.Repeat("🙂", MaxMessageRunes),
		Log:     strings.Repeat("<a> & \"b\"\n", 4000) + "last line",
	})
	if err != nil {
		t.Fatal(err)
	}
	payload, err := Encode(sub)
	if err != nil {
		t.Fatal(err)
	}
	if len(payload) > MaxSubmitBytes || !strings.Contains(string(payload), "last line") {
		t.Fatalf("payload = %d bytes, keeps the end = %t", len(payload), strings.Contains(string(payload), "last line"))
	}
}

func TestReadDiagnosticsDropsAPathCutByTheTail(t *testing.T) {
	dir := t.TempDir()
	const code = "CH-1A2B-3C4D-5E6F-7A8B-9C0D"
	if err := os.WriteFile(filepath.Join(dir, "telemetry.json"), []byte(`{"supportCode":"`+code+`"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	rest := "\n" + strings.Repeat("ok line\n", 200) + "render failed: exit status 1\n"
	secret := `C:\Users\luis\` + strings.Repeat("x y ", logReadBytes/4)
	if err := os.WriteFile(filepath.Join(dir, "studio.log"), []byte(secret+rest), 0o600); err != nil {
		t.Fatal(err)
	}
	got, err := ReadDiagnostics(dir, "5.40.0")
	if err != nil {
		t.Fatal(err)
	}
	if got.StudioVersion != "5.40.0" || got.SupportCode != code || !strings.HasSuffix(got.Log, "render failed: exit status 1") {
		t.Fatalf("diagnostics = %q %q, log end %q", got.StudioVersion, got.SupportCode, got.Log[max(0, len(got.Log)-60):])
	}
	if strings.Contains(got.Log, "x y") {
		t.Fatal("the log keeps the end of a path that the tail cut")
	}
	empty, err := ReadDiagnostics(t.TempDir(), "")
	if err != nil || empty != (Diagnostics{}) {
		t.Fatalf("without files = %+v, %v", empty, err)
	}
}
