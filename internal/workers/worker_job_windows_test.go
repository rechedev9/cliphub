//go:build windows

package workers

import (
	"context"
	"os"
	"sync"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func TestAWorkerTreeEndsWhenTheOrchestratorDies(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(treeHelperDirEnv, dir)
	t.Setenv(treeHelperDepthEnv, "2")
	done := make(chan error, 1)
	go func() {
		_, err := execCommandRunner{}.Run(context.Background(), os.Args[0])
		done <- err
	}()
	pids := treeHelperPIDs(t, dir, 3)
	endHelpers(t, pids)
	t.Cleanup(func() {
		workerJobOnce = sync.Once{}
		workerJobHandle = 0
		workerJobErr = nil
	})

	if workerJobErr != nil {
		t.Fatalf("worker job: %v", workerJobErr)
	}
	if err := windows.CloseHandle(workerJobHandle); err != nil {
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
