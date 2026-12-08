package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/telemetry"
)

func TestLoadConfigEnforcesLoopbackAndDisclosedRetention(t *testing.T) {
	setBaseTelemetryEnvironment(t)
	tests := []struct {
		name    string
		key     string
		value   string
		wantErr string
	}{
		{name: "valid"},
		{name: "public wildcard", key: "CLIPHUB_TELEMETRY_PUBLIC_ADDR", value: "0.0.0.0:8120", wantErr: "numeric loopback"},
		{name: "admin public", key: "CLIPHUB_TELEMETRY_ADMIN_ADDR", value: "37.27.20.69:8121", wantErr: "numeric loopback"},
		{name: "hostname rejected", key: "CLIPHUB_TELEMETRY_ADMIN_ADDR", value: "localhost:8121", wantErr: "numeric loopback"},
		{name: "retention mismatch", key: "CLIPHUB_TELEMETRY_RETENTION_DAYS", value: "31", wantErr: "remain 30"},
		{name: "invalid proxy protocol", key: "CLIPHUB_TELEMETRY_PROXY_PROTOCOL", value: "v1", wantErr: "empty or v2"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if tt.key != "" {
				t.Setenv(tt.key, tt.value)
			}
			cfg, err := loadConfig()
			if tt.wantErr == "" {
				if err != nil {
					t.Fatalf("loadConfig: %v", err)
				}
				if cfg.retention != 30*24*time.Hour {
					t.Fatalf("retention = %v", cfg.retention)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("loadConfig error = %v, want containing %q", err, tt.wantErr)
			}
		})
	}
}

func setBaseTelemetryEnvironment(t *testing.T) {
	t.Helper()
	t.Setenv("CLIPHUB_TELEMETRY_PUBLIC_ADDR", "127.0.0.1:8120")
	t.Setenv("CLIPHUB_TELEMETRY_ADMIN_ADDR", "127.0.0.1:8121")
	t.Setenv("CLIPHUB_TELEMETRY_DATABASE", t.TempDir()+"/telemetry.db")
	t.Setenv("CLIPHUB_TELEMETRY_INGEST_KEY", "ingest-key-with-at-least-24-characters")
	t.Setenv("CLIPHUB_TELEMETRY_ADMIN_TOKEN", "admin-token-with-at-least-32-characters-long")
	t.Setenv("CLIPHUB_TELEMETRY_RETENTION_DAYS", "30")
	t.Setenv("CLIPHUB_TELEMETRY_PROXY_PROTOCOL", "")
}

func TestServiceAdminFunnelRoundTrip(t *testing.T) {
	store, err := telemetry.OpenStore(filepath.Join(t.TempDir(), "telemetry.db"))
	if err != nil {
		t.Fatalf("OpenStore: %v", err)
	}
	defer store.Close()
	const ingestKey = "ingest-key-with-at-least-24-characters"
	const adminToken = "admin-token-with-at-least-32-characters-long"
	api, err := telemetry.NewAPI(store, ingestKey, adminToken)
	if err != nil {
		t.Fatalf("NewAPI: %v", err)
	}

	now := time.Now().UTC()
	payload, err := json.Marshal(telemetry.Batch{Events: []telemetry.Event{{
		SchemaVersion: telemetry.SchemaVersion,
		ID:            "b838ff59-f6a1-49fc-b11d-7478550238d1",
		OccurredAt:    now,
		Kind:          telemetry.KindFunnel,
		SupportCode:   "CH-ABCD-1234-5678-90AB-CDEF",
		SessionID:     "a20a070d-c99f-4744-a613-5759d6ecc74c",
		Release:       "2.4.35",
		Component:     "renderer",
		Name:          "funnel.video_exported",
		Stage:         "funnel",
		OS:            "win32",
		Arch:          "x64",
		Outcome:       "ok",
	}}})
	if err != nil {
		t.Fatal(err)
	}
	ingestReq := httptest.NewRequest(http.MethodPost, "/v1/ingest", bytes.NewReader(payload))
	ingestReq.Header.Set("Content-Type", "application/json")
	ingestReq.Header.Set(telemetry.IngestKeyHeader, ingestKey)
	ingestRes := httptest.NewRecorder()
	api.PublicHandler().ServeHTTP(ingestRes, ingestReq)
	if ingestRes.Code != http.StatusAccepted {
		t.Fatalf("ingest = %d %s", ingestRes.Code, ingestRes.Body.String())
	}

	funnelReq := httptest.NewRequest(http.MethodGet, "/v1/funnel?weeks=1", nil)
	funnelReq.Header.Set("Authorization", "Bearer "+adminToken)
	funnelRes := httptest.NewRecorder()
	api.AdminHandler().ServeHTTP(funnelRes, funnelReq)
	if funnelRes.Code != http.StatusOK {
		t.Fatalf("funnel = %d %s", funnelRes.Code, funnelRes.Body.String())
	}
	var report telemetry.FunnelReport
	if err := json.Unmarshal(funnelRes.Body.Bytes(), &report); err != nil {
		t.Fatal(err)
	}
	if len(report.Weeks) != 1 || len(report.Weeks[0].Steps) != 1 || report.Weeks[0].Steps[0].Name != "funnel.video_exported" {
		t.Fatalf("report = %+v", report)
	}
}
