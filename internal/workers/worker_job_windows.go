//go:build windows

package workers

import (
	"fmt"
	"log"
	"os"
	"os/exec"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"

	"github.com/rechedev9/cliphub/internal/obs"
)

var (
	workerJobOnce   sync.Once
	workerJobHandle windows.Handle
	workerJobErr    error
)

func newKillOnCloseJob() (windows.Handle, error) {
	handle, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return 0, fmt.Errorf("create worker job object: %w", err)
	}
	info := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{
		BasicLimitInformation: windows.JOBOBJECT_BASIC_LIMIT_INFORMATION{
			LimitFlags: windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
		},
	}
	if _, err := windows.SetInformationJobObject(
		handle,
		windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&info)),
		uint32(unsafe.Sizeof(info)),
	); err != nil {
		_ = windows.CloseHandle(handle)
		return 0, fmt.Errorf("configure worker job object kill-on-close: %w", err)
	}
	return handle, nil
}

func assignToJob(job windows.Handle, process *os.Process) error {
	handle, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(process.Pid))
	if err != nil {
		return fmt.Errorf("open process %d: %w", process.Pid, err)
	}
	defer windows.CloseHandle(handle)
	if err := windows.AssignProcessToJobObject(job, handle); err != nil {
		return fmt.Errorf("assign process %d: %w", process.Pid, err)
	}
	return nil
}

func workerJob() (windows.Handle, error) {
	workerJobOnce.Do(func() {
		workerJobHandle, workerJobErr = newKillOnCloseJob()
	})
	return workerJobHandle, workerJobErr
}

func startWorkerProcess(cmd *exec.Cmd, tool string) error {
	if err := startSuspended(cmd); err != nil {
		return err
	}
	job, err := workerJob()
	return releaseIntoJob(cmd, tool, job, err)
}

func startSuspended(cmd *exec.Cmd) error {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= windows.CREATE_SUSPENDED
	return cmd.Start()
}

func releaseIntoJob(cmd *exec.Cmd, tool string, job windows.Handle, jobErr error) error {
	err := jobErr
	if err == nil {
		err = assignToJob(job, cmd.Process)
	}
	if err != nil {
		noteOrphanRisk(tool, err)
	}
	if err := resumeProcess(cmd.Process); err != nil {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		return fmt.Errorf("resume %s: %w", tool, err)
	}
	return nil
}

var ntResumeProcess = windows.NewLazySystemDLL("ntdll.dll").NewProc("NtResumeProcess")

func resumeProcess(process *os.Process) error {
	handle, err := windows.OpenProcess(windows.PROCESS_SUSPEND_RESUME, false, uint32(process.Pid))
	if err != nil {
		return fmt.Errorf("open process %d: %w", process.Pid, err)
	}
	defer windows.CloseHandle(handle)
	if status, _, _ := ntResumeProcess.Call(uintptr(handle)); status != 0 {
		return fmt.Errorf("NtResumeProcess %d: status 0x%x", process.Pid, status)
	}
	return nil
}

func (n *orphanRiskNote) write(text string) {
	n.mu.Lock()
	n.text = text
	n.mu.Unlock()
}

func noteOrphanRisk(tool string, err error) {
	text := fmt.Sprintf("%s may outlive the orchestrator: %v", tool, err)
	log.Printf("worker: %s", text)
	orphanRisk.write(text)
	if rec := obs.Default(); rec != nil {
		_ = rec.RecordError(obs.Event{Stage: obs.StageWorker, Task: tool, Class: obs.ClassWorkerJobUnavailable, Message: text})
	}
}
