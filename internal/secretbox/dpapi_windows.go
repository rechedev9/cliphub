//go:build windows

package secretbox

import (
	"fmt"
	"unsafe"

	"golang.org/x/sys/windows"
)

type dpapiSealer struct{}

func newPlatformSealer() Sealer {
	return dpapiSealer{}
}

func (dpapiSealer) Protect(plaintext, entropy []byte) ([]byte, error) {
	inBlob := bytesToBlob(plaintext)
	var entPtr *windows.DataBlob
	if len(entropy) > 0 {
		ent := bytesToBlob(entropy)
		entPtr = &ent
	}
	var outBlob windows.DataBlob
	if err := windows.CryptProtectData(&inBlob, nil, entPtr, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &outBlob); err != nil {
		return nil, fmt.Errorf("dpapi protect: %w", err)
	}
	defer func() {
		if outBlob.Data != nil {
			_, _ = windows.LocalFree(windows.Handle(unsafe.Pointer(outBlob.Data)))
		}
	}()
	if outBlob.Size == 0 || outBlob.Data == nil {
		return []byte{}, nil
	}
	out := make([]byte, outBlob.Size)
	copy(out, unsafe.Slice(outBlob.Data, outBlob.Size))
	return out, nil
}

func (dpapiSealer) Unprotect(ciphertext, entropy []byte) ([]byte, error) {
	inBlob := bytesToBlob(ciphertext)
	var entPtr *windows.DataBlob
	if len(entropy) > 0 {
		ent := bytesToBlob(entropy)
		entPtr = &ent
	}
	var outBlob windows.DataBlob
	if err := windows.CryptUnprotectData(&inBlob, nil, entPtr, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &outBlob); err != nil {
		return nil, fmt.Errorf("dpapi unprotect: %w", err)
	}
	defer func() {
		if outBlob.Data != nil {
			_, _ = windows.LocalFree(windows.Handle(unsafe.Pointer(outBlob.Data)))
		}
	}()
	if outBlob.Size == 0 || outBlob.Data == nil {
		return []byte{}, nil
	}
	out := make([]byte, outBlob.Size)
	copy(out, unsafe.Slice(outBlob.Data, outBlob.Size))
	return out, nil
}

var emptyBlobSentinel byte

func bytesToBlob(b []byte) windows.DataBlob {
	if len(b) == 0 {
		return windows.DataBlob{
			Size: 0,
			Data: &emptyBlobSentinel,
		}
	}
	return windows.DataBlob{
		Size: uint32(len(b)),
		Data: &b[0],
	}
}
