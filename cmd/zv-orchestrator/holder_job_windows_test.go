//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

const (
	holderHelperEnv      = "ZV_ORCHESTRATOR_HOLDER_HELPER"
	holderHelperReadyEnv = "ZV_ORCHESTRATOR_HOLDER_READY"
)

func TestMain(m *testing.M) {
	switch os.Getenv(holderHelperEnv) {
	case "hold":
		time.Sleep(time.Hour)
		os.Exit(0)
	case "orchestrator":
		if err := joinHolderJobFromEnvironment(); err != nil {
			os.Exit(4)
		}
		launch := exec.Command(os.Args[0], "-test.run=^$")
		launch.Env = append(os.Environ(), holderHelperEnv+"=hold")
		if err := launch.Start(); err != nil {
			os.Exit(3)
		}
		if err := os.WriteFile(os.Getenv(holderHelperReadyEnv), []byte(strconv.Itoa(launch.Process.Pid)), 0o600); err != nil {
			os.Exit(3)
		}
		time.Sleep(time.Hour)
		os.Exit(0)
	}
	os.Exit(m.Run())
}

type holderHelper struct {
	pid    int
	exited chan struct{}
}

func startHolderHelper(t *testing.T, role string, env ...string) holderHelper {
	t.Helper()
	cmd := exec.Command(os.Args[0], "-test.run=^$")
	cmd.Env = append(os.Environ(), append([]string{holderHelperEnv + "=" + role}, env...)...)
	if err := cmd.Start(); err != nil {
		t.Fatalf("start %s helper: %v", role, err)
	}
	t.Cleanup(func() { _ = cmd.Process.Kill() })
	exited := make(chan struct{})
	go func() {
		_ = cmd.Wait()
		close(exited)
	}()
	return holderHelper{pid: cmd.Process.Pid, exited: exited}
}

func processAlive(pid int) bool {
	handle, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		return false
	}
	defer windows.CloseHandle(handle)
	event, _ := windows.WaitForSingleObject(handle, 0)
	return event == uint32(windows.WAIT_TIMEOUT)
}

func waitForReady(t *testing.T, ready string) int {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for {
		if data, err := os.ReadFile(ready); err == nil && len(data) > 0 {
			pid, err := strconv.Atoi(string(data))
			if err != nil {
				t.Fatalf("ready file: %v", err)
			}
			t.Cleanup(func() {
				if process, err := os.FindProcess(pid); err == nil {
					_ = process.Kill()
				}
			})
			return pid
		}
		if time.Now().After(deadline) {
			t.Fatal("the orchestrator helper never started")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestTheOrchestratorAndTheWebServerEndWhenStudioDies(t *testing.T) {
	studio := startHolderHelper(t, "hold")
	web := startHolderHelper(t, "hold")
	ready := filepath.Join(t.TempDir(), "ready")
	orchestrator := startHolderHelper(t, "orchestrator",
		jobHolderPIDEnv+"="+strconv.Itoa(studio.pid),
		jobMemberPIDsEnv+"="+strconv.Itoa(web.pid),
		holderHelperReadyEnv+"="+ready,
	)
	steamLaunch := waitForReady(t, ready)

	process, err := os.FindProcess(studio.pid)
	if err != nil {
		t.Fatalf("find studio helper: %v", err)
	}
	if err := process.Kill(); err != nil {
		t.Fatalf("kill studio helper: %v", err)
	}

	for name, helper := range map[string]holderHelper{"orchestrator": orchestrator, "web server": web} {
		select {
		case <-helper.exited:
		case <-time.After(15 * time.Second):
			t.Fatalf("the %s outlived Studio", name)
		}
	}
	if !processAlive(steamLaunch) {
		t.Fatal("a program the orchestrator launched for the user ended with Studio")
	}
}

func TestAnOrchestratorStartedWithoutStudioKeepsRunning(t *testing.T) {
	ready := filepath.Join(t.TempDir(), "ready")
	orchestrator := startHolderHelper(t, "orchestrator",
		jobHolderPIDEnv+"=",
		holderHelperReadyEnv+"="+ready,
	)
	waitForReady(t, ready)
	select {
	case <-orchestrator.exited:
		t.Fatal("an orchestrator with no Studio holder ended")
	case <-time.After(500 * time.Millisecond):
	}
}
