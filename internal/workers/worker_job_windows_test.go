//go:build windows

package workers

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
	"unsafe"

	"github.com/rechedev9/cliphub/internal/obs"

	"golang.org/x/sys/windows"
)

func TestAWorkerTreeEndsWhenTheOrchestratorDies(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(treeHelperDirEnv, dir)
	t.Setenv(treeHelperDepthEnv, "2")
	t.Cleanup(func() {
		workerJobOnce = sync.Once{}
		workerJobHandle = 0
		workerJobErr = nil
	})
	job, err := workerJob()
	if err != nil {
		t.Fatalf("worker job: %v", err)
	}
	done := make(chan error, 1)
	go func() {
		_, err := execCommandRunner{}.Run(context.Background(), os.Args[0])
		done <- err
	}()
	pids := treeHelperPIDs(t, dir, 3)
	endHelpers(t, pids)

	if err := windows.CloseHandle(job); err != nil {
		t.Fatalf("close worker job: %v", err)
	}

	select {
	case <-done:
	case <-time.After(30 * time.Second):
		t.Fatal("the tool kept running after the worker job closed")
	}
	deadline := time.Now().Add(10 * time.Second)
	for generation, pid := range pids {
		for processAlive(pid) && time.Now().Before(deadline) {
			time.Sleep(50 * time.Millisecond)
		}
		if processAlive(pid) {
			t.Fatalf("generation %d of the worker tree (pid %d) outlived the orchestrator", generation, pid)
		}
	}
}

func processInJob(t *testing.T, pid int, job windows.Handle) bool {
	t.Helper()
	handle, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		t.Fatalf("open process %d: %v", pid, err)
	}
	defer windows.CloseHandle(handle)
	var inJob int32
	ok, _, callErr := windows.NewLazySystemDLL("kernel32.dll").NewProc("IsProcessInJob").Call(uintptr(handle), uintptr(job), uintptr(unsafe.Pointer(&inJob)))
	if ok == 0 {
		t.Fatalf("IsProcessInJob: %v", callErr)
	}
	return inJob != 0
}

func resetOrphanRisk(t *testing.T) {
	t.Cleanup(func() {
		orphanRisk.mu.Lock()
		orphanRisk.text = ""
		orphanRisk.mu.Unlock()
	})
}

func TestAWorkerRunsNothingBeforeItJoinsTheJob(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(treeHelperDirEnv, dir)
	t.Setenv(treeHelperDepthEnv, "0")
	job, err := newKillOnCloseJob()
	if err != nil {
		t.Fatalf("worker job: %v", err)
	}
	t.Cleanup(func() { _ = windows.CloseHandle(job) })
	cmd := exec.Command(os.Args[0])
	if err := startSuspended(cmd); err != nil {
		t.Fatalf("start suspended: %v", err)
	}
	t.Cleanup(func() { _ = cmd.Process.Kill(); _ = cmd.Wait() })

	time.Sleep(time.Second)
	if _, err := os.Stat(filepath.Join(dir, "generation-0.pid")); err == nil {
		t.Fatal("the worker ran before it joined the job")
	}

	if err := releaseIntoJob(cmd, "zv-editor.exe", job, nil); err != nil {
		t.Fatalf("release into job: %v", err)
	}
	pids := treeHelperPIDs(t, dir, 1)
	if !processInJob(t, pids[0], job) {
		t.Fatal("the worker runs outside the kill-on-close job")
	}
}

func TestAWorkerThatCannotJoinTheJobRunsAndReportsTheOrphanRisk(t *testing.T) {
	resetOrphanRisk(t)
	dir := t.TempDir()
	t.Setenv(treeHelperDirEnv, dir)
	t.Setenv(treeHelperDepthEnv, "0")
	cmd := exec.Command(os.Args[0])
	if err := startSuspended(cmd); err != nil {
		t.Fatalf("start suspended: %v", err)
	}
	t.Cleanup(func() { _ = cmd.Process.Kill(); _ = cmd.Wait() })

	if err := releaseIntoJob(cmd, "zv-editor.exe", 0, os.ErrPermission); err != nil {
		t.Fatalf("release into job: %v", err)
	}

	treeHelperPIDs(t, dir, 1)
	if risk := OrphanRisk(); !strings.Contains(risk, "zv-editor.exe") {
		t.Fatalf("OrphanRisk() = %q, want it to name zv-editor.exe", risk)
	}
	events := journalEventsFor(t, obs.Default(), "", obs.ClassWorkerJobUnavailable)
	if len(events) == 0 || events[len(events)-1].Task != "zv-editor.exe" {
		t.Fatalf("journal events = %+v, want a worker_job_unavailable event for zv-editor.exe", events)
	}
}
