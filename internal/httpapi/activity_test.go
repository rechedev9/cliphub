package httpapi

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
)

func TestActivityReportsQueuedWorkAndImportsBeingServed(t *testing.T) {
	activity := NewActivity(func() []string { return []string{"render"} })
	var during []string
	handler := activity.track("import")(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		during = activity.busy()
	}))

	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, "/api/jobs", nil))

	if want := []string{"import", "render"}; !slices.Equal(during, want) {
		t.Fatalf("busy while importing = %v, want %v", during, want)
	}
	if want := []string{"render"}; !slices.Equal(activity.busy(), want) {
		t.Fatalf("busy after importing = %v, want %v", activity.busy(), want)
	}
}
