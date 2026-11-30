//go:build !windows

package workers

import "os/exec"

func startWorkerProcess(cmd *exec.Cmd, _ string) error {
	return cmd.Start()
}
