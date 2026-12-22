package tempenv

import (
	"fmt"
	"os"
	"runtime"
	"slices"
	"strings"
)

var names = []string{"TMPDIR", "TMP", "TEMP"}

var original map[string]string

func Redirect(dir string) error {
	if original == nil {
		original = map[string]string{}
		for _, name := range names {
			if value, ok := os.LookupEnv(name); ok {
				original[name] = value
			}
		}
	}
	for _, name := range names {
		if err := os.Setenv(name, dir); err != nil {
			return fmt.Errorf("set %s: %w", name, err)
		}
	}
	return nil
}

func Original() []string {
	env := os.Environ()
	if original == nil {
		return env
	}
	env = slices.DeleteFunc(env, func(entry string) bool {
		key, _, _ := strings.Cut(entry, "=")
		if runtime.GOOS == "windows" {
			key = strings.ToUpper(key)
		}
		return slices.Contains(names, key)
	})
	for _, name := range names {
		if value, ok := original[name]; ok {
			env = append(env, name+"="+value)
		}
	}
	return env
}
