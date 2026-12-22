//go:build !windows

package pathguard

import "path/filepath"

func Resolve(path string) (string, error) {
	return filepath.EvalSymlinks(path)
}
