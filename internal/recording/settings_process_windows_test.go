//go:build windows

package recording

import (
	"os"
	"testing"
)

func TestSettingsOwnerAliveIgnoresAReusedPID(t *testing.T) {
	alive, err := SettingsOwnerAlive(os.Getpid())
	if err != nil || alive {
		t.Fatalf("SettingsOwnerAlive(a process that is not the recorder) = %v, %v, want false", alive, err)
	}
}
