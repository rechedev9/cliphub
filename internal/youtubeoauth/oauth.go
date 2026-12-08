package youtubeoauth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/rechedev9/cliphub/internal/filecommit"
	"github.com/rechedev9/cliphub/internal/secretbox"
)

const (
	ScopeYouTubeReadonly     = "https://www.googleapis.com/auth/youtube.readonly"
	ScopeYTAnalyticsReadonly = "https://www.googleapis.com/auth/yt-analytics.readonly"

	DefaultAuthURL         = "https://accounts.google.com/o/oauth2/v2/auth"
	DefaultTokenURL        = "https://oauth2.googleapis.com/token"
	DefaultDataAPIBase     = "https://www.googleapis.com/youtube/v3"
	DefaultAnalyticsBase   = "https://youtubeanalytics.googleapis.com/v2"
	defaultConnectTimeout  = 5 * time.Minute
	tokenRefreshSkew       = 60 * time.Second
	maxHTTPResponseBytes   = 2 << 20
	sealedFormatVersion    = 1
	sealedEncoding         = "dpapi-base64"
	tokenFileEntropy       = "cliphub-studio-youtube-oauth-v1"
	ClientIDEnvVar         = "ZV_YOUTUBE_CLIENT_ID"
	ClientSecretEnvVar     = "ZV_YOUTUBE_CLIENT_SECRET"
)

var ReadOnlyScopes = []string{
	ScopeYouTubeReadonly,
	ScopeYTAnalyticsReadonly,
}

var (
	ErrNotConfigured  = errors.New("youtube oauth client id is not configured")
	ErrNotConnected   = errors.New("youtube account is not connected")
	ErrVideoNotFound  = errors.New("youtube video not found")
	ErrTokenRejected  = errors.New("youtube token rejected")
)

type Options struct {
	StorePath        string
	Sealer           secretbox.Sealer
	EnvClientID      string
	EnvClientSecret  string
	HTTPClient       *http.Client
	AuthURL          string
	TokenURL         string
	DataAPIBase      string
	AnalyticsAPIBase string
	ConnectTimeout   time.Duration
	Now              func() time.Time
}

type Status struct {
	Connected          bool       `json:"connected"`
	Connecting         bool       `json:"connecting"`
	ClientIDConfigured bool       `json:"client_id_configured"`
	ClientIDSource     string     `json:"client_id_source,omitempty"`
	ClientID           string     `json:"client_id,omitempty"`
	ChannelID          string     `json:"channel_id,omitempty"`
	ChannelTitle       string     `json:"channel_title,omitempty"`
	Scopes             []string   `json:"scopes,omitempty"`
	ExpiresAt          *time.Time `json:"expires_at,omitempty"`
	LastError          string     `json:"last_error,omitempty"`
}

type ConnectRequest struct {
	ClientID     string `json:"client_id,omitempty"`
	ClientSecret string `json:"client_secret,omitempty"`
}

type ConnectResult struct {
	AuthURL     string    `json:"auth_url"`
	RedirectURI string    `json:"redirect_uri"`
	ExpiresAt   time.Time `json:"expires_at"`
}

type sealedEnvelope struct {
	Version    int    `json:"version"`
	Encoding   string `json:"encoding"`
	Ciphertext string `json:"ciphertext"`
}

type storedPayload struct {
	AccessToken  string    `json:"access_token,omitempty"`
	RefreshToken string    `json:"refresh_token,omitempty"`
	TokenType    string    `json:"token_type,omitempty"`
	ExpiresAt    time.Time `json:"expires_at,omitempty"`
	Scopes       []string  `json:"scopes,omitempty"`
	ChannelID    string    `json:"channel_id,omitempty"`
	ChannelTitle string    `json:"channel_title,omitempty"`
	ClientID     string    `json:"client_id,omitempty"`
	ClientSecret string    `json:"client_secret,omitempty"`
}

type pendingFlow struct {
	state        string
	verifier     string
	redirectURI  string
	clientID     string
	clientSecret string
	expiresAt    time.Time
	listener     net.Listener
	server       *http.Server
	cancel       context.CancelFunc
}

type Service struct {
	storePath        string
	sealer           secretbox.Sealer
	envClientID      string
	envClientSecret  string
	httpClient       *http.Client
	authURL          string
	tokenURL         string
	dataAPIBase      string
	analyticsAPIBase string
	connectTimeout   time.Duration
	now              func() time.Time

	mu         sync.Mutex
	refreshMu  sync.Mutex
	pending    *pendingFlow
	connecting bool
	lastError  string
}

func NewService(opts Options) (*Service, error) {
	storePath := strings.TrimSpace(opts.StorePath)
	if storePath == "" {
		return nil, errors.New("youtube oauth store path is required")
	}
	sealer := opts.Sealer
	if sealer == nil {
		sealer = secretbox.DefaultSealer()
	}
	hc := opts.HTTPClient
	if hc == nil {
		hc = &http.Client{Timeout: 20 * time.Second}
	}
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	connectTimeout := opts.ConnectTimeout
	if connectTimeout <= 0 {
		connectTimeout = defaultConnectTimeout
	}
	return &Service{
		storePath:        storePath,
		sealer:           sealer,
		envClientID:      strings.TrimSpace(opts.EnvClientID),
		envClientSecret:  strings.TrimSpace(opts.EnvClientSecret),
		httpClient:       hc,
		authURL:          firstNonEmpty(strings.TrimSpace(opts.AuthURL), DefaultAuthURL),
		tokenURL:         firstNonEmpty(strings.TrimSpace(opts.TokenURL), DefaultTokenURL),
		dataAPIBase:      strings.TrimRight(firstNonEmpty(strings.TrimSpace(opts.DataAPIBase), DefaultDataAPIBase), "/"),
		analyticsAPIBase: strings.TrimRight(firstNonEmpty(strings.TrimSpace(opts.AnalyticsAPIBase), DefaultAnalyticsBase), "/"),
		connectTimeout:   connectTimeout,
		now:              now,
	}, nil
}

func GenerateCodeVerifier() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate pkce verifier: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

func CodeChallengeS256(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func (s *Service) Status(_ context.Context) Status {
	s.mu.Lock()
	connecting := s.connecting
	lastErr := s.lastError
	payload, loadErr := s.loadLocked()
	s.mu.Unlock()

	if loadErr != nil && lastErr == "" {
		lastErr = loadErr.Error()
	}
	clientID, source := s.resolveClientID(payload)
	out := Status{
		Connected:          payload.RefreshToken != "" || payload.AccessToken != "",
		Connecting:         connecting,
		ClientIDConfigured: clientID != "",
		ClientIDSource:     source,
		ClientID:           clientID,
		ChannelID:          payload.ChannelID,
		ChannelTitle:       payload.ChannelTitle,
		Scopes:             slices.Clone(payload.Scopes),
		LastError:          lastErr,
	}
	if !payload.ExpiresAt.IsZero() {
		exp := payload.ExpiresAt.UTC().Truncate(time.Millisecond)
		out.ExpiresAt = &exp
	}
	return out
}

func (s *Service) StartConnect(ctx context.Context, req ConnectRequest) (ConnectResult, error) {
	if err := ctx.Err(); err != nil {
		return ConnectResult{}, err
	}
	s.mu.Lock()
	payload, loadErr := s.loadLocked()
	if loadErr != nil {
		s.mu.Unlock()
		return ConnectResult{}, loadErr
	}
	reqClientID := strings.TrimSpace(req.ClientID)
	reqClientSecret := strings.TrimSpace(req.ClientSecret)
	if reqClientID != "" {
		payload.ClientID = reqClientID
		if reqClientSecret != "" {
			payload.ClientSecret = reqClientSecret
		} else if payload.ClientID != reqClientID {
			payload.ClientSecret = ""
		}
		if err := s.saveLocked(payload); err != nil {
			s.mu.Unlock()
			return ConnectResult{}, err
		}
	}
	clientID, _ := s.resolveClientID(payload)
	if clientID == "" {
		s.mu.Unlock()
		return ConnectResult{}, ErrNotConfigured
	}
	clientSecret := s.resolveClientSecret(payload)

	s.cancelPendingLocked()

	verifier, err := GenerateCodeVerifier()
	if err != nil {
		s.mu.Unlock()
		return ConnectResult{}, err
	}
	state, err := GenerateCodeVerifier()
	if err != nil {
		s.mu.Unlock()
		return ConnectResult{}, err
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		s.mu.Unlock()
		return ConnectResult{}, fmt.Errorf("listen oauth loopback: %w", err)
	}
	addr, ok := listener.Addr().(*net.TCPAddr)
	if !ok {
		_ = listener.Close()
		s.mu.Unlock()
		return ConnectResult{}, errors.New("unexpected loopback listener address")
	}
	redirectURI := fmt.Sprintf("http://127.0.0.1:%d/oauth2/callback", addr.Port)
	expiresAt := s.now().UTC().Add(s.connectTimeout).Truncate(time.Millisecond)
	flowCtx, cancel := context.WithTimeout(context.Background(), s.connectTimeout)
	flow := &pendingFlow{
		state:        state,
		verifier:     verifier,
		redirectURI:  redirectURI,
		clientID:     clientID,
		clientSecret: clientSecret,
		expiresAt:    expiresAt,
		listener:     listener,
		cancel:       cancel,
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/oauth2/callback", func(w http.ResponseWriter, r *http.Request) {
		s.handleCallback(w, r, flow)
	})
	flow.server = &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}
	s.pending = flow
	s.connecting = true
	s.lastError = ""
	s.mu.Unlock()

	go s.runPendingFlow(flowCtx, flow)

	authURL, err := s.buildAuthURL(clientID, redirectURI, state, CodeChallengeS256(verifier))
	if err != nil {
		s.mu.Lock()
		if s.pending == flow {
			s.cancelPendingLocked()
			s.connecting = false
		}
		s.mu.Unlock()
		return ConnectResult{}, err
	}
	return ConnectResult{
		AuthURL:     authURL,
		RedirectURI: redirectURI,
		ExpiresAt:   expiresAt,
	}, nil
}

func (s *Service) Disconnect(_ context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cancelPendingLocked()
	s.connecting = false
	s.lastError = ""
	if err := os.Remove(s.storePath); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("remove youtube oauth store: %w", err)
	}
	return nil
}

func (s *Service) buildAuthURL(clientID, redirectURI, state, challenge string) (string, error) {
	parsed, err := url.Parse(s.authURL)
	if err != nil {
		return "", fmt.Errorf("invalid auth url: %w", err)
	}
	q := parsed.Query()
	q.Set("client_id", clientID)
	q.Set("redirect_uri", redirectURI)
	q.Set("response_type", "code")
	q.Set("scope", strings.Join(ReadOnlyScopes, " "))
	q.Set("code_challenge", challenge)
	q.Set("code_challenge_method", "S256")
	q.Set("state", state)
	q.Set("access_type", "offline")
	q.Set("prompt", "consent")
	parsed.RawQuery = q.Encode()
	return parsed.String(), nil
}

func (s *Service) runPendingFlow(ctx context.Context, flow *pendingFlow) {
	errCh := make(chan error, 1)
	go func() {
		errCh <- flow.server.Serve(flow.listener)
	}()
	select {
	case <-ctx.Done():
		shutCtx, shutCancel := context.WithTimeout(context.Background(), 2*time.Second)
		_ = flow.server.Shutdown(shutCtx)
		shutCancel()
		<-errCh
		s.mu.Lock()
		if s.pending == flow {
			s.pending = nil
			s.connecting = false
			if errors.Is(ctx.Err(), context.DeadlineExceeded) && s.lastError == "" {
				s.lastError = "La autorización en el navegador caducó. Vuelve a pulsar Conectar con YouTube."
			}
		}
		s.mu.Unlock()
	case <-errCh:
		flow.cancel()
		s.mu.Lock()
		if s.pending == flow {
			s.pending = nil
			s.connecting = false
		}
		s.mu.Unlock()
	}
}

func (s *Service) handleCallback(w http.ResponseWriter, r *http.Request, flow *pendingFlow) {
	defer flow.cancel()
	query := r.URL.Query()
	if oauthErr := strings.TrimSpace(query.Get("error")); oauthErr != "" {
		desc := strings.TrimSpace(query.Get("error_description"))
		msg := "Google rechazó la autorización (" + oauthErr + ")."
		if desc != "" {
			msg = desc
		}
		s.finishFlowError(flow, msg)
		writeCallbackHTML(w, http.StatusBadRequest, "No se pudo conectar YouTube", msg)
		return
	}
	gotState := query.Get("state")
	if subtle.ConstantTimeCompare([]byte(gotState), []byte(flow.state)) != 1 {
		msg := "Estado de autorización no válido."
		s.finishFlowError(flow, msg)
		writeCallbackHTML(w, http.StatusBadRequest, "No se pudo conectar YouTube", msg)
		return
	}
	code := strings.TrimSpace(query.Get("code"))
	if code == "" {
		msg := "Falta el código de autorización en la respuesta de Google."
		s.finishFlowError(flow, msg)
		writeCallbackHTML(w, http.StatusBadRequest, "No se pudo conectar YouTube", msg)
		return
	}
	tok, err := s.exchangeCode(r.Context(), flow.clientID, flow.clientSecret, code, flow.redirectURI, flow.verifier)
	if err != nil {
		s.finishFlowError(flow, err.Error())
		writeCallbackHTML(w, http.StatusBadGateway, "Error al completar la conexión", err.Error())
		return
	}
	channelID, channelTitle := s.fetchChannelInfo(r.Context(), tok.AccessToken)
	s.mu.Lock()
	existing, _ := s.loadLocked()
	next := storedPayload{
		AccessToken:  tok.AccessToken,
		RefreshToken: firstNonEmpty(tok.RefreshToken, existing.RefreshToken),
		TokenType:    tok.TokenType,
		ExpiresAt:    tok.ExpiresAt,
		Scopes:       tok.Scopes,
		ChannelID:    channelID,
		ChannelTitle: channelTitle,
		ClientID:     existing.ClientID,
		ClientSecret: existing.ClientSecret,
	}
	saveErr := s.saveLocked(next)
	if s.pending == flow {
		s.pending = nil
		s.connecting = false
	}
	if saveErr != nil {
		s.lastError = saveErr.Error()
		s.mu.Unlock()
		writeCallbackHTML(w, http.StatusInternalServerError, "Error guardando credenciales", saveErr.Error())
		return
	}
	s.lastError = ""
	s.mu.Unlock()
	writeCallbackHTML(w, http.StatusOK, "YouTube conectado", "Ya puedes cerrar esta pestaña y volver a ClipHub Studio.")
}

func (s *Service) finishFlowError(flow *pendingFlow, msg string) {
	s.mu.Lock()
	if s.pending == flow {
		s.pending = nil
		s.connecting = false
		s.lastError = msg
	}
	s.mu.Unlock()
}

func (s *Service) cancelPendingLocked() {
	if s.pending == nil {
		return
	}
	flow := s.pending
	s.pending = nil
	flow.cancel()
	if flow.server != nil {
		_ = flow.server.Close()
	}
	if flow.listener != nil {
		_ = flow.listener.Close()
	}
}

func (s *Service) resolveClientID(payload storedPayload) (string, string) {
	if s.envClientID != "" {
		return s.envClientID, "env"
	}
	if payload.ClientID != "" {
		return payload.ClientID, "settings"
	}
	return "", ""
}

func (s *Service) resolveClientSecret(payload storedPayload) string {
	if s.envClientID != "" {
		return s.envClientSecret
	}
	return payload.ClientSecret
}

func (s *Service) loadLocked() (storedPayload, error) {
	raw, err := os.ReadFile(s.storePath)
	if errors.Is(err, os.ErrNotExist) {
		return storedPayload{}, nil
	}
	if err != nil {
		return storedPayload{}, fmt.Errorf("read youtube oauth store: %w", err)
	}
	var env sealedEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		return storedPayload{}, fmt.Errorf("decode youtube oauth envelope: %w", err)
	}
	if env.Version != sealedFormatVersion || env.Encoding != sealedEncoding || env.Ciphertext == "" {
		return storedPayload{}, errors.New("unsupported youtube oauth store format")
	}
	ciphertext, err := base64.StdEncoding.DecodeString(env.Ciphertext)
	if err != nil {
		return storedPayload{}, fmt.Errorf("decode youtube oauth ciphertext: %w", err)
	}
	plaintext, err := s.sealer.Unprotect(ciphertext, []byte(tokenFileEntropy))
	if err != nil {
		return storedPayload{}, fmt.Errorf("decrypt youtube oauth store: %w", err)
	}
	var payload storedPayload
	if err := json.Unmarshal(plaintext, &payload); err != nil {
		return storedPayload{}, fmt.Errorf("decode youtube oauth payload: %w", err)
	}
	return payload, nil
}

func (s *Service) saveLocked(payload storedPayload) error {
	plaintext, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("encode youtube oauth payload: %w", err)
	}
	ciphertext, err := s.sealer.Protect(plaintext, []byte(tokenFileEntropy))
	if err != nil {
		return fmt.Errorf("encrypt youtube oauth payload: %w", err)
	}
	env := sealedEnvelope{
		Version:    sealedFormatVersion,
		Encoding:   sealedEncoding,
		Ciphertext: base64.StdEncoding.EncodeToString(ciphertext),
	}
	raw, err := json.MarshalIndent(env, "", "  ")
	if err != nil {
		return fmt.Errorf("encode youtube oauth envelope: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(s.storePath), 0o750); err != nil {
		return fmt.Errorf("prepare youtube oauth directory: %w", err)
	}
	attempt, cleanup, err := filecommit.Attempt(s.storePath)
	if err != nil {
		return fmt.Errorf("prepare youtube oauth file: %w", err)
	}
	defer cleanup()
	if err := os.WriteFile(attempt, append(raw, '\n'), 0o600); err != nil {
		return fmt.Errorf("write youtube oauth file: %w", err)
	}
	if err := filecommit.Commit(attempt, s.storePath); err != nil {
		return fmt.Errorf("commit youtube oauth file: %w", err)
	}
	return nil
}

func (s *Service) validAccessToken(ctx context.Context) (string, error) {
	s.refreshMu.Lock()
	defer s.refreshMu.Unlock()

	s.mu.Lock()
	payload, err := s.loadLocked()
	s.mu.Unlock()
	if err != nil {
		return "", err
	}
	if payload.AccessToken == "" && payload.RefreshToken == "" {
		return "", ErrNotConnected
	}
	now := s.now().UTC()
	if payload.AccessToken != "" && (payload.ExpiresAt.IsZero() || now.Add(tokenRefreshSkew).Before(payload.ExpiresAt)) {
		return payload.AccessToken, nil
	}
	if payload.RefreshToken == "" {
		return "", ErrNotConnected
	}
	clientID, _ := s.resolveClientID(payload)
	if clientID == "" {
		return "", ErrNotConfigured
	}
	clientSecret := s.resolveClientSecret(payload)
	refreshed, err := s.refreshAccessToken(ctx, clientID, clientSecret, payload.RefreshToken)
	if err != nil {
		return "", err
	}
	payload.AccessToken = refreshed.AccessToken
	if refreshed.RefreshToken != "" {
		payload.RefreshToken = refreshed.RefreshToken
	}
	if refreshed.TokenType != "" {
		payload.TokenType = refreshed.TokenType
	}
	if !refreshed.ExpiresAt.IsZero() {
		payload.ExpiresAt = refreshed.ExpiresAt
	}
	if len(refreshed.Scopes) > 0 {
		payload.Scopes = refreshed.Scopes
	}
	s.mu.Lock()
	saveErr := s.saveLocked(payload)
	if saveErr == nil {
		s.lastError = ""
	}
	s.mu.Unlock()
	if saveErr != nil {
		return "", saveErr
	}
	return payload.AccessToken, nil
}

type tokenResponse struct {
	AccessToken  string
	RefreshToken string
	TokenType    string
	ExpiresAt    time.Time
	Scopes       []string
}

func (s *Service) exchangeCode(ctx context.Context, clientID, clientSecret, code, redirectURI, verifier string) (tokenResponse, error) {
	form := url.Values{}
	form.Set("client_id", clientID)
	if clientSecret != "" {
		form.Set("client_secret", clientSecret)
	}
	form.Set("code", code)
	form.Set("code_verifier", verifier)
	form.Set("redirect_uri", redirectURI)
	form.Set("grant_type", "authorization_code")
	return s.postTokenForm(ctx, form)
}

func (s *Service) refreshAccessToken(ctx context.Context, clientID, clientSecret, refreshToken string) (tokenResponse, error) {
	form := url.Values{}
	form.Set("client_id", clientID)
	if clientSecret != "" {
		form.Set("client_secret", clientSecret)
	}
	form.Set("refresh_token", refreshToken)
	form.Set("grant_type", "refresh_token")
	return s.postTokenForm(ctx, form)
}

func (s *Service) postTokenForm(ctx context.Context, form url.Values) (tokenResponse, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return tokenResponse{}, fmt.Errorf("build token request: %w", err)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return tokenResponse{}, fmt.Errorf("youtube token request: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxHTTPResponseBytes))
	if err != nil {
		return tokenResponse{}, fmt.Errorf("read youtube token response: %w", err)
	}
	var raw struct {
		AccessToken      string `json:"access_token"`
		RefreshToken     string `json:"refresh_token"`
		TokenType        string `json:"token_type"`
		ExpiresIn        int64  `json:"expires_in"`
		Scope            string `json:"scope"`
		Error            string `json:"error"`
		ErrorDescription string `json:"error_description"`
	}
	if err := json.Unmarshal(body, &raw); err != nil {
		return tokenResponse{}, fmt.Errorf("decode youtube token response (%d): %w", resp.StatusCode, err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || raw.Error != "" {
		msg := firstNonEmpty(raw.ErrorDescription, raw.Error, http.StatusText(resp.StatusCode))
		return tokenResponse{}, fmt.Errorf("%w: %s", ErrTokenRejected, msg)
	}
	if raw.AccessToken == "" {
		return tokenResponse{}, errors.New("youtube token response lacked access_token")
	}
	var expiresAt time.Time
	if raw.ExpiresIn > 0 {
		expiresAt = s.now().UTC().Add(time.Duration(raw.ExpiresIn) * time.Second).Truncate(time.Millisecond)
	}
	var scopes []string
	for _, sc := range strings.Fields(raw.Scope) {
		if sc != "" {
			scopes = append(scopes, sc)
		}
	}
	return tokenResponse{
		AccessToken:  raw.AccessToken,
		RefreshToken: raw.RefreshToken,
		TokenType:    raw.TokenType,
		ExpiresAt:    expiresAt,
		Scopes:       scopes,
	}, nil
}

func writeCallbackHTML(w http.ResponseWriter, statusCode int, heading, detail string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(statusCode)
	_, _ = fmt.Fprintf(w,
		`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>%s</title>`+
			`<style>body{font-family:system-ui,-apple-system,sans-serif;background:#0e1015;color:#eef2f7;display:grid;place-items:center;min-height:100vh;margin:0}`+
			`.card{max-width:460px;padding:28px;border-radius:12px;border:1px solid #262b36;background:#161922}`+
			`h1{margin:0 0 10px;font-size:20px}p{margin:0;color:#b2bac9;line-height:1.5}</style></head>`+
			`<body><div class="card"><h1>%s</h1><p>%s</p></div></body></html>`,
		html.EscapeString(heading), html.EscapeString(heading), html.EscapeString(detail),
	)
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}
