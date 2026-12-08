package renderplan

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func TestEditRequestSerializesAutomaticTextControls(t *testing.T) {
	b, err := json.Marshal(EditRequest{HookText: true, KillCounter: false, CoverStrategy: CoverStrategyNone})
	if err != nil {
		t.Fatal(err)
	}
	got := string(b)
	if !strings.Contains(got, `"hook_text":true`) || !strings.Contains(got, `"kill_counter":false`) {
		t.Fatalf("EditRequest JSON = %s, want explicit automatic text booleans", got)
	}
	if !strings.Contains(got, `"cover_strategy":"no-cover"`) {
		t.Fatalf("EditRequest JSON = %s, want explicit cover strategy", got)
	}
}

func TestEditRequestSerializesOptionalRecapControls(t *testing.T) {
	b, err := json.Marshal(EditRequest{MatchRecap: true, VoiceComms: true, NativeHUD: false})
	if err != nil {
		t.Fatal(err)
	}
	got := string(b)
	if !strings.Contains(got, `"match_recap":true`) || !strings.Contains(got, `"voice_comms":true`) || !strings.Contains(got, `"native_hud":false`) {
		t.Fatalf("EditRequest JSON = %s, want explicit recap extras", got)
	}
}

func TestRecapEditRequestWithSourceKeepsLockedTreatment(t *testing.T) {
	tests := []string{"", DemoSourcePremier, DemoSourceProfessional, DemoSourceFACEIT}
	for _, source := range tests {
		t.Run("source="+source, func(t *testing.T) {
			got := RecapEditRequestWithSource(source)
			if got.Format != FormatLandscape16x9 || !got.MatchRecap || !got.NativeHUD || !got.VoiceComms {
				t.Fatalf("recap edit = %#v, want landscape recap with native HUD and comms", got)
			}
			if got.KillEffect != KillEffectClean || got.Transition != TransitionCut {
				t.Fatalf("recap garnish = effect %q transition %q, want clean/cut", got.KillEffect, got.Transition)
			}
			if got.VoiceVolume == nil || *got.VoiceVolume != DefaultRecapVoiceVolume {
				t.Fatalf("recap voice volume = %v, want %v", got.VoiceVolume, DefaultRecapVoiceVolume)
			}
			if got.Intro || got.Outro || got.HookText || got.KillCounter {
				t.Fatalf("recap edit gained Shorts garnish: %#v", got)
			}
			if got.DemoSource != source {
				t.Fatalf("demo source = %q, want %q", got.DemoSource, source)
			}
			if err := got.Validate(); err != nil {
				t.Fatalf("Validate error = %v", err)
			}
		})
	}
}

func TestNormalizeEditRequestDefaultsUnsetFields(t *testing.T) {
	got := NormalizeEditRequest(EditRequest{Intro: true})
	want := EditRequest{
		Format:        FormatShort9x16,
		KillEffect:    KillEffectPunchIn,
		Transition:    TransitionFlash,
		Intro:         true,
		CoverStrategy: CoverStrategyGenerated,
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("edit request = %#v, want %#v", got, want)
	}
}

func TestEditRequestValidateRejectsUnknownFields(t *testing.T) {
	cases := []struct {
		name string
		req  EditRequest
		want string
	}{
		{name: "format", req: EditRequest{Format: "square", KillEffect: KillEffectPunchIn, Transition: TransitionFlash}, want: "unknown render format"},
		{name: "effect", req: EditRequest{Format: FormatShort9x16, KillEffect: "explode", Transition: TransitionFlash}, want: "unknown kill effect"},
		{name: "transition", req: EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: "spin"}, want: "unknown transition"},
		{name: "cover strategy", req: EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash, CoverStrategy: "uploaded"}, want: "unknown cover strategy"},
		{name: "centered killfeed landscape", req: EditRequest{Format: FormatLandscape16x9, KillEffect: KillEffectClean, Transition: TransitionCut, CenteredKillfeed: true}, want: "centered killfeed needs"},
		{
			name: "intro text too long",
			req: EditRequest{
				Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash,
				IntroText: strings.Repeat("a", 81),
			},
			want: "intro text exceeds 80 characters",
		},
		{
			name: "outro text too long",
			req: EditRequest{
				Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash,
				OutroText: strings.Repeat("a", 81),
			},
			want: "outro text exceeds 80 characters",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := tc.req.Validate()
			if err == nil {
				t.Fatal("Validate error = nil, want error")
			}
			if !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error = %q, want %q", err.Error(), tc.want)
			}
		})
	}
}

func TestEditRequestValidateAcceptsViralStyles(t *testing.T) {
	cases := []EditRequest{
		{Format: FormatShort9x16, KillEffect: KillEffectShake, Transition: TransitionGlitch},
		{Format: FormatLandscape16x9, KillEffect: KillEffectGlitch, Transition: TransitionZoomWhip},
	}
	for _, req := range cases {
		if err := req.Validate(); err != nil {
			t.Fatalf("Validate(%#v) = %v, want nil", req, err)
		}
	}
}

func TestEditRequestValidateVoiceVolume(t *testing.T) {
	ok := 0.85
	bad := 1.5
	neg := -0.1
	mute := 0.0
	tests := []struct {
		name    string
		volume  *float64
		wantErr string
	}{
		{name: "unset", volume: nil},
		{name: "default", volume: &ok},
		{name: "mute", volume: &mute},
		{name: "above one", volume: &bad, wantErr: "voice volume must be between 0 and 1"},
		{name: "negative", volume: &neg, wantErr: "voice volume must be between 0 and 1"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash, VoiceVolume: tt.volume}
			err := req.Validate()
			if tt.wantErr == "" {
				if err != nil {
					t.Fatalf("Validate error = %v, want nil", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("Validate error = %v, want %q", err, tt.wantErr)
			}
		})
	}
}

func TestEditRequestDemoSourceRoundTrip(t *testing.T) {
	validWire := func(source string) []byte {
		body := map[string]any{
			"format":         FormatLandscape16x9,
			"killEffect":     KillEffectClean,
			"transition":     TransitionCut,
			"intro":          false,
			"outro":          false,
			"hook_text":      false,
			"kill_counter":   false,
			"match_recap":    true,
			"voice_comms":    true,
			"native_hud":     true,
			"cover_strategy": CoverStrategyGenerated,
		}
		if source != "" {
			body["demo_source"] = source
		}
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	tests := []struct {
		name    string
		source  string
		raw     string
		want    string
		wantErr string
	}{
		{name: "premier", source: DemoSourcePremier, want: DemoSourcePremier},
		{name: "professional", source: DemoSourceProfessional, want: DemoSourceProfessional},
		{name: "faceit", source: DemoSourceFACEIT, want: DemoSourceFACEIT},
		{name: "omitted", want: ""},
		{name: "unknown demo source", raw: `{"format":"landscape-16x9","killEffect":"clean","transition":"cut","demo_source":"esea"}`, wantErr: "unknown demo source"},
		{name: "unknown overlay theme", raw: `{"format":"landscape-16x9","killEffect":"clean","transition":"cut","overlay_theme":"cyber"}`, wantErr: "unknown overlay theme"},
		{name: "HUD design outside a Full Demo", raw: `{"format":"landscape-16x9","killEffect":"clean","transition":"cut","overlay_theme":"hud"}`, wantErr: "only for a Full Demo"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			raw := []byte(tc.raw)
			if len(raw) == 0 {
				raw = validWire(tc.source)
			}
			var req EditRequest
			if err := json.Unmarshal(raw, &req); err != nil {
				t.Fatalf("unmarshal: %v", err)
			}
			req = NormalizeEditRequest(req)
			err := req.Validate()
			if tc.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("Validate error = %v, want %q", err, tc.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("Validate error = %v", err)
			}
			if req.DemoSource != tc.want {
				t.Fatalf("demo source = %q, want %q", req.DemoSource, tc.want)
			}
			encoded, err := json.Marshal(req)
			if err != nil {
				t.Fatal(err)
			}
			var round EditRequest
			if err := json.Unmarshal(encoded, &round); err != nil {
				t.Fatal(err)
			}
			round = NormalizeEditRequest(round)
			if round.DemoSource != tc.want {
				t.Fatalf("round-trip demo source = %q, want %q", round.DemoSource, tc.want)
			}
		})
	}
}

func TestEditRequestValidateAcceptsTextAtMaxLength(t *testing.T) {
	req := EditRequest{
		Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash,
		IntroText: strings.Repeat("a", 80),
		OutroText: strings.Repeat("b", 80),
	}
	if err := req.Validate(); err != nil {
		t.Fatalf("Validate error = %v, want nil at the 80-char limit", err)
	}
}

func TestNormalizeEditRequestDropsTheCenteredKillfeedFromADeathReel(t *testing.T) {
	if NormalizeEditRequest(EditRequest{Format: FormatShort9x16, DeathReel: true, CenteredKillfeed: true}).CenteredKillfeed {
		t.Fatal("a death reel kept the centered killfeed; its clips have no kills to draw")
	}
	if !NormalizeEditRequest(EditRequest{Format: FormatShort9x16, CenteredKillfeed: true}).CenteredKillfeed {
		t.Fatal("a kill Short lost the centered killfeed")
	}
}

func TestNormalizeEditRequestPersistsAffiliateFamilyWithStyle(t *testing.T) {
	legacy := NormalizeEditRequest(EditRequest{
		Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash,
		KeyDropStyle: "classic", KeyDropCode: "zackcsgo",
	})
	if legacy.KeyDropFamily != "KEYDROP" {
		t.Fatalf("legacy family = %q, want KEYDROP", legacy.KeyDropFamily)
	}
	skins := NormalizeEditRequest(EditRequest{
		Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash,
		KeyDropFamily: "csgoskins", KeyDropStyle: "classic", KeyDropCode: "skins",
	})
	if skins.KeyDropFamily != "CSGOSKINS" {
		t.Fatalf("skins family = %q, want CSGOSKINS", skins.KeyDropFamily)
	}
	if err := skins.Validate(); err != nil {
		t.Fatalf("CSGOSKINS classic Validate = %v", err)
	}
	wrong := EditRequest{
		Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash,
		KeyDropFamily: "CSGOSKINS", KeyDropStyle: "tigerr",
	}
	if err := NormalizeEditRequest(wrong).Validate(); err == nil || !strings.Contains(err.Error(), "csgoskins") {
		t.Fatalf("CSGOSKINS tigerr Validate = %v, want family-scoped error", err)
	}
}

func TestNormalizeEditRequestTrimsBookendTextWithoutEnablingBookends(t *testing.T) {
	got := NormalizeEditRequest(EditRequest{IntroText: "  Watch this ace  ", OutroText: "  follow for more  "})
	if got.IntroText != "Watch this ace" || got.OutroText != "follow for more" {
		t.Fatalf("bookend text = %q / %q, want trimmed", got.IntroText, got.OutroText)
	}
	if got.Intro || got.Outro {
		t.Fatalf("bookend bools = %v / %v, want false: setting text must not enable the bookend", got.Intro, got.Outro)
	}
}

func TestEditRequestValidateSeparateShortsOnlyForPlays(t *testing.T) {
	base := EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash, SeparateShorts: true}
	if err := base.Validate(); err != nil {
		t.Fatalf("separate Shorts of plays rejected: %v", err)
	}
	death := base
	death.DeathReel = true
	recap := base
	recap.MatchRecap = true
	for name, req := range map[string]EditRequest{"death reel": death, "match recap": recap} {
		if err := req.Validate(); err == nil {
			t.Errorf("%s with separate Shorts was accepted", name)
		}
	}
}

func TestEditRequestValidateWorldOverlayOnlyForPlays(t *testing.T) {
	plays := EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash, PlayerLabels: true, GrenadeTrails: true}
	death := plays
	death.DeathReel = true
	for name, req := range map[string]EditRequest{"plays": plays, "death reel": death} {
		if err := req.Validate(); err != nil {
			t.Errorf("%s with player labels rejected: %v", name, err)
		}
	}
	recap := EditRequest{Format: FormatLandscape16x9, KillEffect: KillEffectClean, Transition: TransitionCut, MatchRecap: true}
	if err := recap.Validate(); err != nil {
		t.Fatalf("plain match recap rejected: %v", err)
	}
	recap.GrenadeTrails = true
	if err := recap.Validate(); err == nil {
		t.Error("match recap with grenade trails was accepted")
	}
}

func TestNormalizeAndValidateHookModesAndVariants(t *testing.T) {
	legacy := NormalizeEditRequest(EditRequest{HookText: true})
	if !legacy.HookText || legacy.HookMode != "" || len(legacy.HookVariants) != 0 {
		t.Fatalf("legacy HookText changed: %+v", legacy)
	}

	textHook := NormalizeEditRequest(EditRequest{HookMode: " TEXT "})
	if textHook.HookMode != HookModeText || !textHook.HookText {
		t.Fatalf("text hook = %+v, want HookMode=%q HookText=true", textHook, HookModeText)
	}

	bestKillHook := NormalizeEditRequest(EditRequest{HookMode: HookModeBestKill, HookText: true})
	if bestKillHook.HookMode != HookModeBestKill || bestKillHook.HookText {
		t.Fatalf("best_kill hook = %+v, want HookMode=%q HookText=false", bestKillHook, HookModeBestKill)
	}

	singleVariant := NormalizeEditRequest(EditRequest{HookVariants: []string{"none", "none"}})
	if singleVariant.HookMode != HookModeNone || len(singleVariant.HookVariants) != 0 || singleVariant.HookText {
		t.Fatalf("single hook variant = %+v, want collapsed to HookMode=none", singleVariant)
	}

	multi := NormalizeEditRequest(EditRequest{HookVariants: []string{"none", "BEST_KILL", "text", "none"}})
	if len(multi.HookVariants) != 3 || multi.HookMode != "" || multi.HookText {
		t.Fatalf("multi hook variants = %+v, want 3 distinct variants", multi)
	}
	if err := multi.Validate(); err != nil {
		t.Fatalf("valid hook_variants failed: %v", err)
	}

	invalidCases := []struct {
		name string
		req  EditRequest
	}{
		{name: "unknown hook", req: EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash, HookMode: "bogus"}},
		{name: "unknown variant", req: EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash, HookVariants: []string{"none", "bogus"}}},
		{name: "separate shorts with hook_variants", req: EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash, SeparateShorts: true, HookVariants: []string{"none", "text"}}},
		{name: "death reel with hook_variants", req: EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash, DeathReel: true, HookVariants: []string{"none", "text"}}},
		{name: "match recap with hook_variants", req: EditRequest{Format: FormatLandscape16x9, KillEffect: KillEffectClean, Transition: TransitionCut, MatchRecap: true, HookVariants: []string{"none", "text"}}},
		{name: "hook and hook_variants", req: EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash, HookMode: HookModeText, HookVariants: []string{"none", "text"}}},
		{name: "duplicate hook_variants", req: EditRequest{Format: FormatShort9x16, KillEffect: KillEffectPunchIn, Transition: TransitionFlash, HookVariants: []string{"none", "none"}}},
	}
	for _, tc := range invalidCases {
		t.Run(tc.name, func(t *testing.T) {
			if err := tc.req.Validate(); err == nil {
				t.Fatalf("%s unexpectedly passed Validate", tc.name)
			}
		})
	}
}
