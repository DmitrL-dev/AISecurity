package main

import (
	"regexp"
	"strings"
	"unicode"
)

// A memory is read back in every later session and lives in a plain file, so a
// password or a key must not become one. These are the formats that can be told
// from ordinary text; the check is a safety net, not a scanner.
var secretFormats = []struct {
	name    string
	pattern *regexp.Regexp
}{
	{"a private key", regexp.MustCompile(`-----BEGIN [A-Z ]*PRIVATE KEY`)},
	{"an AWS access key", regexp.MustCompile(`\b(?:AKIA|ASIA)[A-Z0-9]{16}\b`)},
	{"a GitHub token", regexp.MustCompile(`\b(?:gh[opsur]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})`)},
	{"a GitLab token", regexp.MustCompile(`\bglpat-[A-Za-z0-9_-]{20,}`)},
	{"a Slack token", regexp.MustCompile(`\bxox[abeoprs]-[A-Za-z0-9-]{10,}`)},
	{"a Google API key", regexp.MustCompile(`\bAIza[A-Za-z0-9_-]{35}`)},
	{"an npm token", regexp.MustCompile(`\bnpm_[A-Za-z0-9]{36}`)},
	{"a Hugging Face token", regexp.MustCompile(`\bhf_[A-Za-z0-9]{30,}`)},
	{"a signed web token", regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.`)},
}

var (
	modelKey       = regexp.MustCompile(`\bsk-[A-Za-z0-9_-]{20,}`)
	addressLogin   = regexp.MustCompile(`\b[a-zA-Z][a-zA-Z0-9+.-]*://[^\s/:@]*:([^\s/@]+)@`)
	namedSecret    = regexp.MustCompile(`(?i)(?:password|passwd|passphrase|secret|token|api[ _-]?key|access[ _-]?key|пароль|токен|ключ)["']?\s*(?:[:=]|\bis\b)\s*["'` + "`" + `]?([^\s"'` + "`" + `,;]{8,})`)
	placeholderish = regexp.MustCompile(`^(?:[<$%{*]|\.\.\.|xxx|XXX)`)
)

// secretIn names the kind of secret found in text, or returns "".
func secretIn(text string) string {
	for _, format := range secretFormats {
		if format.pattern.MatchString(text) {
			return format.name
		}
	}
	for _, key := range modelKey.FindAllString(text, -1) {
		if hasLetterAndDigit(key) {
			return "an API key"
		}
	}
	for _, match := range addressLogin.FindAllStringSubmatch(text, -1) {
		if !placeholderish.MatchString(match[1]) {
			return "an address with a password inside"
		}
	}
	for _, match := range namedSecret.FindAllStringSubmatch(text, -1) {
		value := match[1]
		if hasLetterAndDigit(value) && !placeholderish.MatchString(value) && !strings.Contains(value, "://") {
			return "a password or a token"
		}
	}
	return ""
}

func hasLetterAndDigit(text string) bool {
	return strings.IndexFunc(text, unicode.IsLetter) >= 0 && strings.IndexFunc(text, unicode.IsDigit) >= 0
}
