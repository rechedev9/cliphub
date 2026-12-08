package capturepreflight

import (
	"context"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

type preflightFixture struct {
	root       string
	recorder   string
	hlae       string
	cs2        string
	ffmpeg     string
	steamInf   string
	manifest   string
}

func setupPreflightFixture(t *testing.T) preflightFixture {
	t.Helper()
	root := t.TempDir()
	recorder := filepath.Join(root, "bin", "zv-recorder.exe")
	hlaeDir := filepath.Join(root, "tools", "hlae", "2.193.2")
	hlae := filepath.Join(hlaeDir, "HLAE.exe")
	hook := filepath.Join(hlaeDir, "x64", "AfxHookSource2.dll")
	ffmpeg := filepath.Join(hlaeDir, "ffmpeg", "bin", "ffmpeg.exe")
	steamapps := filepath.Join(root, "SteamLibrary", "steamapps")
	cs2 := filepath.Join(steamapps, "common", "Counter-Strike Global Offensive", "game", "bin", "win64", "cs2.exe")
	steamInf := filepath.Join(steamapps, "common", "Counter-Strike Global Offensive", "game", "csgo", "steam.inf")
	manifest := filepath.Join(steamapps, "appmanifest_730.acf")

	for _, file := range []string{recorder, hlae, hook, ffmpeg, cs2} {
		if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte("exe"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(hlaeDir, ".cliphub-install.json"), []byte(`{"version":"2.193.2"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(steamInf), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(steamInf, []byte("ClientVersion=2000938\r\nPatchVersion=1.41.9.3\r\nSourceRevision=11181008\r\nVersionDate=Oct 28 2026\r\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(manifest, []byte("\"AppState\"\n{\n\t\"appid\"\t\t\"730\"\n\t\"buildid\"\t\t\"25815307\"\n}\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	return preflightFixture{
		root:     root,
		recorder: recorder,
		hlae:     hlae,
		cs2:      cs2,
		ffmpeg:   ffmpeg,
		steamInf: steamInf,
		manifest: manifest,
	}
}

func TestCheckerReadyAllGreen(t *testing.T) {
	f := setupPreflightFixture(t)
	var probes atomic.Int32
	checker := NewChecker(Config{
		RecorderPath:    f.recorder,
		HLAEPath:        f.hlae,
		CS2Path:         f.cs2,
		FFmpegPath:      f.ffmpeg,
		RecordEnabled:   true,
		IsWindows:       func() bool { return true },
		CheckExecutable: func(p string) bool { _, err := os.Stat(p); return err == nil },
		ProcessRunning: func(image string) (bool, error) {
			return image == "steam.exe", nil
		},
		DiskFree: func() (uint64, error) { return 20 << 30, nil },
		ProbeEncoder: func(_ context.Context, _, _ string) EncoderCheck {
			probes.Add(1)
			return EncoderCheck{
				Ready:               true,
				SelectedEncoder:     "nvenc-h264",
				HardwareAccelerated: true,
				FFmpegAvailable:     true,
			}
		},
	})

	report := checker.Check(context.Background(), CheckRequest{})
	if report.Status != StatusReady || !report.CanLaunchCapture {
		t.Fatalf("report = %+v, want ready and launchable", report)
	}
	if len(report.Findings) != 0 {
		t.Fatalf("findings = %+v, want empty", report.Findings)
	}
	if report.CS2.InstalledBuild.BuildID != "25815307" || report.CS2.InstalledBuild.PatchVersion != "1.41.9.3" {
		t.Fatalf("installed build = %+v", report.CS2.InstalledBuild)
	}
	if report.HLAE.Version != "2.193.2" || !report.HLAE.HookDLLPresent {
		t.Fatalf("hlae = %+v", report.HLAE)
	}
	if !report.Steam.Running || !report.Steam.Supported {
		t.Fatalf("steam = %+v", report.Steam)
	}

	_ = checker.Check(context.Background(), CheckRequest{})
	if got := probes.Load(); got != 1 {
		t.Fatalf("encoder probe count = %d, want 1 (cached)", got)
	}
}

func TestCheckerBlockersCS2RunningSteamClosedMissingHook(t *testing.T) {
	f := setupPreflightFixture(t)
	if err := os.Remove(filepath.Join(filepath.Dir(f.hlae), "x64", "AfxHookSource2.dll")); err != nil {
		t.Fatal(err)
	}
	checker := NewChecker(Config{
		RecorderPath:    f.recorder,
		HLAEPath:        f.hlae,
		CS2Path:         f.cs2,
		FFmpegPath:      f.ffmpeg,
		RecordEnabled:   true,
		IsWindows:       func() bool { return true },
		CheckExecutable: func(p string) bool { _, err := os.Stat(p); return err == nil },
		ProcessRunning: func(image string) (bool, error) {
			return image == "cs2.exe", nil
		},
		DiskFree: func() (uint64, error) { return 20 << 30, nil },
		ProbeEncoder: func(_ context.Context, _, _ string) EncoderCheck {
			return EncoderCheck{Ready: true, SelectedEncoder: "libx264", FFmpegAvailable: true}
		},
	})

	report := checker.Check(context.Background(), CheckRequest{})
	if report.Status != StatusBlocked || report.CanLaunchCapture {
		t.Fatalf("report = %+v, want blocked", report)
	}
	codes := map[string]bool{}
	for _, item := range report.Findings {
		codes[item.Code] = true
	}
	for _, want := range []string{"cs2_running", "steam_not_running", "hlae_hook_missing"} {
		if !codes[want] {
			t.Fatalf("missing finding %q in %+v", want, report.Findings)
		}
	}
}

func TestCheckerDetectsCS2UpdatedSinceBoot(t *testing.T) {
	f := setupPreflightFixture(t)
	checker := NewChecker(Config{
		RecorderPath:    f.recorder,
		HLAEPath:        f.hlae,
		CS2Path:         f.cs2,
		FFmpegPath:      f.ffmpeg,
		RecordEnabled:   true,
		IsWindows:       func() bool { return true },
		CheckExecutable: func(p string) bool { _, err := os.Stat(p); return err == nil },
		ProcessRunning:  func(image string) (bool, error) { return image == "steam.exe", nil },
		DiskFree:        func() (uint64, error) { return 20 << 30, nil },
		ProbeEncoder: func(_ context.Context, _, _ string) EncoderCheck {
			return EncoderCheck{Ready: true, SelectedEncoder: "libx264", FFmpegAvailable: true}
		},
	})

	if err := os.WriteFile(f.steamInf, []byte("ClientVersion=2000945\r\nPatchVersion=1.41.9.4\r\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(f.manifest, []byte("\"AppState\"\n{\n\t\"buildid\"\t\t\"25899999\"\n}\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	report := checker.Check(context.Background(), CheckRequest{})
	if !report.CS2.UpdatedSinceBoot {
		t.Fatalf("CS2.UpdatedSinceBoot = false, want true")
	}
	if report.Status != StatusWarning {
		t.Fatalf("status = %q, want warning", report.Status)
	}
}

func TestCheckerNonBlockingSlowEncoderProbeAndLowDisk(t *testing.T) {
	f := setupPreflightFixture(t)
	release := make(chan struct{})
	checker := NewChecker(Config{
		RecorderPath:     f.recorder,
		HLAEPath:         f.hlae,
		CS2Path:          f.cs2,
		FFmpegPath:       f.ffmpeg,
		RecordEnabled:    true,
		EncoderWaitLimit: 15 * time.Millisecond,
		IsWindows:        func() bool { return false },
		CheckExecutable:  func(p string) bool { _, err := os.Stat(p); return err == nil },
		ProcessRunning:   func(string) (bool, error) { return false, nil },
		DiskFree:         func() (uint64, error) { return 500 << 20, nil },
		ProbeEncoder: func(_ context.Context, _, _ string) EncoderCheck {
			<-release
			return EncoderCheck{Ready: true, SelectedEncoder: "nvenc-h264", HardwareAccelerated: true, FFmpegAvailable: true}
		},
	})

	start := time.Now()
	report := checker.Check(context.Background(), CheckRequest{})
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Fatalf("Check blocked for %v, want fast return", elapsed)
	}
	if !report.Encoder.Probing || !report.Encoder.Ready {
		t.Fatalf("encoder = %+v, want probing=true and ready=true", report.Encoder)
	}
	if !report.Disk.Low || !report.CanLaunchCapture {
		t.Fatalf("disk = %+v, canLaunch=%v; low disk should warn without blocking", report.Disk, report.CanLaunchCapture)
	}

	close(release)
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		next := checker.Check(context.Background(), CheckRequest{})
		if !next.Encoder.Probing && next.Encoder.SelectedEncoder == "nvenc-h264" {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("background encoder probe never populated cache")
}

func TestCheckerDemoBuildMismatchIsNonBlockingWarning(t *testing.T) {
	f := setupPreflightFixture(t)
	checker := NewChecker(Config{
		RecorderPath:    f.recorder,
		HLAEPath:        f.hlae,
		CS2Path:         f.cs2,
		FFmpegPath:      f.ffmpeg,
		RecordEnabled:   true,
		IsWindows:       func() bool { return true },
		CheckExecutable: func(p string) bool { _, err := os.Stat(p); return err == nil },
		ProcessRunning:  func(image string) (bool, error) { return image == "steam.exe", nil },
		DiskFree:        func() (uint64, error) { return 20 << 30, nil },
		ProbeEncoder: func(_ context.Context, _, _ string) EncoderCheck {
			return EncoderCheck{Ready: true, SelectedEncoder: "libx264", FFmpegAvailable: true}
		},
	})

	matchReport := checker.Check(context.Background(), CheckRequest{
		JobID:            "11111111-1111-1111-1111-111111111111",
		DemoCS2Build:     10556,
		DemoPatchVersion: 14193,
	})
	if matchReport.Status != StatusReady || matchReport.DemoCompatibility == nil || matchReport.DemoCompatibility.Mismatch || !matchReport.DemoCompatibility.Checked {
		t.Fatalf("matching patch report = %+v, want checked=true mismatch=false", matchReport)
	}

	mismatchReport := checker.Check(context.Background(), CheckRequest{
		JobID:            "11111111-1111-1111-1111-111111111111",
		DemoCS2Build:     10500,
		DemoPatchVersion: 14182,
	})
	if mismatchReport.Status != StatusWarning || !mismatchReport.CanLaunchCapture {
		t.Fatalf("mismatch report = %+v, want warning and non-blocking", mismatchReport)
	}
	if mismatchReport.DemoCompatibility == nil || !mismatchReport.DemoCompatibility.Mismatch {
		t.Fatalf("demo_compatibility = %+v, want mismatch=true", mismatchReport.DemoCompatibility)
	}
	if len(mismatchReport.Findings) != 1 || mismatchReport.Findings[0].Code != "cs2_build_mismatch" || mismatchReport.Findings[0].Severity != SeverityWarning {
		t.Fatalf("findings = %+v, want single cs2_build_mismatch warning", mismatchReport.Findings)
	}
}
