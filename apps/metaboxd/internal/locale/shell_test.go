//go:build unix

package locale

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"testing"
	"unicode"
)

// TestShellTextsFollowLang runs the init-script catalogue and install.sh under sh in
// both languages.
func TestShellTextsFollowLang(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("no sh on this host")
	}

	catalogue, err := filepath.Abs(filepath.Join(moduleRoot, "package/lib/metabox/locale.sh"))
	if err != nil {
		t.Fatal(err)
	}

	install, err := filepath.Abs(filepath.Join(moduleRoot, "../../install.sh"))
	if err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		lang        Lang
		wantInit    string
		wantInstall string
		wantOption  string
	}{
		{
			lang:        English,
			wantInit:    "metaboxd: /usr/bin/metaboxd is missing\n",
			wantInstall: "install.sh: unknown channel: beta\n",
			wantOption:  "install.sh: unknown option: --bogus\n",
		},
		{
			lang:        Russian,
			wantInit:    "metaboxd: /usr/bin/metaboxd отсутствует\n",
			wantInstall: "install.sh: неизвестный канал: beta\n",
			wantOption:  "install.sh: неизвестный параметр: --bogus\n",
		},
	}

	for _, tt := range tests {
		t.Run(string(tt.lang), func(t *testing.T) {
			cmd := exec.CommandContext(t.Context(), sh, "-c", `. "$1"; mb_msg metaboxd "%s is missing" /usr/bin/metaboxd`, "sh", catalogue)
			cmd.Env = []string{"MB_LANG=" + string(tt.lang), "PATH=/usr/bin:/bin"}

			out, err := cmd.CombinedOutput()
			if err != nil {
				t.Fatalf("init catalogue: %v: %s", err, out)
			}

			if string(out) != tt.wantInit {
				t.Errorf("init message %q, want %q", out, tt.wantInit)
			}

			// An unknown channel stops the script before any check of the router.
			cmd = exec.CommandContext(t.Context(), sh, install, "--lang", string(tt.lang), "--channel", "beta")
			cmd.Env = []string{"PATH=/usr/bin:/bin"}

			out, _ = cmd.CombinedOutput()
			if got := string(out); !strings.HasSuffix(got, tt.wantInstall) {
				t.Errorf("install.sh --channel beta: got %q, want suffix %q", got, tt.wantInstall)
			}

			cmd = exec.CommandContext(t.Context(), sh, install, "--lang", string(tt.lang), "--bogus")
			cmd.Env = []string{"PATH=/usr/bin:/bin"}

			out, _ = cmd.CombinedOutput()
			if got := string(out); !strings.HasSuffix(got, tt.wantOption) {
				t.Errorf("install.sh --bogus: got %q, want suffix %q", got, tt.wantOption)
			}
		})
	}

	t.Run("help", func(t *testing.T) {
		cmd := exec.CommandContext(t.Context(), sh, install, "--help")
		cmd.Env = []string{"PATH=/usr/bin:/bin"}

		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("install.sh --help: %v: %s", err, out)
		}

		text := string(out)
		if !strings.Contains(text, "--lang") || !strings.Contains(text, "metabox.main.lang") {
			t.Errorf("install.sh --help missing language option docs: %q", text)
		}
	})
}

// TestInstallScriptCatalogue parses every bilingual msg/say/die call in install.sh and
// verifies completeness: non-empty English and Russian pairs, matching printf format
// verbs in order, Cyrillic in Russian texts, and compliance with the product glossary.
func TestInstallScriptCatalogue(t *testing.T) {
	scriptPath := filepath.Join(moduleRoot, "../../install.sh")

	raw, err := os.ReadFile(scriptPath)
	if err != nil {
		t.Fatalf("read install.sh: %v", err)
	}

	calls := parseInstallCalls(t, string(raw))
	if len(calls) < 20 {
		t.Fatalf("parsed only %d bilingual calls in install.sh, want at least 20", len(calls))
	}

	// Proper package/binary names that stay identical in both languages.
	properNames := map[string]bool{
		"metaboxd":             true,
		"sing-box-extended %s": true,
	}

	forbidden := readForbiddenWords(t)

	for _, c := range calls {
		if strings.TrimSpace(c.en) == "" {
			t.Errorf("install.sh:%d (%s): empty English text", c.line, c.fn)
		}

		if strings.TrimSpace(c.ru) == "" {
			t.Errorf("install.sh:%d (%s): empty Russian text for %q", c.line, c.fn, c.en)
		}

		if strings.ContainsAny(c.en, "$`") {
			t.Errorf("install.sh:%d (%s): English text %q interpolates a value, pass it as a printf argument", c.line, c.fn, c.en)
		}

		if strings.ContainsAny(c.ru, "$`") {
			t.Errorf("install.sh:%d (%s): Russian text %q interpolates a value, pass it as a printf argument", c.line, c.fn, c.ru)
		}

		if got, want := orderedVerbs(c.ru), orderedVerbs(c.en); !slices.Equal(got, want) {
			t.Errorf("install.sh:%d (%s): Russian text for %q formats %v, English formats %v", c.line, c.fn, c.en, got, want)
		}

		if !properNames[c.en] && !hasCyrillic(c.ru) {
			t.Errorf("install.sh:%d (%s): Russian text %q for %q contains no Cyrillic", c.line, c.fn, c.ru, c.en)
		}

		for _, w := range forbidden {
			if w.word == "sing-box" {
				// install.sh explicitly names the sing-box-extended package and /etc/init.d/sing-box service.
				continue
			}

			if (w.lang == "all" || w.lang == "en") && w.pattern.MatchString(c.en) {
				t.Errorf("install.sh:%d (%s): English text %q contains forbidden word %q", c.line, c.fn, c.en, w.word)
			}

			if (w.lang == "all" || w.lang == "ru") && w.pattern.MatchString(c.ru) {
				t.Errorf("install.sh:%d (%s): Russian text %q contains forbidden word %q", c.line, c.fn, c.ru, w.word)
			}
		}
	}
}

type installCall struct {
	fn   string
	en   string
	ru   string
	line int
}

// parseInstallCalls scans install.sh for every msg/say/die invocation outside comments,
// heredocs, and the helper definitions themselves, extracting its first two quoted args.
func parseInstallCalls(t *testing.T, src string) []installCall {
	t.Helper()

	var calls []installCall

	n := len(src)
	line := 1
	i := 0

	skipSpaces := func() {
		for i < n && (src[i] == ' ' || src[i] == '\t') {
			i++
		}
	}

	readQuoted := func() (string, bool) {
		skipSpaces()

		if i >= n || (src[i] != '"' && src[i] != '\'') {
			return "", false
		}

		quote := src[i]
		i++

		var b strings.Builder

		for i < n {
			ch := src[i]
			if ch == '\n' {
				line++
			}

			if quote == '"' && ch == '\\' && i+1 < n {
				i++
				b.WriteByte(src[i])
				i++

				continue
			}

			if ch == quote {
				i++

				return b.String(), true
			}

			b.WriteByte(ch)
			i++
		}

		return "", false
	}

	atCmdStart := true

	for i < n {
		ch := src[i]

		if ch == '\n' {
			line++
			i++
			atCmdStart = true

			continue
		}

		if ch == ' ' || ch == '\t' {
			i++

			continue
		}

		if ch == '#' && atCmdStart {
			for i < n && src[i] != '\n' {
				i++
			}

			continue
		}

		if strings.HasPrefix(src[i:], "<<EOF") {
			for i < n && src[i] != '\n' {
				i++
			}

			for i < n {
				if src[i] == '\n' {
					line++
					i++

					if strings.HasPrefix(src[i:], "EOF\n") || src[i:] == "EOF" {
						i += len("EOF")

						break
					}

					continue
				}

				i++
			}

			atCmdStart = false

			continue
		}

		// Command separators allow a new command on the same line.
		if ch == ';' || ch == ')' {
			i++
			atCmdStart = true

			continue
		}

		if strings.HasPrefix(src[i:], "||") || strings.HasPrefix(src[i:], "&&") {
			i += 2
			atCmdStart = true

			continue
		}

		if atCmdStart {
			for _, fn := range []string{"msg", "say", "die"} {
				if !strings.HasPrefix(src[i:], fn) {
					continue
				}

				end := i + len(fn)
				if end < n && src[end] != ' ' && src[end] != '\t' && src[end] != '(' {
					continue
				}

				if end < n && src[end] == '(' {
					i = end
					atCmdStart = false

					break
				}

				callLine := line
				i = end

				first, ok := readQuoted()
				if !ok {
					t.Errorf("install.sh:%d (%s): first argument is not a quoted literal", callLine, fn)

					break
				}

				// Wrapper forwarding inside say() and die().
				if fn == "msg" && first == "$@" {
					atCmdStart = false

					break
				}

				second, ok := readQuoted()
				if !ok {
					t.Errorf("install.sh:%d (%s): missing second (Russian) quoted literal for %q", callLine, fn, first)

					break
				}

				calls = append(calls, installCall{fn: fn, en: first, ru: second, line: callLine})
				atCmdStart = false

				break
			}
		}

		// Skip over quoted strings outside msg/say/die so separators inside them do not trigger.
		if i < n && (src[i] == '"' || src[i] == '\'') {
			readQuoted()
			atCmdStart = false

			continue
		}

		if i < n && src[i] != '\n' {
			i++
			atCmdStart = false
		}
	}

	return calls
}

func orderedVerbs(s string) []string {
	var found []string

	for _, m := range verbPattern.FindAllStringSubmatch(s, -1) {
		if m[1] != "%" {
			found = append(found, m[1])
		}
	}

	return found
}

func hasCyrillic(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Cyrillic, r) {
			return true
		}
	}

	return false
}

type forbiddenWord struct {
	lang    string
	word    string
	pattern *regexp.Regexp
}

var forbiddenItemPattern = regexp.MustCompile(`(?m)^- (en|ru|all): ` + "`([^`]+)`$")

func readForbiddenWords(t *testing.T) []forbiddenWord {
	t.Helper()

	glossaryPath := filepath.Join(moduleRoot, "../../apps/web/docs/guides/Glossary.md")

	raw, err := os.ReadFile(glossaryPath)
	if err != nil {
		t.Fatalf("read Glossary.md: %v", err)
	}

	_, section, ok := strings.Cut(string(raw), "## Forbidden in texts\n")
	if !ok {
		t.Fatal("Glossary.md: missing '## Forbidden in texts' section")
	}

	if before, _, cut := strings.Cut(section, "\n## "); cut {
		section = before
	}

	var words []forbiddenWord

	for _, m := range forbiddenItemPattern.FindAllStringSubmatch(section, -1) {
		lang, word := m[1], m[2]
		pattern := regexp.MustCompile(`(?i)(?:^|[^\p{L}\p{N}])` + regexp.QuoteMeta(word))
		words = append(words, forbiddenWord{lang: lang, word: word, pattern: pattern})
	}

	if len(words) < 5 {
		t.Fatalf("parsed only %d forbidden words from Glossary.md, want at least 5", len(words))
	}

	return words
}

// Without --lang and without a terminal, as under ssh or a script, install.sh goes on in
// English instead of stopping on the language question.
func TestInstallWithoutTerminal(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("no sh on this host")
	}

	install, err := filepath.Abs(filepath.Join(moduleRoot, "../../install.sh"))
	if err != nil {
		t.Fatal(err)
	}

	cmd := exec.CommandContext(t.Context(), sh, install, "--channel", "beta")
	cmd.Env = []string{"PATH=/usr/bin:/bin"}
	// A new session has no controlling terminal, so /dev/tty cannot be opened.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}

	out, _ := cmd.CombinedOutput()
	if got, want := string(out), "install.sh: unknown channel: beta\n"; got != want {
		t.Errorf("install.sh %q, want %q", got, want)
	}
}
