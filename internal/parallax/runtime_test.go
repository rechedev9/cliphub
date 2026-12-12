package parallax

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestInstallRequiresVerifiedArchiveAndConfinedPaths(t *testing.T) {
	for _, tc := range []struct {
		name           string
		valid, success bool
	}{{"python.exe", true, true}, {"python.exe", false, false}, {"../escaped", true, false}} {
		t.Run(fmt.Sprintf("%s-%v", filepath.Base(tc.name), tc.valid), func(t *testing.T) {
			var buf bytes.Buffer
			z := zip.NewWriter(&buf)
			f, err := z.Create(tc.name)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = f.Write([]byte("binary")); err != nil {
				t.Fatal(err)
			}
			if err = z.Close(); err != nil {
				t.Fatal(err)
			}
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(buf.Bytes()) }))
			defer server.Close()
			a := asset{url: server.URL, sha: fmt.Sprintf("%x", sha256.Sum256(buf.Bytes()))}
			if !tc.valid {
				a.sha = "bad"
			}
			root := t.TempDir()
			dir := filepath.Join(root, "staging")
			if err = os.Mkdir(dir, 0700); err != nil {
				t.Fatal(err)
			}
			if err = a.install(t.Context(), dir); (err == nil) != tc.success {
				t.Fatalf("install: %v", err)
			}
			if _, err = os.Stat(filepath.Join(root, "escaped")); !os.IsNotExist(err) {
				t.Fatal("archive escaped staging directory")
			}
			if _, err = os.Stat(filepath.Join(dir, "python.exe")); (err == nil) != tc.success {
				t.Fatal("incorrect installed state")
			}
		})
	}
}
