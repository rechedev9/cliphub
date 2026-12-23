package feedback

import (
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/rechedev9/cliphub/internal/telemetry"
)

const (
	KindBug   = "bug"
	KindIdea  = "idea"
	KindOther = "other"

	MaxMessageRunes = 3000
	MaxContactRunes = 200
	MaxLogBytes     = 12 << 10
	MaxSubmitBytes  = 30 << 10
)

var (
	ErrRateLimited = errors.New("feedback: rate limited")
	ErrInboxFull   = errors.New("feedback: the inbox is full for today")

	versionPattern     = regexp.MustCompile(`^[0-9A-Za-z][0-9A-Za-z.+-]{0,39}$`)
	supportCodePattern = regexp.MustCompile(`^CH(?:-[A-F0-9]{4}){5}$`)
)

type Submission struct {
	Kind          string `json:"kind"`
	Message       string `json:"message"`
	Contact       string `json:"contact,omitempty"`
	StudioVersion string `json:"studio_version,omitempty"`
	SupportCode   string `json:"support_code,omitempty"`
	Log           string `json:"log,omitempty"`
}

type Receipt struct {
	Reference string `json:"reference"`
}

func Clean(sub Submission) (Submission, error) {
	switch sub.Kind {
	case KindBug, KindIdea, KindOther:
	default:
		return Submission{}, errors.New("kind must be bug, idea or other")
	}
	sub.Message = cleanText(sub.Message)
	if sub.Message == "" {
		return Submission{}, errors.New("message is required")
	}
	if utf8.RuneCountInString(sub.Message) > MaxMessageRunes {
		return Submission{}, fmt.Errorf("message must hold at most %d characters", MaxMessageRunes)
	}
	sub.Contact = strings.Join(strings.Fields(cleanText(sub.Contact)), " ")
	if utf8.RuneCountInString(sub.Contact) > MaxContactRunes {
		return Submission{}, fmt.Errorf("contact must hold at most %d characters", MaxContactRunes)
	}
	if !versionPattern.MatchString(sub.StudioVersion) {
		sub.StudioVersion = ""
	}
	if !supportCodePattern.MatchString(sub.SupportCode) {
		sub.SupportCode = ""
	}
	sub.Log = CleanLog(sub.Log)
	return sub, nil
}

func CleanLog(text string) string {
	return cleanText(telemetry.FilterLogExcerpt(text, MaxLogBytes))
}

func Encode(sub Submission) ([]byte, error) {
	for {
		payload, err := json.Marshal(sub)
		if err != nil {
			return nil, err
		}
		if len(payload) <= MaxSubmitBytes {
			return payload, nil
		}
		if sub.Log == "" {
			return nil, errors.New("feedback: message is too large")
		}
		sub.Log = telemetry.FilterLogExcerpt(sub.Log, len(sub.Log)/2)
	}
}

func cleanText(text string) string {
	text = strings.ReplaceAll(strings.ToValidUTF8(text, ""), "\r\n", "\n")
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		if r == '\n' || r == '\t' {
			return r
		}
		if unicode.IsControl(r) || (unicode.Is(unicode.Cf, r) && r != '\u200d') {
			return -1
		}
		return r
	}, text))
}
