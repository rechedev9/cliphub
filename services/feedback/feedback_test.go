package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/community"
	"github.com/rechedev9/cliphub/internal/feedback"
)

const (
	testReaderKey  = "test"
	testReaderHash = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
)

func newTestAPI(t *testing.T) (*api, http.Handler) {
	t.Helper()
	s, err := openStore(t.Context(), filepath.Join(t.TempDir(), "feedback.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	reader, err := parseReaderKey(testReaderHash)
	if err != nil {
		t.Fatal(err)
	}
	a := newAPI(s, reader)
	return a, a.routes()
}

func request(t *testing.T, h http.Handler, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(method, path, bytes.NewReader(raw)))
	return rec
}

func inbox(t *testing.T, a *api, args ...string) string {
	t.Helper()
	var out bytes.Buffer
	if err := runInbox(t.Context(), a.store, args, &out); err != nil {
		t.Fatalf("feedback %v: %v", args, err)
	}
	return out.String()
}

func TestFeedbackTravelsFromStudioToTheInbox(t *testing.T) {
	a, h := newTestAPI(t)
	srv := httptest.NewServer(h)
	defer srv.Close()
	client, err := community.NewClient(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	receipt, err := client.SubmitFeedback(t.Context(), feedback.Submission{
		Kind: feedback.KindBug, Message: "No arranca\nal abrir", Contact: "ana", StudioVersion: "5.40.0", Log: "exit status 1",
	})
	if err != nil {
		t.Fatal(err)
	}
	list := inbox(t, a)
	for _, want := range []string{receipt.Reference, "ERROR", "Studio 5.40.0", "Contacto: ana", "No arranca\n  al abrir"} {
		if !strings.Contains(list, want) {
			t.Errorf("list misses %q:\n%s", want, list)
		}
	}
	if strings.Contains(list, "exit status 1") || !strings.Contains(inbox(t, a, "-show", receipt.Reference), "exit status 1") {
		t.Error("the log belongs in -show only")
	}
	inbox(t, a, "-done", receipt.Reference)
	if got := inbox(t, a); strings.Contains(got, receipt.Reference) {
		t.Errorf("a done message is still listed:\n%s", got)
	}
	if got := inbox(t, a, "-all"); !strings.Contains(got, "(resuelto)") {
		t.Errorf("-all misses the done message:\n%s", got)
	}
	inbox(t, a, "-delete", receipt.Reference)
	if got := inbox(t, a, "-all"); strings.Contains(got, receipt.Reference) {
		t.Errorf("the deleted message is still there:\n%s", got)
	}
}

func asReader(h http.Handler, key, method, path string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(method, path, nil)
	req.Header.Set("Authorization", "Bearer "+key)
	h.ServeHTTP(rec, req)
	return rec
}

func TestFeedbackReaderNeedsItsKey(t *testing.T) {
	a, h := newTestAPI(t)
	id, err := a.store.add(t.Context(), feedback.Submission{Kind: feedback.KindIdea, Message: "privado"}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	done := "/v1/feedback/inbox/" + referenceOf(id) + "/done"
	keyless := newAPI(a.store, nil).routes()
	for name, rec := range map[string]*httptest.ResponseRecorder{
		"no key":         request(t, h, http.MethodGet, "/v1/feedback/inbox", nil),
		"wrong key":      asReader(h, "other", http.MethodGet, "/v1/feedback/inbox"),
		"empty key":      asReader(h, "", http.MethodGet, "/v1/feedback/inbox"),
		"hash as key":    asReader(h, testReaderHash, http.MethodGet, "/v1/feedback/inbox"),
		"done, no key":   request(t, h, http.MethodPost, done, nil),
		"key not set up": asReader(keyless, testReaderKey, http.MethodGet, "/v1/feedback/inbox"),
	} {
		if rec.Code != http.StatusUnauthorized || strings.Contains(rec.Body.String(), "privado") {
			t.Errorf("%s = %d %s", name, rec.Code, rec.Body)
		}
	}
	if !strings.Contains(inbox(t, a), "privado") {
		t.Error("a request without the key changed the message")
	}
}

func TestFeedbackReaderListsAndMarksDone(t *testing.T) {
	a, h := newTestAPI(t)
	id, err := a.store.add(t.Context(), feedback.Submission{Kind: feedback.KindBug, Message: "falla", Log: "exit status 1"}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	list := func(path string) readerPageBody {
		t.Helper()
		rec := asReader(h, testReaderKey, http.MethodGet, path)
		var out readerPageBody
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || rec.Code != http.StatusOK {
			t.Fatalf("list = %d %s (%v)", rec.Code, rec.Body, err)
		}
		return out
	}
	if got := list("/v1/feedback/inbox").Messages; len(got) != 1 || got[0].Reference != referenceOf(id) || !got[0].HasLog || got[0].Log != "" {
		t.Fatalf("list = %+v", got)
	}
	if got := list("/v1/feedback/inbox/" + referenceOf(id)).Messages; len(got) != 1 || got[0].Log != "exit status 1" {
		t.Fatalf("message = %+v", got)
	}
	if rec := asReader(h, testReaderKey, http.MethodPost, "/v1/feedback/inbox/00000000/done"); rec.Code != http.StatusNotFound {
		t.Errorf("unknown reference = %d", rec.Code)
	}
	if rec := asReader(h, testReaderKey, http.MethodPost, "/v1/feedback/inbox/"+referenceOf(id)+"/done"); rec.Code != http.StatusOK {
		t.Fatalf("done = %d %s", rec.Code, rec.Body)
	}
	if got := list("/v1/feedback/inbox").Messages; len(got) != 0 {
		t.Errorf("a done message is still listed: %+v", got)
	}
	if rec := asReader(h, testReaderKey, http.MethodDelete, "/v1/feedback/inbox/"+referenceOf(id)); rec.Code == http.StatusOK {
		t.Error("the reader key can delete")
	}
	if !strings.Contains(inbox(t, a, "-all"), "falla") {
		t.Error("marking as done lost the message")
	}
}

func TestFeedbackReaderPagesABacklogOldestFirst(t *testing.T) {
	a, h := newTestAPI(t)
	start := time.Now().Add(-time.Hour)
	for i := range readerPage + 5 {
		if _, err := a.store.add(t.Context(), feedback.Submission{Kind: feedback.KindBug, Message: fmt.Sprint(i)}, start.Add(time.Duration(i)*time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	var got readerPageBody
	if err := json.Unmarshal(asReader(h, testReaderKey, http.MethodGet, "/v1/feedback/inbox").Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Total != readerPage+5 || len(got.Messages) != readerPage || got.Messages[0].Message != "0" {
		t.Errorf("total %d, %d messages, first %+v", got.Total, len(got.Messages), got.Messages[0])
	}
}

func TestFeedbackSubmitRouteDoesNotRead(t *testing.T) {
	_, h := newTestAPI(t)
	for _, path := range []string{"/v1/feedback", "/v1/feedback/"} {
		if rec := request(t, h, http.MethodGet, path, nil); rec.Code != http.StatusMethodNotAllowed && rec.Code != http.StatusNotFound {
			t.Errorf("GET %s = %d", path, rec.Code)
		}
	}
}

func TestFeedbackLimitsOneSourceAndTheWholeDay(t *testing.T) {
	a, h := newTestAPI(t)
	send := func(source string) int {
		body, err := json.Marshal(feedback.Submission{Kind: feedback.KindIdea, Message: "hola"})
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodPost, "/v1/feedback", bytes.NewReader(body))
		req.RemoteAddr = "127.0.0.1:5000"
		req.Header.Set("X-Forwarded-For", source)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code
	}
	for i := range sourcePerHour {
		if code := send(fmt.Sprintf("2001:db8:0:%x::1", i)); code != http.StatusCreated {
			t.Fatalf("message %d = %d", i, code)
		}
	}
	if code := send("2001:db8:0:ffff::1"); code != http.StatusTooManyRequests {
		t.Fatalf("another network of the same /48 = %d", code)
	}
	for range messagesPerDay - sourcePerHour {
		if _, err := a.store.add(t.Context(), feedback.Submission{Kind: feedback.KindIdea, Message: "x"}, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	if code := send("203.0.113.9"); code != http.StatusInsufficientStorage {
		t.Fatalf("over the daily limit = %d", code)
	}
}

func TestDeletedFeedbackLeavesTheFiles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "feedback.db")
	s, err := openStore(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	id, err := s.add(t.Context(), feedback.Submission{Kind: feedback.KindBug, Message: "x", Log: "unique-secret-line"}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if err := s.remove(t.Context(), id); err != nil {
		t.Fatal(err)
	}
	for _, file := range []string{path, path + "-wal"} {
		raw, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if bytes.Contains(raw, []byte("unique-secret-line")) {
			t.Errorf("%s keeps the deleted log", filepath.Base(file))
		}
	}
}

func TestFeedbackRefusesAnOversizedBody(t *testing.T) {
	_, h := newTestAPI(t)
	rec := request(t, h, http.MethodPost, "/v1/feedback", feedback.Submission{Kind: feedback.KindBug, Message: "x", Log: strings.Repeat("a ", feedback.MaxSubmitBytes)})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("oversized body = %d", rec.Code)
	}
}

func TestFeedbackRetentionDropsLogsBeforeMessages(t *testing.T) {
	a, _ := newTestAPI(t)
	at := time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC)
	for _, age := range []time.Duration{time.Hour, logRetention + time.Hour, messageRetention + time.Hour} {
		if _, err := a.store.add(t.Context(), feedback.Submission{Kind: feedback.KindBug, Message: age.String(), Log: "log"}, at.Add(-age)); err != nil {
			t.Fatal(err)
		}
	}
	if n, err := a.store.purge(t.Context(), at); err != nil || n != 1 {
		t.Fatalf("purged %d, %v", n, err)
	}
	left, err := a.store.list(t.Context(), true)
	if err != nil || len(left) != 2 {
		t.Fatalf("left = %+v, %v", left, err)
	}
	if left[0].Log != "" || left[1].Log != "log" {
		t.Fatalf("logs left = %q, %q", left[0].Log, left[1].Log)
	}
}
