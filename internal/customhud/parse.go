package customhud

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"sync"

	demoinfocs "github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs"
	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/common"
	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/events"
	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/msg"
	st "github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/sendtables"

	"github.com/rechedev9/cliphub/internal/demosafe"
)

const MaxTelemetryBytes = 128 << 20

// maxIdentities bounds the distinct players seen in one demo; a real match has 10 plus substitutes.
const maxIdentities = 64

// Extract consumes the whole immutable demo, checking its digest as it goes.
// It does not launch CS2 and never substitutes example values for missing data.
func Extract(ctx context.Context, input io.Reader, demoSHA, target string, tickRate int) (Timeline, error) {
	return extract(ctx, input, demoSHA, target, tickRate, demosafe.NewParser)
}

func extract(ctx context.Context, input io.Reader, demoSHA, target string, tickRate int, newParser func(io.Reader) (demoinfocs.Parser, error)) (Timeline, error) {
	d := Timeline{Version: TelemetryVersion, DemoSHA256: demoSHA, TargetSteamID: target, TickRate: tickRate, Snapshots: []Snapshot{}}
	if len(demoSHA) != 64 || len(target) != 17 || tickRate < 1 || tickRate > 1024 {
		return d, fmt.Errorf("invalid HUD extraction identity")
	}
	digest := sha256.New()
	reader := io.TeeReader(input, digest)
	p, err := newParser(reader)
	if err != nil {
		return d, fmt.Errorf("parse custom HUD: %w", err)
	}
	defer p.Close()
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Go(func() {
		select {
		case <-ctx.Done():
			p.Cancel()
		case <-stop:
		}
	})
	defer func() { close(stop); wg.Wait() }()
	var currentRound int
	phase := "unknown"
	var serverTick uint32
	var plantedBomb st.Entity
	lastTick := -1
	identities := map[string]Player{}
	var defuse *Defuse
	var mvp *MVP
	var plantTick int
	mvps := map[string]int{}
	var failure error
	var movement movementCommands
	p.RegisterNetMessageHandler(movement.read)
	p.RegisterEventHandler(func(e events.PlayerDisconnected) {
		if e.Player != nil && e.Player.Entity != nil {
			movement.clear(e.Player.Entity.ID())
		}
	})
	p.RegisterNetMessageHandler(func(tick *msg.CNETMsg_Tick) { serverTick = tick.GetTick() })
	p.RegisterEventHandler(func(events.DataTablesParsed) {
		if class := p.ServerClasses().FindByName("CPlantedC4"); class != nil {
			class.OnEntityCreated(func(entity st.Entity) {
				plantedBomb = entity
				entity.OnDestroy(func() {
					if plantedBomb == entity {
						plantedBomb = nil
					}
				})
			})
		}
	})
	p.RegisterNetMessageHandler(func(info *msg.CSVCMsg_ServerInfo) {
		if name := info.GetMapName(); name != "" {
			d.Map = name
		}
	})
	p.RegisterEventHandler(func(events.MatchStart) {
		d.Snapshots = []Snapshot{}
		identities = map[string]Player{}
		currentRound = 0
		phase = "unknown"
		lastTick = -1
		defuse, mvp, mvps, plantTick = nil, nil, map[string]int{}, 0
	})
	p.RegisterEventHandler(func(events.RoundStart) {
		gs := p.GameState()
		if gs.IsWarmupPeriod() {
			return
		}
		currentRound = gs.TotalRoundsPlayed() + 1
		phase = "freeze"
		defuse, mvp, plantTick = nil, nil, 0
	})
	p.RegisterEventHandler(func(events.RoundFreezetimeEnd) {
		gs := p.GameState()
		if gs.IsWarmupPeriod() {
			return
		}
		currentRound = gs.TotalRoundsPlayed() + 1
		phase = "live"
	})
	p.RegisterEventHandler(func(events.BombPlanted) {
		if phase != "ended" {
			phase, plantTick = "planted", p.GameState().IngameTick()
		}
	})
	p.RegisterEventHandler(func(e events.BombDefuseStart) {
		if phase == "planted" {
			phase = "defusing"
			defuse = &Defuse{Kit: e.HasKit, StartTick: p.GameState().IngameTick()}
		}
	})
	p.RegisterEventHandler(func(events.BombDefuseAborted) {
		if phase == "defusing" {
			phase = "planted"
		}
	})
	p.RegisterEventHandler(func(events.RoundEnd) { phase = "ended" })
	p.RegisterEventHandler(func(e events.RoundMVPAnnouncement) {
		if phase == "ended" && e.Player != nil && e.Player.SteamID64 != 0 {
			mvp = &MVP{SteamID: strconv.FormatUint(e.Player.SteamID64, 10), Reason: mvpReason(e.Reason)}
		}
	})
	p.RegisterEventHandler(func(events.FrameDone) {
		if failure != nil {
			return
		}
		gs := p.GameState()
		tick := gs.IngameTick()
		d.EndTick = max(d.EndTick, tick)
		if gs.IsWarmupPeriod() || tick <= lastTick {
			return
		}
		// CS2 exposes freeze state even when the synthetic RoundStart event is
		// missing. Sample it before the round gate so the real two-second
		// freeze prefix is covered, including when a later RoundStart is lost.
		if gs.IsFreezetimePeriod() {
			currentRound = gs.TotalRoundsPlayed() + 1
			phase = "freeze"
		} else if phase == "freeze" {
			phase = "live"
		}
		if currentRound == 0 {
			return
		}
		lastTick = tick
		s := Snapshot{Tick: tick, Round: currentRound, Phase: phase, TimeRemaining: -1, Players: []Player{}}
		s.TimeRemaining = sourceClock(gs.Rules().Entity(), plantedBomb, serverTick, tickRate, phase)
		if phase != "defusing" {
			defuse = nil
		}
		if defuse != nil {
			if defuse.EndTick == 0 {
				defuse.EndTick = defuseEndTick(plantedBomb, serverTick, tickRate, tick)
			}
			copied := *defuse
			s.Defuse = &copied
		}
		if phase != "ended" {
			mvp = nil
		}
		if (phase == "planted" || phase == "defusing") && plantTick > 0 && plantTick <= tick && tick-plantTick <= 120*tickRate {
			s.PlantTick = plantTick
		}
		if team := gs.TeamCounterTerrorists(); team != nil {
			s.CTScore = team.Score()
			s.CTName = cleanText(team.ClanName(), 64)
		}
		if team := gs.TeamTerrorists(); team != nil {
			s.TScore = team.Score()
			s.TName = cleanText(team.ClanName(), 64)
		}
		seen := map[string]bool{}
		for _, pl := range gs.Participants().All() {
			if pl == nil || !pl.IsConnected || pl.Entity == nil || pl.SteamID64 == 0 || (pl.Team != common.TeamCounterTerrorists && pl.Team != common.TeamTerrorists) {
				continue
			}
			player := Player{SteamID: strconv.FormatUint(pl.SteamID64, 10), Name: cleanText(pl.Name, 100), Side: "CT", Ammo: -1, Reserve: -1}
			if pl.Team == common.TeamTerrorists {
				player.Side = "T"
			}
			if seen[player.SteamID] {
				continue
			}
			seen[player.SteamID] = true
			if pl.Entity != nil && pl.PlayerPawnEntity() != nil {
				player.Known = true
				player.Alive = pl.IsAlive()
				player.Health = max(0, pl.Health())
				player.Armor = max(0, pl.Armor())
				player.Money = pl.Money()
				player.Kills = pl.Kills()
				player.Deaths = pl.Deaths()
				player.Assists = pl.Assists()
				if phase != "freeze" {
					// During freeze time the pawn still holds the previous round's value.
					player.Equip = min(100000, max(0, pl.EquipmentValueFreezeTimeEnd()))
				}
				if player.SteamID == target && player.Alive {
					player.Movement = movement.at(pl.Entity.ID(), serverTick)
					if player.Movement == nil {
						player.Movement = sourceMovement(pl.PlayerPawnEntity())
					}
				}
				if weapon := pl.ActiveWeapon(); weapon != nil {
					player.Weapon = cleanText(strings.ToUpper(weapon.Type.String()), 32)
					class := weapon.Class()
					if class == common.EqClassPistols || class == common.EqClassSMG || class == common.EqClassHeavy || class == common.EqClassRifle {
						player.Ammo = sourceMagazine(weapon.Entity)
						player.Reserve = weapon.AmmoReserve()
					}
				}
			}
			identities[player.SteamID] = Player{SteamID: player.SteamID, Name: player.Name, Side: player.Side, Inactive: true, Ammo: -1, Reserve: -1}
			if len(identities) > maxIdentities {
				failure = fmt.Errorf("custom HUD telemetry has more than %d players", maxIdentities)
				p.Cancel()
				return
			}
			s.Players = append(s.Players, player)
			if count, ok := sourceMVPs(pl.Entity); !ok {
				delete(mvps, player.SteamID)
			} else if phase != "ended" {
				mvps[player.SteamID] = count
			} else if before, seen := mvps[player.SteamID]; mvp == nil && seen && count > before {
				// Without the announcement, the scoreboard's MVP counter names the player.
				mvp = &MVP{SteamID: player.SteamID}
			}
		}
		if mvp != nil {
			copied := *mvp
			s.MVP = &copied
		}
		// Preserve observed identity, never stale stats or an active roster
		// slot, when a player disconnects or their controller disappears.
		for id, identity := range identities {
			if !seen[id] {
				s.Players = append(s.Players, identity)
			}
		}
		sort.Slice(s.Players, func(i, j int) bool { return s.Players[i].SteamID < s.Players[j].SteamID })
		if n := len(d.Snapshots); n > 0 {
			previous := d.Snapshots[n-1]
			previous.Tick = s.Tick
			if reflect.DeepEqual(previous, s) {
				return
			}
		}
		if len(d.Snapshots) >= 2_000_000 {
			failure = fmt.Errorf("custom HUD telemetry exceeds snapshot limit")
			p.Cancel()
			return
		}
		d.Snapshots = append(d.Snapshots, s)
	})
	if err := demosafe.ParseToEnd(p); err != nil {
		if ctx.Err() != nil {
			return d, ctx.Err()
		}
		if failure != nil {
			return d, failure
		}
		return d, fmt.Errorf("parse custom HUD: %w", err)
	}
	if ctx.Err() != nil {
		return d, ctx.Err()
	}
	if failure != nil {
		return d, failure
	}
	// The demo parser may stop at its terminator before EOF. Include any tail
	// in the digest, so its identity is exactly the file approved by the user.
	if _, err := io.Copy(io.Discard, reader); err != nil {
		return d, err
	}
	if hex.EncodeToString(digest.Sum(nil)) != demoSHA {
		return d, fmt.Errorf("custom HUD demo digest differs from approval")
	}
	if err := d.Validate(); err != nil {
		return d, err
	}
	d.dropNeverPlayed()
	found := false
	for _, s := range d.Snapshots {
		if hasTarget(s, target) {
			found = true
			break
		}
	}
	if !found {
		return d, fmt.Errorf("custom HUD target not found in source demo")
	}
	return d, nil
}

// CS2's network clock has a different origin from the demo's seek ticks.
// Read its actual deadlines rather than applying assumed match cvars. This
// also follows freeze-time extensions and nonstandard bomb/round durations.
func sourceClock(rules, bomb st.Entity, serverTick uint32, tickRate int, phase string) int {
	if serverTick == 0 || tickRate < 1 {
		return -1
	}
	var deadline float64
	switch phase {
	case "freeze", "live":
		if rules == nil {
			return -1
		}
		start, ok := rules.PropertyValue("m_pGameRules.m_fRoundStartTime")
		if !ok || start.Any == nil {
			return -1
		}
		deadline = float64(start.Float())
		if phase == "live" {
			length, ok := rules.PropertyValue("m_pGameRules.m_iRoundTime")
			if !ok || length.Any == nil || length.Int() <= 0 {
				return -1
			}
			deadline += float64(length.Int())
		}
	case "planted", "defusing":
		if bomb == nil {
			return -1
		}
		blow, ok := bomb.PropertyValue("m_flC4Blow")
		if !ok || blow.Any == nil {
			return -1
		}
		deadline = float64(blow.Float())
	default:
		return -1
	}
	if math.IsNaN(deadline) || math.IsInf(deadline, 0) || deadline <= 0 {
		return -1
	}
	return max(0, int(math.Ceil(deadline-float64(serverTick)/float64(tickRate))))
}

// The bomb records when the defuse completes; its length is never assumed.
func defuseEndTick(bomb st.Entity, serverTick uint32, tickRate, tick int) int {
	if bomb == nil || serverTick == 0 || tickRate < 1 {
		return 0
	}
	value, ok := bomb.PropertyValue("m_flDefuseCountDown")
	if !ok || value.Any == nil {
		return 0
	}
	remaining := float64(value.Float()) - float64(serverTick)/float64(tickRate)
	if math.IsNaN(remaining) || remaining <= 0 || remaining > 12 {
		return 0
	}
	return tick + int(math.Round(remaining*float64(tickRate)))
}

func sourceMVPs(controller st.Entity) (int, bool) {
	value, ok := controller.PropertyValue("m_iMVPs")
	if !ok || value.Any == nil {
		return 0, false
	}
	return value.Int(), true
}

func mvpReason(reason events.RoundMVPReason) string {
	switch reason {
	case events.MVPReasonMostEliminations:
		return MVPEliminations
	case events.MVPReasonBombDefused:
		return MVPBombDefused
	case events.MVPReasonBombPlanted:
		return MVPBombPlanted
	}
	return ""
}

// roundTracker derives facts the recorded scoreboard implies: kills since the
// round began and the current run of round wins. Feed it every snapshot in order.
type roundTracker struct {
	round           int
	baseline        map[string]int
	scored          bool
	ctScore, tScore int
	streakTeam      map[string]bool
	streak          int
	startSide       map[string]string
	winner          string
	// mapName and tickRate let the tracker read the post-plant win chance.
	mapName  string
	tickRate int
}

func (t *roundTracker) next(s Snapshot) Snapshot {
	if s.Round != t.round || t.baseline == nil {
		t.round, t.baseline = s.Round, map[string]int{}
	}
	players := make([]Player, len(s.Players))
	for i, p := range s.Players {
		if p.Known && !p.Inactive {
			base, ok := t.baseline[p.SteamID]
			if !ok {
				base = p.Kills
				t.baseline[p.SteamID] = base
			}
			p.RoundKills = max(0, p.Kills-base)
		}
		players[i] = p
	}
	s.Players = players
	// A halftime swap exchanges both scores; only one side gaining a point is a win.
	if t.scored {
		switch {
		case s.CTScore == t.ctScore+1 && s.TScore == t.tScore:
			t.win(s, "CT")
		case s.TScore == t.tScore+1 && s.CTScore == t.ctScore:
			t.win(s, "T")
		}
	}
	t.scored, t.ctScore, t.tScore = true, s.CTScore, s.TScore
	if s.Phase == "freeze" {
		t.winner = ""
	}
	if s.Phase == "ended" {
		s.Winner = t.winner
	}
	t.sides(&s)
	s.WinCT = postPlantWinCT(s, t.mapName, t.tickRate)
	s.Streak = Streak{}
	if t.streak > 0 {
		sides := map[string]int{}
		for _, p := range s.Players {
			if !p.Inactive && t.streakTeam[p.SteamID] {
				sides[p.Side]++
			}
		}
		if sides["CT"] != sides["T"] {
			s.Streak = Streak{Side: "CT", Rounds: t.streak}
			if sides["T"] > sides["CT"] {
				s.Streak.Side = "T"
			}
		}
	}
	return s
}

// sides records each player's side in the first round with both sides seen,
// then finds which side the team that started CT plays by majority.
func (t *roundTracker) sides(s *Snapshot) {
	if t.startSide == nil && s.Round >= 1 {
		seen, count := map[string]string{}, map[string]int{}
		for _, p := range s.Players {
			if !p.Inactive {
				seen[p.SteamID] = p.Side
				count[p.Side]++
			}
		}
		if count["CT"] > 0 && count["T"] > 0 {
			t.startSide = seen
		}
	}
	if t.startSide == nil {
		return
	}
	same, swapped := 0, 0
	for _, p := range s.Players {
		start, ok := t.startSide[p.SteamID]
		if p.Inactive || !ok {
			continue
		}
		if start == p.Side {
			same++
		} else {
			swapped++
		}
	}
	s.SidesKnown, s.Swapped = same != swapped, swapped > same
}

// The streak follows the players, so it survives the halftime side swap.
func (t *roundTracker) win(s Snapshot, side string) {
	t.winner = side
	winners := map[string]bool{}
	shared := 0
	for _, p := range s.Players {
		if !p.Inactive && p.Side == side {
			winners[p.SteamID] = true
			if t.streakTeam[p.SteamID] {
				shared++
			}
		}
	}
	if t.streak > 0 && shared*2 > len(winners) {
		t.streak++
	} else {
		t.streak = 1
	}
	t.streakTeam = winners
}

// CS2 m_iClip1 is the actual magazine count (verified against capture). Older
// parsers' AmmoInMagazine subtracted a Source 1 bias from it, so read the prop.
func sourceMagazine(entity st.Entity) int {
	if entity == nil {
		return -1
	}
	value, ok := entity.PropertyValue("m_iClip1")
	if !ok || value.Any == nil || value.UInt32() > 10000 {
		return -1
	}
	return int(value.UInt32())
}

// Read the same recorded property used by the pinned parser's button-state
// events. Do not infer input from velocity, or mistake a missing property for 0.
func sourceMovement(entity st.Entity) *uint64 {
	if entity == nil {
		return nil
	}
	value, ok := entity.PropertyValue("m_pMovementServices.m_nButtonDownMaskPrev")
	if !ok {
		return nil
	}
	buttons, ok := value.Any.(uint64)
	if !ok {
		return nil
	}
	buttons &= movementMask
	return &buttons
}

func Decode(input io.Reader) (Timeline, error) {
	var d Timeline
	body, err := io.ReadAll(io.LimitReader(input, MaxTelemetryBytes+1))
	if err != nil {
		return d, err
	}
	if len(body) > MaxTelemetryBytes {
		return d, fmt.Errorf("custom HUD telemetry exceeds byte limit")
	}
	dec := json.NewDecoder(strings.NewReader(string(body)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&d); err != nil {
		return d, err
	}
	if dec.Decode(new(any)) != io.EOF {
		return d, fmt.Errorf("custom HUD telemetry must contain one document")
	}
	if err := d.Validate(); err != nil {
		return d, err
	}
	d.dropNeverPlayed()
	return d, nil
}

func Load(path string) (Timeline, error) {
	file, err := os.Open(path)
	if err != nil {
		return Timeline{}, err
	}
	defer file.Close()
	return Decode(file)
}
