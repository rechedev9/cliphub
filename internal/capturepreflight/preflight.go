package capturepreflight

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/rechedev9/cliphub/internal/capturetools"
	"github.com/rechedev9/cliphub/internal/mapgeo"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/winproc"
)

const (
	DefaultMinDiskHeadroom = uint64(2 << 30)
	defaultEncoderWait     = 1500 * time.Millisecond
	encoderProbeTimeout    = 5 * time.Second
)

type Status string

const (
	StatusReady   Status = "ready"
	StatusWarning Status = "warning"
	StatusBlocked Status = "blocked"
)

type Severity string

const (
	SeverityBlocker Severity = "blocker"
	SeverityWarning Severity = "warning"
)

type Finding struct {
	Code     string   `json:"code"`
	Severity Severity `json:"severity"`
	Title    string   `json:"title"`
	Message  string   `json:"message"`
}

type CS2BuildInfo struct {
	BuildID        string `json:"build_id,omitempty"`
	ClientVersion  string `json:"client_version,omitempty"`
	PatchVersion   string `json:"patch_version,omitempty"`
	SourceRevision string `json:"source_revision,omitempty"`
	VersionDate    string `json:"version_date,omitempty"`
}

func (b CS2BuildInfo) hasAny() bool {
	return b.BuildID != "" || b.ClientVersion != "" || b.PatchVersion != "" || b.SourceRevision != ""
}

func (b CS2BuildInfo) equals(other CS2BuildInfo) bool {
	if b.BuildID != "" && other.BuildID != "" && b.BuildID != other.BuildID {
		return false
	}
	if b.ClientVersion != "" && other.ClientVersion != "" && b.ClientVersion != other.ClientVersion {
		return false
	}
	if b.PatchVersion != "" && other.PatchVersion != "" && b.PatchVersion != other.PatchVersion {
		return false
	}
	if b.SourceRevision != "" && other.SourceRevision != "" && b.SourceRevision != other.SourceRevision {
		return false
	}
	return true
}

type CS2Check struct {
	Configured       bool         `json:"configured"`
	Accessible       bool         `json:"accessible"`
	Running          bool         `json:"running"`
	UpdatedSinceBoot bool         `json:"updated_since_boot"`
	InstalledBuild   CS2BuildInfo `json:"installed_build,omitempty"`
	BootBuild        CS2BuildInfo `json:"boot_build,omitempty"`
}

type SteamCheck struct {
	Supported bool `json:"supported"`
	Running   bool `json:"running"`
}

type HLAECheck struct {
	Configured     bool   `json:"configured"`
	Accessible     bool   `json:"accessible"`
	HookDLLPresent bool   `json:"hook_dll_present"`
	Version        string `json:"version,omitempty"`
	FileSizeBytes  int64  `json:"file_size_bytes,omitempty"`
	HookSizeBytes  int64  `json:"hook_size_bytes,omitempty"`
}

type EncoderCheck struct {
	Ready               bool   `json:"ready"`
	Probing             bool   `json:"probing,omitempty"`
	SelectedEncoder     string `json:"selected_encoder,omitempty"`
	HardwareAccelerated bool   `json:"hardware_accelerated"`
	FFmpegAvailable     bool   `json:"ffmpeg_available"`
	Detail              string `json:"detail,omitempty"`
}

type DiskCheck struct {
	Known         bool   `json:"known"`
	FreeBytes     uint64 `json:"free_bytes,omitempty"`
	RequiredBytes uint64 `json:"required_bytes"`
	Low           bool   `json:"low"`
}

type DemoCompatibilityCheck struct {
	JobID            string `json:"job_id"`
	Checked          bool   `json:"checked"`
	Mismatch         bool   `json:"mismatch"`
	DemoCS2Build     int    `json:"demo_cs2_build,omitempty"`
	DemoPatchVersion int    `json:"demo_patch_version,omitempty"`
	InstalledPatch   string `json:"installed_patch_version,omitempty"`
	InstalledClient  string `json:"installed_client_version,omitempty"`
	InstalledBuildID string `json:"installed_build_id,omitempty"`
}

type Report struct {
	Status            Status                  `json:"status"`
	CanLaunchCapture  bool                    `json:"can_launch_capture"`
	CheckedAt         time.Time               `json:"checked_at"`
	CS2               CS2Check                `json:"cs2"`
	Steam             SteamCheck              `json:"steam"`
	HLAE              HLAECheck               `json:"hlae"`
	Encoder           EncoderCheck            `json:"encoder"`
	Disk              DiskCheck               `json:"disk"`
	DemoCompatibility *DemoCompatibilityCheck `json:"demo_compatibility,omitempty"`
	Findings          []Finding               `json:"findings"`
}

type Config struct {
	RecorderPath     string
	HLAEPath         string
	CS2Path          string
	FFmpegPath       string
	RecordEnabled    bool
	DiskFree         func() (uint64, error)
	ProcessRunning   func(string) (bool, error)
	CheckExecutable  func(string) bool
	ProbeEncoder     func(context.Context, string, string) EncoderCheck
	ResolveFFmpeg    func(string, string) string
	IsWindows        func() bool
	Now              func() time.Time
	EncoderWaitLimit time.Duration
	MinDiskHeadroom  uint64
}

type CheckRequest struct {
	JobID                string
	DemoCS2Build         int
	DemoPatchVersion     int
	EstimatedNeededBytes uint64
}

type Checker struct {
	cfg       Config
	bootBuild CS2BuildInfo

	encMu     sync.Mutex
	encKey    string
	encProbed bool
	encInFly  bool
	encDone   chan struct{}
	encResult EncoderCheck
}

func NewChecker(cfg Config) *Checker {
	if cfg.ProcessRunning == nil {
		cfg.ProcessRunning = winproc.Running
	}
	if cfg.CheckExecutable == nil {
		cfg.CheckExecutable = defaultExecutable
	}
	if cfg.ResolveFFmpeg == nil {
		cfg.ResolveFFmpeg = recording.HLAEStreamFFmpeg
	}
	if cfg.IsWindows == nil {
		cfg.IsWindows = func() bool { return runtime.GOOS == "windows" }
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.EncoderWaitLimit <= 0 {
		cfg.EncoderWaitLimit = defaultEncoderWait
	}
	if cfg.MinDiskHeadroom == 0 {
		cfg.MinDiskHeadroom = DefaultMinDiskHeadroom
	}
	c := &Checker{cfg: cfg}
	if cfg.ProbeEncoder == nil {
		c.cfg.ProbeEncoder = c.defaultProbeEncoder
	}
	if cfg.CS2Path != "" && c.cfg.CheckExecutable(cfg.CS2Path) {
		c.bootBuild = readInstalledCS2Build(cfg.CS2Path)
	}
	return c
}

func (c *Checker) Check(ctx context.Context, req CheckRequest) Report {
	findings := make([]Finding, 0, 8)
	recorderOK := c.cfg.RecordEnabled && c.cfg.CheckExecutable(c.cfg.RecorderPath)
	if !recorderOK {
		findings = append(findings, Finding{
			Code:     "recorder_unavailable",
			Severity: SeverityBlocker,
			Title:    "Grabador de captura no disponible",
			Message:  "El grabador local de Studio no está disponible o la captura quedó desactivada al iniciar.",
		})
	}

	cs2 := c.checkCS2(&findings)
	steam := c.checkSteam(&findings)
	hlae := c.checkHLAE(&findings)
	encoder := c.checkEncoder(ctx, hlae.Accessible, &findings)
	disk := c.checkDisk(req.EstimatedNeededBytes, &findings)

	var demoCompat *DemoCompatibilityCheck
	if req.JobID != "" {
		compat := checkDemoCompatibility(req.JobID, req.DemoCS2Build, req.DemoPatchVersion, cs2.InstalledBuild, &findings)
		demoCompat = &compat
	}

	status := StatusReady
	canLaunch := true
	for _, f := range findings {
		if f.Severity == SeverityBlocker {
			status = StatusBlocked
			canLaunch = false
			break
		}
		if f.Severity == SeverityWarning {
			status = StatusWarning
		}
	}

	return Report{
		Status:            status,
		CanLaunchCapture:  canLaunch,
		CheckedAt:         c.cfg.Now().UTC(),
		CS2:               cs2,
		Steam:             steam,
		HLAE:              hlae,
		Encoder:           encoder,
		Disk:              disk,
		DemoCompatibility: demoCompat,
		Findings:          findings,
	}
}

func (c *Checker) checkCS2(findings *[]Finding) CS2Check {
	cs2 := CS2Check{
		Configured: c.cfg.CS2Path != "",
		Accessible: c.cfg.CheckExecutable(c.cfg.CS2Path),
		BootBuild:  c.bootBuild,
	}
	if !cs2.Accessible {
		*findings = append(*findings, Finding{
			Code:     "cs2_missing",
			Severity: SeverityBlocker,
			Title:    "No se encontró CS2",
			Message:  "Instala Counter-Strike 2 desde Steam en este PC o configura ZV_CS2_PATH.",
		})
		return cs2
	}

	cs2.InstalledBuild = readInstalledCS2Build(c.cfg.CS2Path)
	if c.bootBuild.hasAny() && cs2.InstalledBuild.hasAny() && !c.bootBuild.equals(cs2.InstalledBuild) {
		cs2.UpdatedSinceBoot = true
		*findings = append(*findings, Finding{
			Code:     "cs2_updated_since_boot",
			Severity: SeverityWarning,
			Title:    "CS2 se actualizó desde que abriste Studio",
			Message:  "Reinicia SocialPro Studio antes de grabar para actualizar HLAE y validar la compatibilidad con esta versión de CS2.",
		})
	}

	if running, err := c.cfg.ProcessRunning("cs2.exe"); err == nil && running {
		cs2.Running = true
		*findings = append(*findings, Finding{
			Code:     "cs2_running",
			Severity: SeverityBlocker,
			Title:    "Cierra CS2 antes de grabar",
			Message:  "cs2.exe ya está abierto en este PC. Ciérralo para que Studio pueda lanzar la captura con HLAE.",
		})
	}
	return cs2
}

func (c *Checker) checkSteam(findings *[]Finding) SteamCheck {
	if !c.cfg.IsWindows() {
		return SteamCheck{Supported: false, Running: false}
	}
	running, err := c.cfg.ProcessRunning("steam.exe")
	if err != nil {
		return SteamCheck{Supported: true, Running: true}
	}
	if !running {
		*findings = append(*findings, Finding{
			Code:     "steam_not_running",
			Severity: SeverityBlocker,
			Title:    "Steam no está abierto",
			Message:  "Abre Steam e inicia sesión en este PC antes de lanzar la captura de CS2.",
		})
	}
	return SteamCheck{Supported: true, Running: running}
}

func (c *Checker) checkHLAE(findings *[]Finding) HLAECheck {
	hlae := HLAECheck{
		Configured: c.cfg.HLAEPath != "",
		Accessible: c.cfg.CheckExecutable(c.cfg.HLAEPath),
	}
	if !hlae.Accessible {
		*findings = append(*findings, Finding{
			Code:     "hlae_missing",
			Severity: SeverityBlocker,
			Title:    "No se encontró HLAE",
			Message:  "Falta HLAE.exe para capturar CS2. Reinicia Studio para prepararlo o revisa ZV_HLAE_PATH.",
		})
		return hlae
	}

	if info, err := os.Stat(c.cfg.HLAEPath); err == nil {
		hlae.FileSizeBytes = info.Size()
	}
	hlae.Version = readHLAEVersion(c.cfg.HLAEPath)
	hookPath, hookInfo := locateHookDLL(c.cfg.HLAEPath)
	if hookPath != "" {
		hlae.HookDLLPresent = true
		hlae.HookSizeBytes = hookInfo.Size()
	} else {
		*findings = append(*findings, Finding{
			Code:     "hlae_hook_missing",
			Severity: SeverityBlocker,
			Title:    "Falta AfxHookSource2.dll",
			Message:  "No se encontró AfxHookSource2.dll junto a HLAE.exe ni en x64. Reinicia Studio para reparar HLAE.",
		})
	}
	return hlae
}

func (c *Checker) checkEncoder(ctx context.Context, hlaeAccessible bool, findings *[]Finding) EncoderCheck {
	if !hlaeAccessible {
		return EncoderCheck{
			Ready:           false,
			FFmpegAvailable: false,
			Detail:          "HLAE no está disponible",
		}
	}
	ffmpegPath := c.cfg.ResolveFFmpeg(c.cfg.HLAEPath, c.cfg.FFmpegPath)
	if !c.cfg.CheckExecutable(ffmpegPath) {
		*findings = append(*findings, Finding{
			Code:     "encoder_ffmpeg_missing",
			Severity: SeverityBlocker,
			Title:    "No se encontró FFmpeg para la captura",
			Message:  "Falta el ejecutable de FFmpeg que usa HLAE para codificar la captura.",
		})
		return EncoderCheck{
			Ready:           false,
			FFmpegAvailable: false,
			Detail:          "No se encontró FFmpeg para HLAE",
		}
	}

	key := c.cfg.HLAEPath + "|" + ffmpegPath

	c.encMu.Lock()
	if c.encProbed && c.encKey == key && c.encResult.FFmpegAvailable {
		cached := c.encResult
		c.encMu.Unlock()
		return cached
	}
	if c.encKey != key {
		c.encProbed = false
		c.encInFly = false
		c.encKey = key
	}
	if !c.encInFly {
		c.encInFly = true
		done := make(chan struct{})
		c.encDone = done
		go func(probeKey, hlaeExe, ffExe string, ch chan struct{}) {
			probeCtx, cancel := context.WithTimeout(context.Background(), encoderProbeTimeout)
			defer cancel()
			res := c.cfg.ProbeEncoder(probeCtx, hlaeExe, ffExe)
			c.encMu.Lock()
			if c.encKey == probeKey {
				c.encResult = res
				c.encProbed = true
				c.encInFly = false
			}
			c.encMu.Unlock()
			close(ch)
		}(key, c.cfg.HLAEPath, c.cfg.FFmpegPath, done)
	}
	done := c.encDone
	c.encMu.Unlock()

	waitTimer := time.NewTimer(c.cfg.EncoderWaitLimit)
	defer waitTimer.Stop()

	select {
	case <-done:
		c.encMu.Lock()
		res := c.encResult
		c.encMu.Unlock()
		if !res.Ready {
			*findings = append(*findings, Finding{
				Code:     "encoder_unavailable",
				Severity: SeverityBlocker,
				Title:    "Codificador de captura no disponible",
				Message:  res.Detail,
			})
		}
		return res
	case <-waitTimer.C:
		return EncoderCheck{
			Ready:           true,
			Probing:         true,
			SelectedEncoder: recording.EncoderLibx264,
			FFmpegAvailable: true,
			Detail:          "Comprobando aceleración por hardware en segundo plano.",
		}
	case <-ctx.Done():
		return EncoderCheck{
			Ready:           true,
			Probing:         true,
			SelectedEncoder: recording.EncoderLibx264,
			FFmpegAvailable: true,
		}
	}
}

func (c *Checker) defaultProbeEncoder(ctx context.Context, hlaePath, ffmpegPath string) EncoderCheck {
	resolved := c.cfg.ResolveFFmpeg(hlaePath, ffmpegPath)
	if !c.cfg.CheckExecutable(resolved) {
		return EncoderCheck{
			Ready:           false,
			FFmpegAvailable: false,
			Detail:          "No se encontró FFmpeg para HLAE",
		}
	}
	if err := recording.CheckEncoderUsableContext(ctx, resolved, recording.EncoderNVENC); err == nil {
		return EncoderCheck{
			Ready:               true,
			SelectedEncoder:     recording.EncoderNVENC,
			HardwareAccelerated: true,
			FFmpegAvailable:     true,
		}
	} else if ctx.Err() != nil {
		return EncoderCheck{
			Ready:           true,
			Probing:         true,
			SelectedEncoder: recording.EncoderLibx264,
			FFmpegAvailable: true,
		}
	} else {
		if err := probeLibx264Runnable(ctx, resolved); err != nil {
			return EncoderCheck{
				Ready:           false,
				FFmpegAvailable: false,
				Detail:          "FFmpeg no responde al comprobar los codificadores.",
			}
		}
		return EncoderCheck{
			Ready:               true,
			SelectedEncoder:     recording.EncoderLibx264,
			HardwareAccelerated: false,
			FFmpegAvailable:     true,
		}
	}
}

func probeLibx264Runnable(ctx context.Context, ffmpegPath string) error {
	return exec.CommandContext(ctx, ffmpegPath, "-hide_banner", "-version").Run()
}

func (c *Checker) checkDisk(estimatedNeeded uint64, findings *[]Finding) DiskCheck {
	required := max(c.cfg.MinDiskHeadroom, estimatedNeeded)
	if c.cfg.DiskFree == nil {
		return DiskCheck{Known: false, RequiredBytes: required}
	}
	free, err := c.cfg.DiskFree()
	if err != nil {
		return DiskCheck{Known: false, RequiredBytes: required}
	}
	low := free < required
	if low {
		*findings = append(*findings, Finding{
			Code:     "low_disk_space",
			Severity: SeverityWarning,
			Title:    "Poco espacio libre en disco",
			Message:  fmt.Sprintf("Quedan %s libres y se recomiendan al menos %s para capturar y renderizar.", formatGigabytes(free), formatGigabytes(required)),
		})
	}
	return DiskCheck{
		Known:         true,
		FreeBytes:     free,
		RequiredBytes: required,
		Low:           low,
	}
}

func checkDemoCompatibility(jobID string, demoCS2Build, demoPatchVersion int, installed CS2BuildInfo, findings *[]Finding) DemoCompatibilityCheck {
	out := DemoCompatibilityCheck{
		JobID:            jobID,
		DemoCS2Build:     demoCS2Build,
		DemoPatchVersion: demoPatchVersion,
		InstalledPatch:   installed.PatchVersion,
		InstalledClient:  installed.ClientVersion,
		InstalledBuildID: installed.BuildID,
	}
	checked, mismatch := CompareDemoToInstalledCS2(demoCS2Build, demoPatchVersion, installed)
	out.Checked = checked
	out.Mismatch = mismatch
	if mismatch {
		*findings = append(*findings, Finding{
			Code:     "cs2_build_mismatch",
			Severity: SeverityWarning,
			Title:    "La demo es de otra versión de CS2",
			Message:  buildMismatchMessage(demoCS2Build, demoPatchVersion, installed),
		})
	}
	return out
}

func CompareDemoToInstalledCS2(demoCS2Build, demoPatchVersion int, installed CS2BuildInfo) (checked, mismatch bool) {
	installedPatchCode := parsePatchVersionCode(installed.PatchVersion)
	if demoPatchVersion >= 1000 && installedPatchCode >= 1000 {
		return true, demoPatchVersion != installedPatchCode
	}
	installedClient, clientErr := strconv.Atoi(installed.ClientVersion)
	if demoCS2Build >= 1_000_000 && demoCS2Build < 10_000_000 && clientErr == nil && installedClient >= 1_000_000 && installedClient < 10_000_000 {
		return true, demoCS2Build != installedClient
	}
	installedRev, revErr := strconv.Atoi(installed.SourceRevision)
	if demoCS2Build >= 10_000_000 && revErr == nil && installedRev >= 10_000_000 {
		return true, demoCS2Build != installedRev
	}
	return false, false
}

func buildMismatchMessage(demoCS2Build, demoPatchVersion int, installed CS2BuildInfo) string {
	demoLabel := ""
	if demoPatchVersion >= 1000 {
		demoLabel = fmt.Sprintf("parche %d", demoPatchVersion)
	} else if demoCS2Build > 0 {
		demoLabel = fmt.Sprintf("build %d", demoCS2Build)
	}
	installedLabel := installed.PatchVersion
	if installedLabel == "" {
		installedLabel = installed.ClientVersion
	}
	if installedLabel == "" {
		installedLabel = installed.BuildID
	}
	if demoLabel != "" && installedLabel != "" {
		return fmt.Sprintf("Esta demo se grabó en una versión distinta de CS2 (%s) a la instalada (%s). La captura puede variar o fallar al reproducirse, pero puedes lanzarla igualmente.", demoLabel, installedLabel)
	}
	return "Esta demo se grabó en una versión distinta de CS2 a la instalada en este PC. La captura puede variar o fallar al reproducirse, pero puedes lanzarla igualmente."
}

func parsePatchVersionCode(raw string) int {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 0
	}
	parts := strings.Split(trimmed, ".")
	if len(parts) < 3 {
		return 0
	}
	var joined strings.Builder
	for _, part := range parts {
		if part == "" {
			return 0
		}
		for _, r := range part {
			if r < '0' || r > '9' {
				return 0
			}
		}
		joined.WriteString(part)
	}
	code, err := strconv.Atoi(joined.String())
	if err != nil {
		return 0
	}
	return code
}

func readInstalledCS2Build(cs2Exe string) CS2BuildInfo {
	var info CS2BuildInfo
	if cs2Exe == "" {
		return info
	}
	if data, err := os.ReadFile(filepath.Join(mapgeo.CSGODir(cs2Exe), "steam.inf")); err == nil {
		for _, line := range strings.Split(string(data), "\n") {
			key, value, ok := strings.Cut(strings.TrimSpace(line), "=")
			if !ok {
				continue
			}
			key = strings.TrimSpace(key)
			value = strings.TrimSpace(value)
			switch key {
			case "ClientVersion":
				info.ClientVersion = value
			case "PatchVersion":
				info.PatchVersion = value
			case "SourceRevision":
				info.SourceRevision = value
			case "VersionDate":
				info.VersionDate = value
			}
		}
	}
	if steamapps := findSteamAppsDir(cs2Exe); steamapps != "" {
		if data, err := os.ReadFile(filepath.Join(steamapps, "appmanifest_730.acf")); err == nil {
			info.BuildID = parseACFBuildID(string(data))
		}
	}
	return info
}

func findSteamAppsDir(cs2Exe string) string {
	dir := filepath.Dir(cs2Exe)
	for {
		parent := filepath.Dir(dir)
		if parent == dir {
			return ""
		}
		if strings.EqualFold(filepath.Base(dir), "steamapps") {
			return dir
		}
		dir = parent
	}
}

func parseACFBuildID(content string) string {
	for _, line := range strings.Split(content, "\n") {
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(strings.ToLower(trimmed), `"buildid"`) {
			continue
		}
		rest := strings.TrimSpace(trimmed[len(`"buildid"`):])
		if len(rest) < 2 || rest[0] != '"' {
			continue
		}
		rest = rest[1:]
		if end := strings.IndexByte(rest, '"'); end >= 0 {
			return strings.TrimSpace(rest[:end])
		}
	}
	return ""
}

func locateHookDLL(hlaeExe string) (string, os.FileInfo) {
	dir := filepath.Dir(hlaeExe)
	for _, candidate := range []string{
		filepath.Join(dir, "AfxHookSource2.dll"),
		filepath.Join(dir, "x64", "AfxHookSource2.dll"),
	} {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate, info
		}
	}
	return "", nil
}

func readHLAEVersion(hlaeExe string) string {
	dir := filepath.Dir(hlaeExe)
	if data, err := os.ReadFile(filepath.Join(dir, ".cliphub-install.json")); err == nil {
		var marker struct {
			Version string `json:"version"`
		}
		if json.Unmarshal(data, &marker) == nil && strings.TrimSpace(marker.Version) != "" {
			return strings.TrimSpace(marker.Version)
		}
	}
	folder := filepath.Base(dir)
	const prefix = "HLAE-"
	if len(folder) > len(prefix) && strings.EqualFold(folder[:len(prefix)], prefix) {
		return strings.TrimSpace(folder[len(prefix):])
	}
	grandparent := filepath.Base(filepath.Dir(dir))
	if strings.EqualFold(grandparent, "hlae") && isVersionString(folder) {
		return folder
	}
	return ""
}

func isVersionString(raw string) bool {
	if raw == "" {
		return false
	}
	hasDigit := false
	for _, r := range raw {
		if r >= '0' && r <= '9' {
			hasDigit = true
			continue
		}
		if r == '.' || r == '-' || (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') {
			continue
		}
		return false
	}
	return hasDigit
}

func defaultExecutable(path string) bool {
	if path == "" {
		return false
	}
	resolved, err := exec.LookPath(path)
	return err == nil && capturetools.ExecutableFile(resolved)
}

func formatGigabytes(bytes uint64) string {
	gb := float64(bytes) / float64(1<<30)
	return fmt.Sprintf("%.1f GB", gb)
}
