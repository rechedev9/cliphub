package streamclips

const LastLayoutKey = "preferences/stream-layout.json"

type LayoutChoice struct {
	Variant string `json:"variant"`
}

func NewEditPlan(variant string) EditPlan {
	plan := DefaultEditPlan()
	layout, ok := VariantByName(variant)
	if !ok {
		return plan
	}
	plan.Variant = layout.Name
	plan.GameplayCrop = layout.DefaultGameplayCrop
	if !layout.FullFrame {
		plan.FaceCrop = layout.DefaultFaceCrop
	}
	return plan
}

func RemembersLayout(variant string) bool {
	_, ok := VariantByName(variant)
	return ok && variant != VariantStreamerLandscape16x9
}

func ValidateLayout(variant string) error {
	if _, ok := VariantByName(variant); variant != "" && !ok {
		return unknownVariantError(variant)
	}
	return nil
}
