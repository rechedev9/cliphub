package obs

import (
	"os"
	"strings"
	"testing"
)

func TestWebFailureReasonMatchesTheGoMarkers(t *testing.T) {
	b, err := os.ReadFile("../../web/lib/api/failure-reason.ts")
	if err != nil {
		t.Fatal(err)
	}
	source := string(b)
	for _, marker := range []string{
		PrefixCancelled,
		PrefixCaptureIncompatible,
		PhraseHLAEHook,
		prefixInterrupted,
		prefixDemoIncompatible,
		prefixPOVDemo,
		prefixTruncatedDemo,
		prefixUnplayableStart,
		prefixRecordingNotReusable,
		phraseObserverTarget,
		phraseDriftedFrom,
		phraseDoesNotMatch,
	} {
		if !strings.Contains(source, "'"+marker+"'") {
			t.Errorf("web/lib/api/failure-reason.ts has no '%s'; keep it in step with internal/obs/class.go", marker)
		}
	}
}
