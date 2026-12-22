package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

const sessionWriteFailed = "agent_session_write_failed"

type bootIssueOut struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (s *studio) bootIssues() []bootIssueOut {
	raw, err := os.ReadFile(filepath.Join(filepath.Dir(s.sessionPath), "boot-issues.json"))
	if err != nil {
		return nil
	}
	var doc struct {
		Version int            `json:"version"`
		Issues  []bootIssueOut `json:"issues"`
	}
	if json.Unmarshal(raw, &doc) != nil || doc.Version != 1 {
		return nil
	}
	for i, issue := range doc.Issues {
		doc.Issues[i] = bootIssueOut{Code: cleanName(issue.Code), Message: cleanText(issue.Message, maxErrorRunes)}
	}
	return doc.Issues
}

func (s *studio) missingSessionError() error {
	for _, issue := range s.bootIssues() {
		if issue.Code == sessionWriteFailed {
			return fmt.Errorf("%w (%s)", errSessionUnpublished, issue.Message)
		}
	}
	return errStudioClosed
}
