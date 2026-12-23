//go:build windows

package recording

import (
	"errors"
	"fmt"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
)

const settingsOwnerImage = "zv-recorder.exe"

func SettingsOwnerAlive(pid int) (bool, error) {
	if pid <= 0 || uint64(pid) > uint64(^uint32(0)) {
		return false, fmt.Errorf("invalid settings journal owner")
	}
	h, err := windows.OpenProcess(windows.SYNCHRONIZE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if errors.Is(err, windows.ERROR_INVALID_PARAMETER) || errors.Is(err, windows.ERROR_ACCESS_DENIED) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("check settings journal owner: %w", err)
	}
	defer windows.CloseHandle(h)
	state, err := windows.WaitForSingleObject(h, 0)
	if err != nil {
		return false, err
	}
	if state == windows.WAIT_OBJECT_0 {
		return false, nil
	}
	image := make([]uint16, windows.MAX_LONG_PATH)
	size := uint32(len(image))
	if err := windows.QueryFullProcessImageName(h, 0, &image[0], &size); err != nil {
		return false, fmt.Errorf("name the settings journal owner: %w", err)
	}
	return strings.EqualFold(filepath.Base(windows.UTF16ToString(image[:size])), settingsOwnerImage), nil
}
