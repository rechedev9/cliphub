//go:build !windows

package secretbox

import "errors"

type dpapiSealer struct{}

func newPlatformSealer() Sealer {
	return dpapiSealer{}
}

func (dpapiSealer) Protect(_ []byte, _ []byte) ([]byte, error) {
	return nil, errors.New("secretbox: Windows DPAPI is only available on Windows")
}

func (dpapiSealer) Unprotect(_ []byte, _ []byte) ([]byte, error) {
	return nil, errors.New("secretbox: Windows DPAPI is only available on Windows")
}
