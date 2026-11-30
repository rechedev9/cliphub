//go:build windows

package workers

import (
	"fmt"
	"log"
	"os"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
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

func adoptWorkerProcess(process *os.Process, tool string) {
	job, err := workerJob()
	if err != nil {
		log.Printf("worker: %s may outlive the orchestrator: %v", tool, err)
		return
	}
	if err := assignToJob(job, process); err != nil {
		log.Printf("worker: %s may outlive the orchestrator: %v", tool, err)
	}
}
