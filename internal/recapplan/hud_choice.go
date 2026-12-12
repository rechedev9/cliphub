package recapplan

import "github.com/rechedev9/cliphub/internal/customhud"

func (o *Options) ChooseHUD(themeID string) error {
	if themeID == "" {
		o.Capture.HUDProfile = NativeHUDProfile
		o.Overlays.HUDTheme = ""
		o.Overlays.HUDPortrait = nil
		o.Capture.ClipHubRadar = false
		return nil
	}
	if err := customhud.ValidateTheme(themeID); err != nil {
		return err
	}
	theme, _ := customhud.Lookup(themeID)
	previous, _ := customhud.Lookup(o.Overlays.HUDTheme)
	if theme.Layout == "tournament" && previous.Layout != theme.Layout {
		o.Capture.ClipHubRadar = true
	}
	o.Capture.HUDProfile = customhud.CaptureProfile
	o.Overlays.HUDTheme = themeID
	if !theme.Portrait {
		o.Overlays.HUDPortrait = nil
	}
	return nil
}
