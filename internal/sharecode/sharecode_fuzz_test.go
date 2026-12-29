package sharecode

import "testing"

func FuzzDecode(f *testing.F) {
	f.Add("CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK")
	f.Add("GADqfjjyJ8cSP2rsmZRoTO2xK")
	f.Add("CSGO-99999-99999-99999-99999-99999")
	f.Fuzz(func(t *testing.T, code string) {
		m, err := Decode(code)
		if err != nil {
			return
		}
		again, err := Decode(Encode(m))
		if err != nil || again != m {
			t.Fatalf("Decode(Encode(%+v)) = %+v, %v", m, again, err)
		}
	})
}
