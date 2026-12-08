package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"testing"

	"github.com/klauspost/compress/zstd"

	"github.com/rechedev9/cliphub/internal/parser"
)

type rewriteHostTransport struct {
	target *url.URL
	base   http.RoundTripper
}

func (rt rewriteHostTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	clone.URL.Scheme = rt.target.Scheme
	clone.URL.Host = rt.target.Host
	return rt.base.RoundTrip(clone)
}

func validTestDemoBytes(t *testing.T) []byte {
	t.Helper()
	buf := make([]byte, parser.DemoHeaderLen+16)
	copy(buf, []byte("PBDEMS2\x00"))
	return buf
}

func TestSSRFGuardsBlockLocalAndPrivateTargets(t *testing.T) {
	for _, raw := range []string{
		"",
		"http://example.com/match.dem",
		"file:///etc/passwd",
		"https://user:pass@example.com/match.dem",
		"https://localhost/match.dem",
		"https://sub.localhost/match.dem",
		"https://127.0.0.1/match.dem",
		"https://[::1]/match.dem",
		"https://10.0.0.1/match.dem",
		"https://172.16.0.1/match.dem",
		"https://192.168.1.1/match.dem",
		"https://169.254.169.254/latest/meta-data",
		"https://100.64.0.1/match.dem",
		"https://example.com/match.dem#frag",
	} {
		if _, err := parseDemoImportURL(raw); err == nil {
			t.Fatalf("expected parseDemoImportURL(%q) to fail", raw)
		}
	}

	for _, addr := range []string{"127.0.0.1", "::1", "::ffff:127.0.0.1", "10.0.0.5", "172.16.1.1", "192.168.0.1", "169.254.169.254", "fe80::1", "100.64.0.1", "fc00::1"} {
		ip := netip.MustParseAddr(addr)
		if isPublicRoutableAddr(ip) {
			t.Fatalf("expected %s to be blocked", addr)
		}
	}
	if !isPublicRoutableAddr(netip.MustParseAddr("93.184.216.34")) {
		t.Fatal("expected public IPv4 to be allowed")
	}

	safeClient := newSafeDemoURLClient()
	req, err := http.NewRequest(http.MethodGet, "https://127.0.0.1:443/match.dem", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := safeClient.Do(req); !errors.Is(err, errDemoURLBlocked) {
		t.Fatalf("expected safe client to block loopback dial, got %v", err)
	}
}

func TestImportDemoURLSupportsDemAndZst(t *testing.T) {
	plainDemo := validTestDemoBytes(t)
	enc, err := zstd.NewWriter(nil)
	if err != nil {
		t.Fatal(err)
	}
	zstDemo := enc.EncodeAll(plainDemo, nil)
	_ = enc.Close()

	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/match.dem":
			_, _ = w.Write(plainDemo)
		case "/1-abc.dem.zst":
			_, _ = w.Write(zstDemo)
		case "/bad.txt":
			_, _ = w.Write([]byte("not a cs2 demo"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	targetURL, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	prev := demoURLClient
	demoURLClient = &http.Client{
		Transport: rewriteHostTransport{target: targetURL, base: srv.Client().Transport},
	}
	t.Cleanup(func() { demoURLClient = prev })

	repo := newFakeRepo()
	queue := &fakeQueue{}
	h := NewHandlers(repo, newFakeStorage(), queue)
	router := Routes(h)

	for _, tc := range []struct {
		name     string
		path     string
		wantCode int
		wantFile string
	}{
		{name: "plain dem", path: "/match.dem", wantCode: http.StatusCreated, wantFile: "match.dem"},
		{name: "zst dem", path: "/1-abc.dem.zst", wantCode: http.StatusCreated, wantFile: "1-abc.dem"},
		{name: "bad file", path: "/bad.txt", wantCode: http.StatusBadRequest},
	} {
		t.Run(tc.name, func(t *testing.T) {
			body, _ := json.Marshal(map[string]string{"url": "https://demos.example" + tc.path})
			req := httptest.NewRequest(http.MethodPost, "/api/demos/import-url", bytes.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != tc.wantCode {
				t.Fatalf("status = %d, want %d body=%s", rec.Code, tc.wantCode, rec.Body.String())
			}
			if tc.wantCode == http.StatusCreated {
				var out struct {
					ID       string `json:"id"`
					Status   string `json:"status"`
					FileName string `json:"file_name"`
				}
				if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
					t.Fatal(err)
				}
				if out.ID == "" || out.Status != "queued" || out.FileName != tc.wantFile {
					t.Fatalf("unexpected response = %+v", out)
				}
			}
		})
	}
}
