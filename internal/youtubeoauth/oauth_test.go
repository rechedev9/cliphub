package youtubeoauth

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

type testSealer struct{}

func (testSealer) Protect(plaintext, _ []byte) ([]byte, error) {
	out := make([]byte, len(plaintext))
	for i, b := range plaintext {
		out[i] = b ^ 0x5a
	}
	return out, nil
}

func (testSealer) Unprotect(ciphertext, _ []byte) ([]byte, error) {
	out := make([]byte, len(ciphertext))
	for i, b := range ciphertext {
		out[i] = b ^ 0x5a
	}
	return out, nil
}

func TestCodeChallengeS256AndReadOnlyScopes(t *testing.T) {
	verifier := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	sum := sha256.Sum256([]byte(verifier))
	want := base64.RawURLEncoding.EncodeToString(sum[:])
	if got := CodeChallengeS256(verifier); got != want {
		t.Fatalf("CodeChallengeS256 = %q, want %q", got, want)
	}
	for _, sc := range ReadOnlyScopes {
		if strings.Contains(sc, "upload") || strings.Contains(sc, "force-ssl") {
			t.Fatalf("forbidden write scope in ReadOnlyScopes: %q", sc)
		}
	}
}

func TestStartConnectRequiresClientID(t *testing.T) {
	svc, err := NewService(Options{
		StorePath: filepath.Join(t.TempDir(), "youtube-oauth.json"),
		Sealer:    testSealer{},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.StartConnect(context.Background(), ConnectRequest{}); !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("StartConnect() err = %v, want ErrNotConfigured", err)
	}
}

func TestLoopbackPKCEConnectRefreshStatsAndDisconnect(t *testing.T) {
	var tokenCalls atomic.Int32
	var gotVerifier string
	var gotRefreshToken string
	currentTime := time.Date(2026, 12, 8, 18, 0, 0, 0, time.UTC)

	googleMux := http.NewServeMux()
	googleMux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		n := tokenCalls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		switch r.Form.Get("grant_type") {
		case "authorization_code":
			gotVerifier = r.Form.Get("code_verifier")
			if r.Form.Get("code") != "auth-code-123" {
				http.Error(w, `{"error":"invalid_grant"}`, http.StatusBadRequest)
				return
			}
			_, _ = w.Write([]byte(`{"access_token":"access-v1","refresh_token":"refresh-v1","token_type":"Bearer","expires_in":300,"scope":"https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly"}`))
		case "refresh_token":
			gotRefreshToken = r.Form.Get("refresh_token")
			if n < 2 {
				http.Error(w, `{"error":"unexpected"}`, http.StatusBadRequest)
				return
			}
			_, _ = w.Write([]byte(`{"access_token":"access-v2","token_type":"Bearer","expires_in":3600}`))
		default:
			http.Error(w, `{"error":"unsupported_grant_type"}`, http.StatusBadRequest)
		}
	})
	googleMux.HandleFunc("/youtube/v3/channels", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer access-v1" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		_, _ = w.Write([]byte(`{"items":[{"id":"UC123","snippet":{"title":"RecheCS"}}]}]}`[:len(`{"items":[{"id":"UC123","snippet":{"title":"RecheCS"}}]}`)]))
	})
	googleMux.HandleFunc("/youtube/v3/videos", func(w http.ResponseWriter, r *http.Request) {
		auth := r.Header.Get("Authorization")
		if auth != "Bearer access-v1" && auth != "Bearer access-v2" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		id := r.URL.Query().Get("id")
		if id == "missing0000" {
			_, _ = w.Write([]byte(`{"items":[]}`))
			return
		}
		_, _ = w.Write([]byte(`{"items":[{"snippet":{"publishedAt":"2026-12-01T12:00:00Z"},"statistics":{"viewCount":"4210","likeCount":"315","commentCount":"27"}}]}`))
	})
	googleMux.HandleFunc("/youtubeanalytics/v2/reports", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer access-v2" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		_, _ = w.Write([]byte(`{"rows":[[68.4]]}`))
	})

	fakeGoogle := httptest.NewServer(googleMux)
	defer fakeGoogle.Close()

	storePath := filepath.Join(t.TempDir(), "youtube-oauth.json")
	svc, err := NewService(Options{
		StorePath:        storePath,
		Sealer:           testSealer{},
		AuthURL:          fakeGoogle.URL + "/auth",
		TokenURL:         fakeGoogle.URL + "/token",
		DataAPIBase:      fakeGoogle.URL + "/youtube/v3",
		AnalyticsAPIBase: fakeGoogle.URL + "/youtubeanalytics/v2",
		Now:              func() time.Time { return currentTime },
	})
	if err != nil {
		t.Fatal(err)
	}

	res, err := svc.StartConnect(context.Background(), ConnectRequest{ClientID: "client-id-1"})
	if err != nil {
		t.Fatalf("StartConnect error = %v", err)
	}
	parsedAuth, err := url.Parse(res.AuthURL)
	if err != nil {
		t.Fatal(err)
	}
	q := parsedAuth.Query()
	if q.Get("code_challenge_method") != "S256" || q.Get("code_challenge") == "" {
		t.Fatalf("missing PKCE challenge in auth URL: %s", res.AuthURL)
	}
	if !strings.Contains(q.Get("scope"), ScopeYouTubeReadonly) || strings.Contains(q.Get("scope"), "upload") {
		t.Fatalf("unexpected scopes in auth URL: %q", q.Get("scope"))
	}

	badResp, err := http.Get(res.RedirectURI + "?state=wrong&code=auth-code-123")
	if err != nil {
		t.Fatal(err)
	}
	_ = badResp.Body.Close()
	if badResp.StatusCode != http.StatusBadRequest {
		t.Fatalf("bad state status = %d, want 400", badResp.StatusCode)
	}

	res, err = svc.StartConnect(context.Background(), ConnectRequest{})
	if err != nil {
		t.Fatalf("StartConnect(retry) error = %v", err)
	}
	parsedAuth, _ = url.Parse(res.AuthURL)
	state := parsedAuth.Query().Get("state")
	challenge := parsedAuth.Query().Get("code_challenge")

	goodResp, err := http.Get(res.RedirectURI + "?state=" + url.QueryEscape(state) + "&code=auth-code-123")
	if err != nil {
		t.Fatal(err)
	}
	_ = goodResp.Body.Close()
	if goodResp.StatusCode != http.StatusOK {
		t.Fatalf("callback status = %d, want 200", goodResp.StatusCode)
	}
	if CodeChallengeS256(gotVerifier) != challenge {
		t.Fatalf("code_verifier %q did not match challenge %q", gotVerifier, challenge)
	}

	rawOnDisk, err := os.ReadFile(storePath)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(rawOnDisk, []byte("access-v1")) || bytes.Contains(rawOnDisk, []byte("refresh-v1")) {
		t.Fatal("plaintext OAuth tokens leaked into youtube-oauth.json")
	}

	st := svc.Status(context.Background())
	if !st.Connected || st.ChannelTitle != "RecheCS" || st.ChannelID != "UC123" || st.ClientIDSource != "settings" {
		t.Fatalf("Status after connect = %+v", st)
	}

	currentTime = currentTime.Add(10 * time.Minute)
	stats, err := svc.FetchVideoStats(context.Background(), "dQw4w9WgXcQ")
	if err != nil {
		t.Fatalf("FetchVideoStats error = %v", err)
	}
	if gotRefreshToken != "refresh-v1" || tokenCalls.Load() != 2 {
		t.Fatalf("expected token refresh; refresh=%q calls=%d", gotRefreshToken, tokenCalls.Load())
	}
	if stats.ViewCount != 4210 || stats.LikeCount != 315 || stats.CommentCount != 27 {
		t.Fatalf("stats = %+v", stats)
	}
	if stats.AvgViewPercentage == nil || *stats.AvgViewPercentage != 68.4 {
		t.Fatalf("AvgViewPercentage = %v, want 68.4", stats.AvgViewPercentage)
	}

	if _, err := svc.FetchVideoStats(context.Background(), "missing0000"); !errors.Is(err, ErrVideoNotFound) {
		t.Fatalf("FetchVideoStats(missing) err = %v, want ErrVideoNotFound", err)
	}

	if err := svc.Disconnect(context.Background()); err != nil {
		t.Fatalf("Disconnect error = %v", err)
	}
	if st := svc.Status(context.Background()); st.Connected {
		t.Fatalf("Status after disconnect = %+v, want disconnected", st)
	}
}
