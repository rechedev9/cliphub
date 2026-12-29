package httpapi

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/go-chi/chi/v5"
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

func TestRoutesThatWriteToTheLibraryBlockAMove(t *testing.T) {
	activity := NewActivity(nil)
	h := NewHandlers(newFakeRepo(), newFakeStorage(), &fakeQueue{}, WithCapabilities(Capabilities{Activity: activity}))
	router, ok := Routes(h).(chi.Routes)
	if !ok {
		t.Fatal("routes are not a chi router")
	}
	pending := map[string]bool{
		"/api/library/matches/{id}/voice":           true,
		"/api/editor/assets":                        true,
		"/api/editor/assets/import":                 true,
		"/api/library/voice/recordings/{id}/attach": true,
		"/api/library/document-uploads":             true,
		"/api/library/import-package":               true,
		"/api/faceit/matches/{roomId}/import":       true,
	}
	err := chi.Walk(router, func(method, route string, _ http.Handler, middlewares ...func(http.Handler) http.Handler) error {
		if method != http.MethodPost || !pending[route] {
			return nil
		}
		var during []string
		probe := chi.Chain(middlewares...).HandlerFunc(func(http.ResponseWriter, *http.Request) { during = activity.busy() })
		probe.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(method, "http://127.0.0.1/", nil))
		if !slices.Equal(during, []string{"import"}) {
			t.Errorf("%s: busy = %v, want import", route, during)
		}
		delete(pending, route)
		return nil
	})
	if err != nil || len(pending) != 0 {
		t.Fatalf("walk: %v, routes not found: %v", err, pending)
	}
}
