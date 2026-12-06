package main

import (
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

type markdownPage struct {
	path             string
	section          string
	sameNamedSection bool
}

type markdownField struct {
	section     string
	description string
	source      string
	platform    string
	replacement string
	deprecated  bool
}

func readMarkdownFields(dir, version string) (map[string]map[string][]markdownField, error) {
	root, err := os.OpenRoot(filepath.Join(dir, "docs", "configuration"))
	if err != nil {
		return nil, fmt.Errorf("opening fork field documentation: %w", err)
	}
	defer func() { _ = root.Close() }()

	pages := map[string]map[string][]markdownField{}
	err = fs.WalkDir(root.FS(), ".", func(file string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() || !strings.HasSuffix(file, ".md") || strings.HasSuffix(file, ".zh.md") {
			return nil
		}

		data, err := root.ReadFile(filepath.FromSlash(file))
		if err != nil {
			return err
		}
		source := "https://github.com/shtorm-7/sing-box-extended/blob/" + version + "/docs/configuration/" + file
		pages[file] = parseMarkdownFields(string(data), source)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("reading fork field documentation: %w", err)
	}
	return pages, nil
}

func markdownOwners(groups []registryGroup, pages map[string]map[string][]markdownField) map[string][]markdownPage {
	locations := map[string]string{
		"inbound": "inbound", "outbound": "outbound", "endpoint": "endpoint", "dns": "dns/server",
		"service": "service", "certificate_provider": "shared/certificate-provider",
	}

	byOwner := map[string][]markdownPage{}
	for _, group := range groups {
		location := locations[group.name]
		if location == "" {
			continue
		}

		for _, entry := range group.entries {
			filename := path.Join(location, entry.key+".md")
			if _, ok := pages[filename]; ok {
				owner := goTypeName(deref(entry.typ))
				byOwner[owner] = append(byOwner[owner], markdownPage{path: filename})
			}
		}
	}
	for owner, candidates := range byOwner {
		if len(candidates) != 1 {
			delete(byOwner, owner)
		}
	}

	shared := map[string]string{
		"DialerOptions":            "shared/dial.md",
		"ListenOptions":            "shared/listen.md",
		"ServerOptions":            "outbound/hysteria.md",
		"QUICOptions":              "shared/quic.md",
		"InboundMultiplexOptions":  "shared/multiplex.md",
		"OutboundMultiplexOptions": "shared/multiplex.md",
		"UDPOverTCPOptions":        "shared/udp-over-tcp.md",
		"HTTPClientOptions":        "shared/http-client.md",
		"OutboundTLSOptions":       "shared/tls.md",
		"InboundTLSOptions":        "shared/tls.md",
		"LogOptions":               "log/index.md",
		"RouteOptions":             "route/index.md",
		"GeoIPOptions":             "route/geoip.md",
		"GeositeOptions":           "route/geosite.md",
		"RawDefaultRule":           "route/rule.md",
		"LogicalRule":              "route/rule.md",
		"RawDefaultDNSRule":        "dns/rule.md",
		"LogicalDNSRule":           "dns/rule.md",
		"RawDNSOptions":            "dns/index.md",
		"DNSOptions":               "dns/index.md",
		"DNSClientOptions":         "dns/index.md",
		"DNSFakeIPOptions":         "dns/fakeip.md",
		"DNSFakeIPOptionsLegacy":   "dns/fakeip.md",
		"RouteActionOptions":       "route/rule_action.md",
		"RemoteRuleSet":            "rule-set/index.md",
		"LocalRuleSet":             "rule-set/index.md",
		"InlineRuleSet":            "rule-set/index.md",
		"RuleSet":                  "rule-set/index.md",
		"HeadlessRule":             "rule-set/headless-rule.md",
		"DefaultHeadlessRule":      "rule-set/headless-rule.md",
		"LogicalHeadlessRule":      "rule-set/headless-rule.md",
		"ExperimentalOptions":      "experimental/index.md",
		"CacheFileOptions":         "experimental/cache-file.md",
		"ClashAPIOptions":          "experimental/clash-api.md",
		"V2RayAPIOptions":          "experimental/v2ray-api.md",
		"V2RayStatsServiceOptions": "experimental/v2ray-api.md",
		"NTPOptions":               "ntp/index.md",
	}
	for owner, file := range shared {
		byOwner["option."+owner] = []markdownPage{{path: file}}
	}

	sections := map[string]markdownPage{
		"RawRouteOptionsActionOptions": {path: "route/rule_action.md", section: "route-options"},
		"RouteActionOptions":           {path: "route/rule_action.md", section: ""},
		"RouteOptionsActionOptions":    {path: "route/rule_action.md", section: "route-options"},
		"RejectActionOptions":          {path: "route/rule_action.md", section: "reject"},
		"RouteActionSniff":             {path: "route/rule_action.md", section: "sniff"},
		"RouteActionResolve":           {path: "route/rule_action.md", section: "resolve"},
		"DNSRouteActionOptions":        {path: "dns/rule_action.md", section: "route"},
		"DNSRouteOptionsActionOptions": {path: "dns/rule_action.md", section: "route"},
		"DNSRouteActionPredefined":     {path: "dns/rule_action.md", section: "predefined"},
		"OutboundRealityOptions":       {path: "shared/tls.md", section: "reality fields", sameNamedSection: true},
		"InboundRealityOptions":        {path: "shared/tls.md", section: "reality fields", sameNamedSection: true},
		"InboundACMEOptions":           {path: "shared/tls.md", section: "acme"},
	}
	for owner, page := range sections {
		byOwner["option."+owner] = []markdownPage{page}
	}
	return byOwner
}

var (
	markdownHeading = regexp.MustCompile(`^(#{1,6})[ \t]+(.+?)\s*#*\s*$`)
	markdownKey     = regexp.MustCompile(`^[a-z][a-z0-9_]*(?:[.\-][a-z0-9_]+)*$`)
	inlineLink      = regexp.MustCompile(`\[([^\]]+)\]\([^)]+\)`)
	replacementHint = regexp.MustCompile("(?i)\\buse (?:[a-z ]+ )?`([a-z][a-z0-9_]*(?:\\.[a-z0-9_]+)*)`(?: instead|$)")
)

func parseMarkdownFields(document, source string) map[string][]markdownField {
	fields := map[string][]markdownField{}
	var headings []struct {
		level int
		title string
	}
	var keys, body []string
	var section, anchor, fence string
	anchors := map[string]int{}

	flush := func() {
		if len(keys) == 0 {
			return
		}
		doc := markdownFieldContents(body)
		doc.source = source + "#" + anchor
		doc.section = section
		for _, key := range keys {
			fields[key] = append(fields[key], doc)
		}
	}
	for line := range strings.SplitSeq(document, "\n") {
		trimmed := strings.TrimSpace(line)
		fenceStart := strings.HasPrefix(trimmed, "```") || strings.HasPrefix(trimmed, "~~~")
		if fence != "" {
			if strings.HasPrefix(trimmed, fence) {
				fence = ""
			}
			continue
		}
		if fenceStart {
			fence = trimmed[:3]
			body = append(body, "")
			continue
		}

		match := markdownHeading.FindStringSubmatch(line)
		if match == nil {
			body = append(body, line)
			continue
		}

		flush()
		body = nil

		level := len(match[1])
		title := strings.TrimSpace(strings.ReplaceAll(match[2], "`", ""))
		for len(headings) > 0 && headings[len(headings)-1].level >= level {
			headings = headings[:len(headings)-1]
		}
		var parent []string
		for _, h := range headings {
			parent = append(parent, strings.ToLower(h.title))
		}
		section = strings.Join(parent, "/")
		headings = append(headings, struct {
			level int
			title string
		}{level, title})

		anchor = markdownAnchor(title)
		duplicates := anchors[anchor]
		anchors[anchor]++
		if duplicates > 0 {
			anchor += fmt.Sprintf("-%d", duplicates)
		}

		keys = nil
		for part := range strings.SplitSeq(title, ",") {
			key := strings.TrimSpace(part)
			if level < 4 || !markdownKey.MatchString(key) {
				keys = nil
				break
			}
			keys = append(keys, key)
		}
	}
	flush()
	return fields
}

func markdownAnchor(title string) string {
	title = strings.ToLower(title)
	return strings.Map(func(r rune) rune {
		switch {
		case r == ' ':
			return '-'
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9', r == '-', r == '_':
			return r
		default:
			return -1
		}
	}, title)
}

func selectMarkdownField(fields []markdownField, section string, sameNamedSection bool) (markdownField, bool) {
	var possible []markdownField
	for _, field := range fields {
		if section == "" || slices.Contains(strings.Split(field.section, "/"), section) {
			possible = append(possible, field)
		}
	}
	if len(possible) == 1 {
		return possible[0], true
	}
	if sameNamedSection && len(possible) > 1 {
		first := possible[0]
		// REALITY shares same-named groups between listening and connecting. Only
		// an identical unqualified field can be described by a common heading.
		for _, candidate := range possible[1:] {
			if first.description != candidate.description || first.deprecated != candidate.deprecated || first.platform != candidate.platform || first.replacement != candidate.replacement {
				return markdownField{}, false
			}
		}
		return first, true
	}
	return markdownField{}, false
}

func markdownFieldContents(lines []string) markdownField {
	var out markdownField
	var paragraph, deprecatedLines []string
	var firstParagraph []string
	var inDeprecation bool

	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		lower := strings.ToLower(trimmed)
		switch {
		case strings.HasPrefix(lower, `!!! failure "deprecated`), strings.HasPrefix(lower, `!!! warning "deprecated`):
			out.deprecated = true
			inDeprecation = true
			continue
		case strings.HasPrefix(lower, "only supported on "):
			out.platform = strings.TrimSuffix(trimmed[len("Only supported on "):], ".")
		}
		if inDeprecation && (strings.HasPrefix(line, "    ") || strings.HasPrefix(line, "\t")) {
			deprecatedLines = append(deprecatedLines, trimmed)
			continue
		}
		if trimmed == "" {
			if len(paragraph) > 0 && firstParagraph == nil {
				firstParagraph = paragraph
			}
			paragraph = nil
			continue
		}
		inDeprecation = false
		if strings.HasPrefix(trimmed, "!!!") || strings.HasPrefix(trimmed, "===") || strings.HasPrefix(trimmed, "==") || (len(line) > 0 && (line[0] == ' ' || line[0] == '\t')) {
			continue
		}
		if firstParagraph == nil {
			paragraph = append(paragraph, trimmed)
		}
	}
	if firstParagraph == nil {
		firstParagraph = paragraph
	}
	text := strings.Join(firstParagraph, " ")
	if out.deprecated {
		advice := strings.Join(deprecatedLines, " ")
		out.replacement = replacementOf(advice)
		if advice != "" {
			text = strings.TrimSpace(text + " " + advice)
		}
	}

	out.description = plainMarkdown(text)
	return out
}

func replacementOf(text string) string {
	match := replacementHint.FindStringSubmatch(text)
	if match != nil {
		return match[1]
	}
	// Godoc often names the replacement directly without Markdown.
	words := strings.Fields(strings.TrimSpace(strings.TrimPrefix(text, "Deprecated:")))
	if (len(words) == 2 || len(words) == 3 && words[2] == "instead") &&
		strings.EqualFold(words[0], "use") && markdownKey.MatchString(words[1]) && strings.Contains(words[1], "_") {
		return words[1]
	}
	return ""
}

func plainMarkdown(text string) string {
	text = inlineLink.ReplaceAllString(text, "$1")
	return strings.NewReplacer("`", "", "**", "", "==", "").Replace(text)
}
