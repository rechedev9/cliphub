package main

import (
	"fmt"
	"log"
	"os"
	"strconv"
	"strings"

	"github.com/rechedev9/cliphub/internal/obs"
)

const (
	jobHolderPIDEnv  = "ZV_JOB_HOLDER_PID"
	jobMemberPIDsEnv = "ZV_JOB_MEMBER_PIDS"
)

func joinHolderJobFromEnvironment() error {
	holder, members, err := holderJobEnvironment(os.Getenv(jobHolderPIDEnv), os.Getenv(jobMemberPIDsEnv))
	if err != nil || holder == 0 {
		return err
	}
	return joinHolderJob(holder, members)
}

func recordHolderJobFailure(rec *obs.Recorder, err error) {
	if err == nil {
		return
	}
	text := fmt.Sprintf("the orchestrator may outlive Studio: %v", err)
	log.Printf("startup: %s", text)
	if rec == nil {
		return
	}
	_ = rec.RecordError(obs.Event{Stage: obs.StageWorker, Task: "zv-orchestrator", Class: obs.ClassHolderJobUnavailable, Message: text})
}

func holderJobEnvironment(holderValue, membersValue string) (int, []int, error) {
	holderValue = strings.TrimSpace(holderValue)
	if holderValue == "" {
		return 0, nil, nil
	}
	holder, err := parseProcessID(holderValue)
	if err != nil {
		return 0, nil, fmt.Errorf("%s: %w", jobHolderPIDEnv, err)
	}
	var members []int
	for _, field := range strings.Split(membersValue, ",") {
		field = strings.TrimSpace(field)
		if field == "" {
			continue
		}
		member, err := parseProcessID(field)
		if err != nil {
			return 0, nil, fmt.Errorf("%s: %w", jobMemberPIDsEnv, err)
		}
		members = append(members, member)
	}
	return holder, members, nil
}

func parseProcessID(value string) (int, error) {
	pid, err := strconv.Atoi(value)
	if err != nil || pid <= 0 {
		return 0, fmt.Errorf("invalid process id %q", value)
	}
	return pid, nil
}
