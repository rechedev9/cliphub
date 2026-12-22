package cinematic

const (
	RulesVersion = 4
	PreviewEnv   = "ZV_CINEMATICA_PREVIEW"

	OutputFPS  = 60
	CaptureFPS = 120
	DefaultBPM = 140.0
	MaxSeconds = 60.0

	MinSpeed     = 0.5
	MaxSpeed     = 3.0
	MinLastSpeed = 0.25
)

type Intensity string

const (
	IntensitySoft   Intensity = "suave"
	IntensityMedium Intensity = "media"
	IntensityStrong Intensity = "fuerte"
)

type Options struct {
	Round     int       `json:"round"`
	SongID    string    `json:"song_id,omitempty"`
	Intensity Intensity `json:"intensity"`
	Cards     bool      `json:"cards"`
	Counter   bool      `json:"counter"`
}

type Baja struct {
	Tick      int
	Victim    string
	ClutchVs  int
	ClutchWon bool
}

type Round struct {
	Number     int
	StartTick  int
	EndTick    int
	DeathTick  int
	OwnScore   int
	RivalScore int
	ScoreKnown bool
	Bajas      []Baja
}

type Track struct {
	DurationSeconds   float64
	BeatPeriodSeconds float64
	BeatTimesSeconds  []float64
	Onsets            []Onset
}

type Onset struct {
	TimeSeconds float64
	Strength    float64
}

type Input struct {
	DemoSHA256 string
	Map        string
	Player     string
	TickRate   int
	DemoTicks  int
	Round      Round
	Track      *Track
	Options    Options
}

type Camera string

const (
	CameraPOV         Camera = "pov"
	CameraFrontal     Camera = "frontal"
	CameraHombro      Camera = "hombro"
	CameraContraplano Camera = "contraplano"
)

type Plan struct {
	RulesVersion    int           `json:"rules_version"`
	DemoSHA256      string        `json:"demo_sha256"`
	Map             string        `json:"map"`
	Player          string        `json:"player"`
	TickRate        int           `json:"tick_rate"`
	OutputFPS       int           `json:"output_fps"`
	CaptureFPS      int           `json:"capture_fps"`
	Options         Options       `json:"options"`
	BPM             float64       `json:"bpm"`
	TotalFrames     int           `json:"total_frames"`
	DurationSeconds float64       `json:"duration_seconds"`
	Music           *Music        `json:"music,omitempty"`
	Cameras         CameraSet     `json:"cameras"`
	Capture         CaptureWindow `json:"capture"`
	Planos          []Plano       `json:"planos"`
	Accents         []Accent      `json:"accents"`
	Cards           []Card        `json:"cards"`
	Notices         []Notice      `json:"notices"`
}

type Music struct {
	SongID       string  `json:"song_id"`
	StartSeconds float64 `json:"start_seconds"`
	LoopSeconds  float64 `json:"loop_seconds,omitempty"`
}

type CaptureWindow struct {
	TickStart int          `json:"tick_start"`
	TickEnd   int          `json:"tick_end"`
	External  []CameraSpan `json:"external"`
}

type CameraSpan struct {
	Camera    Camera `json:"camera"`
	TickStart int    `json:"tick_start"`
	TickEnd   int    `json:"tick_end"`
	BajaTick  int    `json:"baja_tick"`
	Mirrored  bool   `json:"mirrored,omitempty"`
	Planned   Camera `json:"planned,omitempty"`
	Cover     Cover  `json:"cover,omitempty"`
}

type Plano struct {
	Camera     Camera      `json:"camera"`
	FrameStart int         `json:"frame_start"`
	FrameEnd   int         `json:"frame_end"`
	Curve      []CurveKnot `json:"curve"`
	Mirrored   bool        `json:"mirrored,omitempty"`
	Planned    Camera      `json:"planned,omitempty"`
	Cover      Cover       `json:"cover,omitempty"`
}

type CurveKnot struct {
	Frame int     `json:"frame"`
	Tick  float64 `json:"tick"`
}

type Accent struct {
	Frame   int      `json:"frame"`
	Ticks   []int    `json:"ticks"`
	Victims []string `json:"victims"`
	Count   int      `json:"count"`
}

type CardKind string

const (
	CardOpening CardKind = "opening"
	CardClosing CardKind = "closing"
)

type Card struct {
	Kind       CardKind `json:"kind"`
	FrameStart int      `json:"frame_start"`
	FrameEnd   int      `json:"frame_end"`
	Title      string   `json:"title"`
	Subtitle   string   `json:"subtitle,omitempty"`
}

type NoticeCode string

const (
	NoticeSharedAccent NoticeCode = "shared_accent"
	NoticeGapCut       NoticeCode = "gap_cut"
	NoticeDefaultTempo NoticeCode = "default_tempo"
	NoticeNoEntry      NoticeCode = "short_entry"
	NoticeDeath        NoticeCode = "death_after_last"
	NoticePosthumous   NoticeCode = "kills_after_death"
	NoticeNoMesh       NoticeCode = "no_map_mesh"
	NoticeUnchecked    NoticeCode = "cameras_unchecked"
)

type Notice struct {
	Code  NoticeCode `json:"code"`
	Frame int        `json:"frame"`
}
