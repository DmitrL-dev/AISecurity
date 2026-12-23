package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode"
)

// project says which project the agent is working in. The zero value means
// "no project": the program was started from the home folder or from the root
// of a disk, so only memories meant for every project apply.
type project struct {
	ID   string // stable key in the database
	Name string // what a person sees
}

var projectNamePattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)

func findProject(override string) (project, error) {
	if override != "" {
		if !projectNamePattern.MatchString(override) || override == everywhereID {
			return project{}, fmt.Errorf("bad project name %q: use letters, digits, dot, dash or underscore, "+
				"up to 64 characters, and not %q", override, everywhereID)
		}
		return project{ID: override, Name: override}, nil
	}
	start := os.Getenv("CLAUDE_PROJECT_DIR")
	if start == "" {
		var err error
		if start, err = os.Getwd(); err != nil {
			return project{}, fmt.Errorf("cannot read the current folder: %w", err)
		}
	}
	return projectFromFolder(start), nil
}

func projectFromFolder(start string) project {
	folder := cleanFolder(start)
	root := gitRoot(folder)
	if root == "" {
		root = folder
	}
	home, _ := os.UserHomeDir()
	if root == filepath.Dir(root) || (home != "" && root == cleanFolder(home)) {
		return project{}
	}
	name := readableName(filepath.Base(root))
	sum := sha256.Sum256([]byte(filepath.ToSlash(root)))
	return project{ID: name + "-" + hex.EncodeToString(sum[:5]), Name: name}
}

func cleanFolder(path string) string {
	if absolute, err := filepath.Abs(path); err == nil {
		path = absolute
	}
	if real, err := filepath.EvalSymlinks(path); err == nil {
		path = real
	}
	return filepath.Clean(path)
}

// gitRoot walks up to the repository that contains folder. A linked worktree
// resolves to its main repository, so parallel worktrees share one memory.
func gitRoot(folder string) string {
	for {
		marker := filepath.Join(folder, ".git")
		if info, err := os.Stat(marker); err == nil {
			if info.IsDir() {
				return folder
			}
			if data, err := os.ReadFile(marker); err == nil {
				target := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(string(data)), "gitdir:"))
				if !filepath.IsAbs(target) {
					target = filepath.Join(folder, target)
				}
				if main, _, linked := strings.Cut(filepath.ToSlash(target), "/.git/worktrees/"); linked {
					return cleanFolder(filepath.FromSlash(main))
				}
			}
			return folder
		}
		parent := filepath.Dir(folder)
		if parent == folder {
			return ""
		}
		folder = parent
	}
}

func readableName(base string) string {
	name := strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == '.' || r == '_' || r == '-' {
			return r
		}
		return '-'
	}, base)
	if letters := []rune(name); len(letters) > 40 {
		name = string(letters[:40])
	}
	return name
}
