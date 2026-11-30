//go:build !windows

package workers

import "os"

func adoptWorkerProcess(*os.Process, string) {}
