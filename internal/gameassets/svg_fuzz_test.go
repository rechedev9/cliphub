package gameassets

import (
	"bytes"
	"strings"
	"testing"
)

func FuzzSanitizeSVG(f *testing.F) {
	f.Add([]byte(`<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><script>x()</script><g fill="url(#a)"><path d="M0 0"/></g><style>a{fill:red}</style></svg>`))
	f.Add([]byte(`<svg><use href="#a"/><a href="javascript:x()">t</a></svg>`))
	f.Fuzz(func(t *testing.T, src []byte) {
		clean, err := SanitizeSVG(src)
		if err != nil {
			return
		}
		if lower := strings.ToLower(string(clean)); strings.Contains(lower, "<script") || strings.Contains(lower, "<foreignobject") {
			t.Fatalf("active content survives: %q", clean)
		}
		again, err := SanitizeSVG(clean)
		if err != nil {
			t.Fatalf("the clean SVG is refused: %v\n%q", err, clean)
		}
		if !bytes.Equal(clean, again) {
			t.Fatalf("a second pass changes the SVG:\n%q\n%q", clean, again)
		}
	})
}
