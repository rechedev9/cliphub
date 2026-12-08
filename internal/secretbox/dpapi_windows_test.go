//go:build windows

package secretbox

import (
	"bytes"
	"testing"
)

func TestDPAPISealerRoundtripAndTamper(t *testing.T) {
	sealer := DefaultSealer()
	entropy := []byte("cliphub-youtube-oauth-v1")
	secret := []byte(`{"access_token":"ya29.test","refresh_token":"1//0g"}`)

	sealed, err := sealer.Protect(secret, entropy)
	if err != nil {
		t.Fatalf("Protect() error = %v", err)
	}
	if bytes.Equal(sealed, secret) || bytes.Contains(sealed, []byte("ya29.test")) {
		t.Fatal("Protect() returned plaintext bytes")
	}

	unsealed, err := sealer.Unprotect(sealed, entropy)
	if err != nil {
		t.Fatalf("Unprotect() error = %v", err)
	}
	if !bytes.Equal(unsealed, secret) {
		t.Fatalf("Unprotect() = %q, want %q", unsealed, secret)
	}

	if _, err := sealer.Unprotect(sealed, []byte("wrong-entropy")); err == nil {
		t.Fatal("Unprotect() accepted wrong entropy")
	}

	tampered := bytes.Clone(sealed)
	tampered[len(tampered)-1] ^= 0xff
	if _, err := sealer.Unprotect(tampered, entropy); err == nil {
		t.Fatal("Unprotect() accepted tampered ciphertext")
	}

	emptySealed, err := sealer.Protect([]byte{}, entropy)
	if err != nil {
		t.Fatalf("Protect(empty) error = %v", err)
	}
	emptyPlain, err := sealer.Unprotect(emptySealed, entropy)
	if err != nil || len(emptyPlain) != 0 {
		t.Fatalf("Unprotect(empty) = %q, %v", emptyPlain, err)
	}
}
