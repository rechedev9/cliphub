package customhud

import "slices"

func (d Timeline) dropNonPlayers() {
	starts := d.roundStarts()
	played := map[string]bool{}
	sitOuts := make([]map[string]bool, len(starts))
	ends := slices.Concat(starts[min(1, len(starts)):], []int{len(d.Snapshots)})
	for i, from := range starts {
		sitOuts[i] = d.readRound(from, ends[i], played)
	}
	if len(played) == 0 {
		return
	}
	for i, from := range starts {
		for j := from; j < ends[i]; j++ {
			d.Snapshots[j].Players = slices.DeleteFunc(d.Snapshots[j].Players, func(p Player) bool {
				return p.SteamID != d.TargetSteamID && (!played[p.SteamID] || sitOuts[i][p.SteamID])
			})
		}
	}
}

func (d Timeline) roundStarts() []int {
	var starts []int
	for i, s := range d.Snapshots {
		if i == 0 {
			starts = append(starts, i)
			continue
		}
		previous := d.Snapshots[i-1]
		if previous.Phase != "freeze" && (s.Phase == "freeze" || s.Round != previous.Round) {
			starts = append(starts, i)
		}
	}
	return starts
}

func (d Timeline) readRound(from, to int, played map[string]bool) map[string]bool {
	liveStart, settledRound := -1, false
	spawned, waitedDead, tookPart := map[string]bool{}, map[string]bool{}, map[string]bool{}
	left := map[string]bool{}
	deaths := map[string]int{}
	for i := from; i < to; i++ {
		s := d.Snapshots[i]
		until := d.EndTick + 1
		if i+1 < len(d.Snapshots) {
			until = d.Snapshots[i+1].Tick
		}
		inPlay := s.Phase == "live" || s.Phase == "planted" || s.Phase == "defusing"
		if inPlay && liveStart < 0 {
			liveStart = s.Tick
		}
		settled := inPlay && until-liveStart >= d.TickRate
		settledRound = settledRound || settled
		for _, p := range s.Players {
			if p.Inactive {
				if spawned[p.SteamID] && !waitedDead[p.SteamID] {
					left[p.SteamID] = true
				}
				continue
			}
			if p.Known {
				if before, ok := deaths[p.SteamID]; !ok {
					deaths[p.SteamID] = p.Deaths
				} else if p.Deaths > before {
					tookPart[p.SteamID] = true
				}
			}
			switch {
			case settled && p.Alive:
				tookPart[p.SteamID] = true
			case s.Phase == "freeze" && p.Alive:
				spawned[p.SteamID] = true
			case inPlay && !p.Alive:
				waitedDead[p.SteamID] = true
			}
		}
	}
	sitOut := map[string]bool{}
	for id := range waitedDead {
		sitOut[id] = settledRound && spawned[id] && !tookPart[id] && !left[id]
	}
	for id := range tookPart {
		played[id] = true
	}
	return sitOut
}
