package telemetry

import (
	"strings"
)

func FilterLogExcerpt(text string, limit int) string {
	text = filterDiagnosticMessage(strings.ToValidUTF8(text, ""), maxDiagnosticInput)
	if len(text) <= limit {
		return text
	}
	tail := fitDiagnosticBytes(text, limit, true)
	if _, rest, found := strings.Cut(tail, "\n"); found {
		return rest
	}
	return tail
}
