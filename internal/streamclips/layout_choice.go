package streamclips

import "fmt"

const LastLayoutKey = "preferences/stream-layout.json"

type LayoutChoice struct {
	Variant string `json:"variant"`
}

func NewEditPlan(variant string) EditPlan {
	plan := DefaultEditPlan()
	if _, ok := VariantByName(variant); ok {
		plan.Variant = variant
	}
	return plan
}

func RemembersLayout(variant string) bool {
	_, ok := VariantByName(variant)
	return ok && variant != VariantStreamerLandscape16x9
}

func ValidateLayout(variant string) error {
	if variant == "" || RemembersLayout(variant) {
		return nil
	}
	if _, ok := VariantByName(variant); !ok {
		return unknownVariantError(variant)
	}
	return fmt.Errorf("a new stream cannot start with the %q layout; import it without variant and pass the layout to the render", variant)
}
