//go:build windows

package main

import (
	"errors"
	"fmt"
	"unsafe"

	"golang.org/x/sys/windows"
)

func joinHolderJob(holderPID int, memberPIDs []int) error {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return fmt.Errorf("create Studio job object: %w", err)
	}
	defer windows.CloseHandle(job)
	info := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{
		BasicLimitInformation: windows.JOBOBJECT_BASIC_LIMIT_INFORMATION{
			LimitFlags: windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | windows.JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK,
		},
	}
	if _, err := windows.SetInformationJobObject(
		job,
		windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&info)),
		uint32(unsafe.Sizeof(info)),
	); err != nil {
		return fmt.Errorf("configure Studio job object kill-on-close: %w", err)
	}
	holder, err := windows.OpenProcess(windows.PROCESS_DUP_HANDLE, false, uint32(holderPID))
	if err != nil {
		return fmt.Errorf("open Studio process %d: %w", holderPID, err)
	}
	defer windows.CloseHandle(holder)
	var held windows.Handle
	if err := windows.DuplicateHandle(
		windows.CurrentProcess(),
		job,
		holder,
		&held,
		0,
		false,
		windows.DUPLICATE_SAME_ACCESS,
	); err != nil {
		return fmt.Errorf("hand the job object to Studio process %d: %w", holderPID, err)
	}
	if err := windows.AssignProcessToJobObject(job, windows.CurrentProcess()); err != nil {
		return fmt.Errorf("join Studio job object: %w", err)
	}
	var memberErrs []error
	for _, pid := range memberPIDs {
		if err := assignPIDToJob(job, pid); err != nil {
			memberErrs = append(memberErrs, err)
		}
	}
	return errors.Join(memberErrs...)
}

func assignPIDToJob(job windows.Handle, pid int) error {
	process, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(pid))
	if err != nil {
		return fmt.Errorf("open process %d: %w", pid, err)
	}
	defer windows.CloseHandle(process)
	if err := windows.AssignProcessToJobObject(job, process); err != nil {
		return fmt.Errorf("assign process %d to the Studio job object: %w", pid, err)
	}
	return nil
}
