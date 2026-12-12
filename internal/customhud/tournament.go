package customhud

import (
	"fmt"
	"strconv"
)

const (
	tourScoreY      = 14
	tourScoreHeight = 80
	tourTeamWidth   = 230
	tourPointsWidth = 90
	tourClockWidth  = 160
	tourCardWidth   = 214
	tourCardHeight  = 80
	tourCardGap     = 5
	tourCardBottom  = 1058
	tourRosterInset = 44
	tourBarHeight   = 26
	tourNudge       = 8
	tourPOVWidth    = 600
	tourPOVHeight   = 92
	tourPOVY        = 964
	tourMoney       = "B9E3A8"

	tourCaptionWidth  = 164
	tourCaptionHeight = 30
	tourPortraitInset = 4
)

func tournamentSlot(index int, right bool) int {
	if right {
		return (index + 6) % 10
	}
	return index + 1
}

func (d Timeline) TournamentNumber(tick int, steamID string) (int, bool) {
	state, ok := d.At(tick)
	if !ok || steamID == "" {
		return 0, false
	}
	for _, p := range state.Players {
		if p.Inactive || p.SteamID != steamID {
			continue
		}
		index := 0
		for _, other := range state.Players {
			if !other.Inactive && other.Side == p.Side && other.SteamID < steamID {
				index++
			}
		}
		if index >= 5 {
			return 0, false
		}
		return tournamentSlot(index, p.Side == "T"), true
	}
	return 0, false
}

func (s *scene) tournament(state Snapshot, ct, tr []Player, target string) {
	s.tournamentScore(state, ct, tr)
	s.tournamentCaption(state)
	s.roundFacts(state, ct, tr)
	ct, tr = ct[:min(5, len(ct))], tr[:min(5, len(tr))]
	if !s.r.Options.CompactHeader {
		for side, players := range [][]Player{ct, tr} {
			right := side == 1
			s.tournamentRail(len(players), right)
			for i, p := range players {
				y := tourCardBottom - (len(players)-i)*tourCardHeight - (len(players)-1-i)*tourCardGap
				slot := tournamentSlot(i, right)
				s.tournamentCard(p, slot, y, right, p.SteamID == target)
			}
		}
	}
	for _, p := range state.Players {
		if p.SteamID == target {
			s.tournamentFocus(p)
			break
		}
	}
}

func (t Theme) sideColor(side string) string {
	if side == "T" {
		return t.T
	}
	return t.CT
}

func (t Theme) glow() string {
	if t.Glow != "" {
		return t.Glow
	}
	return t.Surface
}

func mixColor(a, b string, amount float64) string {
	channel := func(hex string, i int) float64 {
		v, _ := strconv.ParseUint(hex[i:i+2], 16, 8)
		return float64(v)
	}
	var out string
	for i := 0; i < 6; i += 2 {
		out += fmt.Sprintf("%02X", int(channel(a, i)*(1-amount)+channel(b, i)*amount+.5))
	}
	return out
}

func (s *scene) clipped(clip string) {
	s.nodes[len(s.nodes)-1].Clip = clip
}

func (s *scene) blurred(radius int) {
	s.nodes[len(s.nodes)-1].Blur = radius
}

func (s *scene) behindText() {
	s.nodes[len(s.nodes)-1].Layer = 9
}

func (s *scene) tourPlate(id string, x, y, w, h int, opacity float64, edge string, edgeOpacity float64, glowLeft, glowRight int) string {
	t := s.r.Theme
	shape := t.plate(x, y, w, h)
	s.path(id+"/shadow", t.plate(x, y+4, w, h), "000000", 0)
	s.fade(.45)
	s.blurred(6)
	s.path(id+"/edge", t.plate(x-1, y-1, w+2, h+2), edge, 1)
	s.fade(edgeOpacity)
	s.path(id+"/plate", shape, t.Background, 2)
	s.fade(opacity)
	s.rect(id+"/sheen", x, y, w, h*2/5, "FFFFFF", 3)
	s.fade(.045)
	s.blurred(3)
	s.clipped(shape)
	if glowLeft > 0 {
		s.rect(id+"/glow-left", max(0, x-glowLeft*3/4), y-10, glowLeft, h+20, t.glow(), 3)
		s.fade(.6)
		s.blurred(glowLeft / 4)
		s.clipped(shape)
	}
	if glowRight > 0 {
		s.rect(id+"/glow-right", x+w-glowRight/4, y-10, glowRight, h+20, t.glow(), 3)
		s.fade(.6)
		s.blurred(glowRight / 4)
		s.clipped(shape)
	}
	return shape
}

func (s *scene) gradientBar(id string, x, y, w, h int, color string, fromRight bool) {
	if w <= 0 {
		return
	}
	shape := roundedPath(x, y, w, h, min(5, w/2, h/2))
	s.path(id, shape, color, 4)
	n := &s.nodes[len(s.nodes)-1]
	n.X, n.Y, n.W, n.H = x, y, w, h
	const bands = 14
	dark := mixColor(color, "000000", .42)
	for i := range bands {
		bx := x + w*i/bands
		bw := w*(i+1)/bands - w*i/bands + 1
		amount := float64(i) / bands
		if fromRight {
			amount = 1 - float64(i+1)/bands
		}
		s.rect(fmt.Sprintf("%s-g%d", id, i), bx, y, bw, h, mixColor(dark, color, amount), 4)
		s.blurred(2)
		s.clipped(shape)
	}
	s.rect(id+"-shine", x, y, w, h/2, "FFFFFF", 4)
	s.fade(.12)
	s.clipped(shape)
}

func (s *scene) crosshair(id string, cx, cy, size int, color string) {
	arm, gap, thick := size/2, size/5, max(2, size/7)
	s.rect(id+"-n", cx-thick/2, cy-arm, thick, arm-gap, color, 8)
	s.rect(id+"-s", cx-thick/2, cy+gap, thick, arm-gap, color, 8)
	s.rect(id+"-w", cx-arm, cy-thick/2, arm-gap, thick, color, 8)
	s.rect(id+"-e", cx+gap, cy-thick/2, arm-gap, thick, color, 8)
	s.path(id+"-dot", roundedPath(cx-thick/2, cy-thick/2, thick, thick, thick/2), color, 8)
}

func (s *scene) tournamentScore(state Snapshot, ct, tr []Player) {
	t := s.r.Theme
	const y, h = tourScoreY, tourScoreHeight
	w := 2*tourTeamWidth + 2*tourPointsWidth + tourClockWidth
	x := Width/2 - w/2
	s.tourPlate("score", x, y, w, h, 1, t.glow(), .9, 120, 120)
	clockX := Width/2 - tourClockWidth/2
	for _, side := range []struct {
		id, name string
		points   int
		players  []Player
		teamX    int
		pointsX  int
		align    string
	}{
		{"ct", "CT", state.CTScore, ct, x, clockX - tourPointsWidth, "right"},
		{"t", "T", state.TScore, tr, clockX + tourClockWidth + tourPointsWidth, clockX + tourClockWidth, "left"},
	} {
		color := t.sideColor(side.name)
		id := "score/" + side.id
		nameX, pipX := side.teamX+tourTeamWidth-14, side.teamX+tourTeamWidth-14-5*13+4
		if side.align == "left" {
			nameX, pipX = side.teamX+14, side.teamX+14
		}
		s.typeText(id+"-label", s.r.teamName(state, side.name), nameX, y+32, 40, tourTeamWidth-40, 700, t.Text, side.align)
		if alive, ok := aliveCount(side.players); ok {
			for i := range 5 {
				s.path(fmt.Sprintf("%s-pip-%d", id, i), roundedPath(pipX+i*13, y+56, 9, 9, 4), color, 3)
				if i >= alive {
					s.fade(.22)
				}
			}
		}
		points := strconv.Itoa(side.points)
		cx := side.pointsX + tourPointsWidth/2
		s.typeText(id+"-points-glow", points, cx, y+h/2, 88, tourPointsWidth, 700, color, "center")
		s.fade(.55)
		s.blurred(10)
		s.behindText()
		s.typeText(id+"-points", points, cx, y+h/2, 88, tourPointsWidth, 700, color, "center")
	}
	timeText, color := "--:--", t.Text
	if state.TimeRemaining >= 0 {
		timeText = fmt.Sprintf("%02d:%02d", state.TimeRemaining/60, state.TimeRemaining%60)
	}
	phase := fmt.Sprintf("Round %d", state.Round)
	switch state.Phase {
	case "freeze":
		phase = "Freeze time"
	case "planted":
		phase, color = "Bomb planted", t.T
	case "defusing":
		phase, color = "Defusing", t.CT
	case "ended":
		phase, timeText = "Round end", "—"
	}
	if color != t.Text {
		s.typeText("score/time-glow", timeText, Width/2, y+34, 50, tourClockWidth-16, 700, color, "center")
		s.fade(.6)
		s.blurred(8)
		s.behindText()
	}
	s.typeText("score/time", timeText, Width/2, y+34, 50, tourClockWidth-16, 700, color, "center")
	s.typeText("score/round", phase, Width/2, y+63, 20, tourClockWidth-16, 600, t.Muted, "center")
}

func (s *scene) tournamentCaption(state Snapshot) {
	t := s.r.Theme
	if t.Caption == "" || (state.Phase == "defusing" && state.Defuse != nil) || (state.Phase == "ended" && state.Winner != "" && s.r.Options.RoundWinBanner) {
		return
	}
	const w, h = tourCaptionWidth, tourCaptionHeight
	x, y := Width/2-w/2, roundFactsY
	color := t.CaptionColor
	if color == "" {
		color = t.glow()
	}
	shape := t.plate(x, y, w, h)
	s.path("caption/shadow", t.plate(x, y+3, w, h), "000000", 0)
	s.fade(.45)
	s.blurred(4)
	s.path("caption/edge", t.plate(x-1, y-1, w+2, h+2), color, 1)
	s.fade(.8)
	s.path("caption/plate", shape, t.Background, 2)
	for _, side := range []struct {
		id string
		x  int
	}{{"left", x - 30}, {"right", x + w - 26}} {
		s.rect("caption/glow-"+side.id, side.x, y-8, 56, h+16, color, 3)
		s.fade(.75)
		s.blurred(14)
		s.clipped(shape)
	}
	s.rect("caption/accent", x, y+h-3, w, 3, color, 3)
	s.clipped(shape)
	s.typeText("caption/label", t.Caption, Width/2, y+h/2-1, 24, w-16, 700, t.Text, "center")
}

func (s *scene) tournamentRail(cards int, right bool) {
	if cards == 0 {
		return
	}
	t := s.r.Theme
	top := tourCardBottom - cards*tourCardHeight - (cards-1)*tourCardGap
	x := tourRosterInset - 24
	if right {
		x = Width - tourRosterInset + 22
	}
	s.rect(fmt.Sprintf("rail/%t", right), x, top+6, 2, tourCardBottom-top-12, t.Muted, 1)
	s.fade(.35)
}

func (s *scene) tournamentCard(p Player, slot, y int, right, observed bool) {
	t := s.r.Theme
	const w, h = tourCardWidth, tourCardHeight
	id := "player/" + p.SteamID
	x := tourRosterInset
	if right {
		x = Width - tourRosterInset - w
	}
	color := t.sideColor(p.Side)
	dead := p.Known && !p.Alive
	slotX := x - 13
	if right {
		slotX = x + w + 13
	}
	s.typeText(id+"/slot", strconv.Itoa(slot), slotX, y+h/2, 18, 20, 700, t.Muted, "center")
	edge, edgeOpacity := t.Muted, .35
	if observed {
		if right {
			x -= tourNudge
		} else {
			x += tourNudge
		}
		edge, edgeOpacity = color, 1
	}
	glowLeft, glowRight := 70, 0
	if right {
		glowLeft, glowRight = 0, 70
	}
	if dead {
		glowLeft, glowRight = 0, 0
	}
	opacity := t.Opacity
	if dead {
		opacity = max(.72, t.Opacity-.2)
	}
	s.tourPlate(id, x, y, w, h, opacity, edge, edgeOpacity, glowLeft, glowRight)
	inner, outer, near := x+12, x+w-10, "left"
	if right {
		inner, outer, near = x+w-12, x+10, "right"
	}
	nameColor, statColor := t.Text, t.Text
	if dead {
		nameColor, statColor = t.Muted, t.Muted
	}
	kills, deaths := "—", "—"
	if p.Known {
		kills, deaths = strconv.Itoa(p.Kills), strconv.Itoa(p.Deaths)
	}
	const statSize = 19
	statWidth := func(v string) int { return measureText(v, statSize, textFace(v, 700)) }
	drawDeaths := func(edge int) int {
		return s.tournamentStat(id+"/deaths", deaths, edge, y+17, statWidth(deaths), right, statColor, func(ix int) {
			s.icon(id+"/skull-icon", "status/icon_skull_default", ix, y+10, 14, 14, t.Muted, false)
		})
	}
	drawKills := func(edge int) int {
		return s.tournamentStat(id+"/kills", kills, edge, y+17, statWidth(kills), right, statColor, func(ix int) {
			s.crosshair(id+"/kills-icon", ix+7, y+17, 14, t.Muted)
		})
	}
	var stats int
	if right {
		stats = drawKills(outer)
		stats += drawDeaths(step(outer, stats+8, right)) + 8
	} else {
		stats = drawDeaths(outer)
		stats += drawKills(step(outer, stats+8, right)) + 8
	}
	s.typeText(id+"/name", p.Name, inner, y+18, 26, w-24-stats-6, 700, nameColor, near)
	money, moneyColor := "$—", tourMoney
	if p.Known {
		money = fmt.Sprintf("$%d", p.Money)
	}
	if dead {
		moneyColor = t.Muted
	}
	s.typeText(id+"/money", money, inner, y+39, 17, 90, 600, moneyColor, near)
	s.tournamentRoundKills(p, outer, y+39, right, color)
	s.tournamentBar(p, id, x, y, right, color)
}

func step(from, by int, right bool) int {
	if right {
		return from + by
	}
	return from - by
}

func (s *scene) tournamentStat(id, value string, edge, mid, width int, right bool, color string, icon func(int)) int {
	align, textX, iconX := "right", edge, edge-width-18
	if right {
		align, iconX = "left", edge
		textX = edge + 18
	}
	icon(iconX)
	s.typeText(id, value, textX, mid, 19, 40, 700, color, align)
	return width + 18
}

func (s *scene) tournamentRoundKills(p Player, outer, mid int, right bool, color string) {
	if p.RoundKills <= 0 || !p.Known {
		return
	}
	t := s.r.Theme
	id := "player/" + p.SteamID + "/round-kills"
	if p.RoundKills >= 3 {
		label := fmt.Sprintf("%dK", p.RoundKills)
		if p.RoundKills >= 5 {
			label = "ACE"
		}
		x := outer - 40
		if right {
			x = outer
		}
		start := len(s.nodes)
		s.path(id+"-plate", t.plate(x, mid-9, 40, 18), color, 3)
		s.typeText(id, label, x+20, mid, 15, 36, 700, t.Background, "center")
		s.fadeInFrom(start)
		return
	}
	for i := range p.RoundKills {
		x := outer - 8 - i*12
		if right {
			x = outer + i*12
		}
		s.path(fmt.Sprintf("%s-%d", id, i), roundedPath(x, mid-4, 8, 8, 4), color, 3)
	}
}

func (s *scene) tournamentBar(p Player, id string, x, y int, right bool, color string) {
	t := s.r.Theme
	bx, by, bw, bh := x+4, y+tourCardHeight-tourBarHeight-4, tourCardWidth-8, tourBarHeight
	s.path(id+"/track", roundedPath(bx, by, bw, bh, 5), "000000", 3)
	s.fade(.5)
	inner, near := bx+10, "left"
	weaponX := bx + bw - 10 - 70
	if right {
		inner, near, weaponX = bx+bw-10, "right", bx+10
	}
	switch {
	case !p.Known:
		s.typeText(id+"/unknown", "?", inner, by+bh/2, 22, 30, 700, t.Muted, near)
		return
	case !p.Alive:
		skullX := inner
		if right {
			skullX = inner - 20
		}
		s.icon(id+"/skull", "status/icon_skull_default", skullX, by+3, 20, 20, t.Muted, false)
		return
	}
	if p.Health > 0 {
		fw := bw * min(100, p.Health) / 100
		fx := bx
		if right {
			fx = bx + bw - fw
		}
		s.gradientBar(id+"/bar", fx, by, fw, bh, color, right)
	}
	hp := strconv.Itoa(p.Health)
	s.typeText(id+"/health", hp, inner, by+bh/2+1, 26, 44, 700, t.Text, near)
	hpWidth := measureText(hp, 26, textFace(hp, 700))
	armorX := inner + hpWidth + 6
	if right {
		armorX = inner - hpWidth - 6 - 14
	}
	if p.Armor > 0 {
		s.icon(id+"/armor", "status/icon_armor_full_default", armorX, by+5, 14, 16, t.Text, false)
	}
	if !s.icon(id+"/weapon-icon", weaponIcon(p.Weapon), weaponX, by+3, 70, 20, t.Text, right) {
		s.typeText(id+"/weapon", knownWeapon(p), weaponX+70, by+bh/2, 16, 70, 600, t.Text, "right")
	}
}

func (r *Renderer) tournamentFocusWidth() int {
	if r.Options.HideLoadout {
		return 390
	}
	return tourPOVWidth
}

func (r *Renderer) tournamentPortraitPlate() (x, y, side int) {
	return Width/2 - r.tournamentFocusWidth()/2 - tourPOVHeight - 8, tourPOVY, tourPOVHeight
}

func (s *scene) tournamentFocus(p Player) {
	t := s.r.Theme
	w, h := s.r.tournamentFocusWidth(), tourPOVHeight
	x, y := Width/2-w/2, tourPOVY
	color := t.sideColor(p.Side)
	if p.Known && !p.Alive {
		color = t.Muted
	}
	if s.r.Portrait && t.Portrait {
		px, py, side := s.r.tournamentPortraitPlate()
		s.tourPlate("focus/portrait", px, py, side, side, t.Opacity, color, .55, 0, 0)
	}
	s.tourPlate("focus", x, y, w, h, t.Opacity, color, .55, 110, 0)
	s.text("focus/name", p.Name, x+20, y+27, 34, 190, t.Text, "left")
	kda, hp, armor, money := "—/—/—", "—", "—", "$—"
	if p.Known {
		kda = fmt.Sprintf("%d/%d/%d", p.Kills, p.Deaths, p.Assists)
		hp, armor, money = strconv.Itoa(p.Health), strconv.Itoa(p.Armor), fmt.Sprintf("$%d", p.Money)
	}
	const label = "K/D/A"
	s.typeText("focus/kd-label", label, x+20, y+56, 17, 60, 600, t.Muted, "left")
	s.typeText("focus/kd", kda, x+26+measureText(label, 17, textFace(label, 600)), y+56, 20, 120, 700, t.Text, "left")
	s.typeText("focus/money", money, x+20, y+77, 18, 120, 600, tourMoney, "left")
	s.rect("focus/divider", x+215, y+14, 1, h-30, t.Muted, 3)
	s.fade(.35)
	healthIcon := "status/icon_health_default"
	if p.Known && !p.Alive {
		healthIcon = "status/icon_skull_default"
	}
	s.icon("focus/health-icon", healthIcon, x+232, y+20, 24, 26, color, false)
	s.typeText("focus/health", hp, x+262, y+34, 54, 100, 700, t.Text, "left")
	s.icon("focus/armor-icon", "status/icon_armor_full_default", x+234, y+60, 18, 20, t.Muted, false)
	s.typeText("focus/armor", armor, x+260, y+70, 22, 90, 700, t.Muted, "left")
	s.rect("focus/track", x+12, y+h-7, w-24, 3, "000000", 4)
	s.fade(.5)
	if p.Known && p.Alive && p.Health > 0 {
		s.rect("focus/bar", x+12, y+h-7, (w-24)*min(100, p.Health)/100, 3, color, 5)
	}
	if !s.r.Options.HideLoadout {
		s.tournamentWeapon(p, x+380, y, x+w-18)
	}
	s.movementKeys(p)
}

func (s *scene) tournamentWeapon(p Player, x, y, right int) {
	t := s.r.Theme
	s.rect("focus/loadout-divider", x, y+14, 1, tourPOVHeight-30, t.Muted, 3)
	s.fade(.35)
	ammo := "—"
	if p.Known && p.Alive && p.Ammo >= 0 {
		reserve := "—"
		if p.Reserve >= 0 {
			reserve = strconv.Itoa(p.Reserve)
		}
		ammo = fmt.Sprintf("%d/%s", p.Ammo, reserve)
	}
	s.typeText("focus/ammo", ammo, right, y+66, 40, 110, 700, t.Text, "right")
	s.icon("focus/bullets", "status/icon_bullets_default", right-measureText(ammo, 40, textFace(ammo, 700))-22, y+54, 14, 24, t.Muted, false)
	weapon := knownWeapon(p)
	if p.Known && !p.Alive {
		weapon = "ELIMINATED"
	} else if p.Known {
		s.icon("focus/weapon-icon", weaponIcon(p.Weapon), x+16, y+10, 120, 34, t.Text, false)
	}
	s.typeText("focus/weapon", weapon, x+16, y+72, 16, 90, 600, t.Muted, "left")
}
