package main

import (
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/sagernet/sing-box/option"
)

func TestPanelFieldMetadataIsCommitted(t *testing.T) {
	out, err := generateBoth()
	if err != nil {
		t.Fatal(err)
	}

	data, err := os.ReadFile("../../apps/web/src/shared/api/fieldMetadata.generated.ts")
	if err != nil {
		t.Fatal(err)
	}
	if out.metadata != string(data) {
		t.Error("fieldMetadata.generated.ts differs from the generator output, run make schema")
	}
}

func TestFieldMetadataReadsIndependentDeprecationMarkers(t *testing.T) {
	type options struct {
		Omitted bool `json:"omitted,omitempty" schema:"omit"`
		Old     bool `json:"old,omitempty"`
		Current bool `json:"current,omitempty"`
	}

	typ := reflect.TypeFor[options]()
	w := newWalker(&docSet{text: map[string]string{goTypeName(typ) + ".Old": "Deprecated: use new_value instead"}})
	root := w.plainStruct(typ, "root")
	for _, field := range root.fields {
		if field.metadata.Deprecated != (field.name != "current") {
			t.Errorf("deprecated status of %q: %v", field.name, field.metadata.Deprecated)
		}
	}
}

func TestMarkdownFieldMetadataUsesFieldSections(t *testing.T) {
	const document = "### Fields\n\n#### up_mbps, down_mbps\n\n==Required==\n\n" +
		"Bandwidth in megabits per second.\n\n" +
		"#### bind_interface\n\n!!! quote \"\"\n\n    Only supported on Linux.\n\n" +
		"Bind to this interface.\n\n" +
		"#### download_detour\n\n!!! failure \"Deprecated in 1.14.0\"\n\n" +
		"    Use `http_client` instead.\n\nTag of the outbound.\n\n" +
		"#### http_client\n\nHTTP client for downloads.\n\n!!! failure \"Implicit default deprecated in 1.14.0\"\n\n" +
		"    Use an explicit HTTP client.\n\n" +
		"### Other\n\n#### download_detour\n\nAn unrelated field.\n\n" +
		"```md\n#### pretend_key\n\nA fenced block.\n```"
	const page = "https://example.test/pinned.md"
	fields := parseMarkdownFields(document, page)
	for _, key := range []string{"up_mbps", "down_mbps"} {
		metadata, ok := selectMarkdownField(fields[key], "fields", false)
		if !ok || metadata.description != "Bandwidth in megabits per second." || metadata.source != page+"#up_mbps-down_mbps" {
			t.Errorf("grouped heading %q: %+v", key, metadata)
		}
	}
	if metadata := fields["bind_interface"][0]; metadata.platform != "Linux" || metadata.description != "Bind to this interface." {
		t.Errorf("Linux field: %+v", metadata)
	}
	if metadata, ok := selectMarkdownField(fields["download_detour"], "fields", false); !ok ||
		!metadata.deprecated || metadata.replacement != "http_client" || !strings.Contains(metadata.description, "Use http_client instead.") {
		t.Errorf("deprecated field: %+v", metadata)
	}
	if metadata, ok := selectMarkdownField(fields["download_detour"], "", false); ok {
		t.Errorf("ambiguous heading yielded metadata: %+v", metadata)
	}
	if metadata := fields["http_client"][0]; metadata.deprecated || metadata.description != "HTTP client for downloads." {
		t.Errorf("deprecated default should not deprecate field: %+v", metadata)
	}
	if _, ok := fields["pretend_key"]; ok {
		t.Error("fenced example became a field")
	}
}

func TestFieldCatalogKeepsVariantMetadataSeparate(t *testing.T) {
	const registry = "example"
	old := fieldMetadata{
		Label:       fieldText{EN: "Setting"},
		Description: fieldText{EN: "Old.", RU: "Старое."},
		Deprecated:  true,
		Replacement: "next",
	}
	live := fieldMetadata{
		Label:       fieldText{EN: "Setting"},
		Description: fieldText{EN: "Current."},
	}

	catalog := map[string]fieldMetadata{}
	addMetadataRegistry(catalog, registry, map[string]map[string]fieldMetadata{
		"old":  {"setting": old},
		"live": {"setting": live},
	})
	if got := catalog["example::setting"]; got != (fieldMetadata{Label: fieldText{EN: "Setting"}}) {
		t.Errorf("shared metadata leaked a variant: %+v", got)
	}
	if catalog["example:old:setting"] != old || catalog["example:live:setting"] != live {
		t.Errorf("variant metadata was lost: %+v", catalog)
	}

	root := union(
		&schema{kind: kindObject, fields: []field{{name: "setting", schema: scalar("z.string()"), metadata: old}}},
		&schema{kind: kindObject, fields: []field{{name: "setting", schema: scalar("z.string()"), metadata: live}}},
	)
	graph, err := fieldReference(newSchemaSet(), root)
	if err != nil {
		t.Fatal(err)
	}
	edge := graph.nodes[graph.root].edges[0]
	if edge.metadata != (fieldMetadata{Label: fieldText{EN: "Setting"}}) {
		t.Errorf("MCP edge leaked a variant: %+v", edge.metadata)
	}
}

func TestPanelFieldMetadataSeparatesXHTTPTransport(t *testing.T) {
	out, err := generateBoth()
	if err != nil {
		t.Fatal(err)
	}

	for _, want := range []string{
		`"transport:xhttp:host"`,
		`"transport:xhttp:path"`,
		`"transport::mode"`,
		`"transport::download"`,
		`"Хост XHTTP (Host)"`,
		`"Путь XHTTP"`,
	} {
		if !strings.Contains(out.metadata, want) {
			t.Errorf("panel catalog is missing %s", want)
		}
	}
	for _, key := range []string{"host", "path"} {
		if strings.Contains(out.metadata, `"transport::`+key+`"`) {
			t.Errorf("XHTTP metadata leaked into the common transport field %q", key)
		}
	}
}

func TestFieldMetadataMatchesPinnedForkAndManualLayer(t *testing.T) {
	dir, err := forkDir()
	if err != nil {
		t.Fatal(err)
	}
	groups, err := collectRegistries()
	if err != nil {
		t.Fatal(err)
	}
	catalog, err := newMetadataSource(dir, groups)
	if err != nil {
		t.Fatal(err)
	}

	read := func(owner reflect.Type, key, jsonKey string) fieldMetadata {
		t.Helper()
		field, ok := owner.FieldByName(key)
		if !ok {
			t.Fatalf("%v has no %s", owner, key)
		}
		return catalog.field(owner, field, jsonKey, "")
	}

	remote := read(reflect.TypeFor[option.RemoteRuleSet](), "DownloadDetour", "download_detour")
	provider := read(reflect.TypeFor[option.ProviderRemoteOptions](), "DownloadDetour", "download_detour")
	if !remote.Deprecated || remote.Replacement != "http_client" ||
		!strings.Contains(remote.Source, "/rule-set/index.md#download_detour") ||
		!strings.Contains(remote.Description.EN, "Tag of the outbound") ||
		!strings.Contains(remote.Description.RU, "HTTP-клиент") || provider.Deprecated || provider.Replacement != "" {
		t.Errorf("remote metadata %+v, provider metadata %+v", remote, provider)
	}
	initialPath := read(reflect.TypeFor[option.RemoteRuleSet](), "InitialPath", "initial_path")
	if initialPath.Description.EN == "" || initialPath.Description.RU == "" {
		t.Errorf("initial path should carry curated EN and RU descriptions: %+v", initialPath)
	}
	localPath := read(reflect.TypeFor[option.LocalRuleSet](), "Path", "path")
	if localPath.Description.EN == "" || localPath.Description.RU != "" {
		t.Errorf("local rule-set path should use English documentation when Russian text is absent: %+v", localPath)
	}
	marker := read(reflect.TypeFor[option.DNSClientOptions](), "IndependentCache", "independent_cache")
	if !marker.Deprecated {
		t.Errorf("omit-tagged DNS field should be deprecated: %+v", marker)
	}
	group := read(reflect.TypeFor[option.GroupCommonOption](), "Outbounds", "outbounds")
	root := read(reflect.TypeFor[option.Options](), "Outbounds", "outbounds")
	if group.Label.EN != "Group members" || root.Label.EN != "Outbounds" {
		t.Errorf("scoped labels leaked: group %+v, root %+v", group.Label, root.Label)
	}
}

func TestManualFieldMetadataRejectsStaleSelectors(t *testing.T) {
	catalog := &metadataSource{
		manual: fieldManual{
			Fields: map[string]manualFieldMetadata{
				"option.Gone.Field":  {Deprecated: true},
				"option.Stale.Field": {Target: "missing_field"},
			},
			Notes: map[string]fieldText{"missing.field": {EN: "Note", RU: "Справка"}},
		},
		usedField:      map[string]bool{"option.Stale.Field": true},
		resolvedTarget: map[string]bool{},
	}
	graph, err := fieldReference(newSchemaSet(), &schema{kind: kindObject})
	if err != nil {
		t.Fatal(err)
	}
	err = catalog.check(graph)
	if err == nil ||
		!strings.Contains(err.Error(), "declaration option.Gone.Field") ||
		!strings.Contains(err.Error(), "target option.Stale.Field") ||
		!strings.Contains(err.Error(), "note missing.field") {
		t.Errorf("stale selectors not reported: %v", err)
	}
}

func TestResolveReplacementTargetsHandlesSiblingParentAndOmission(t *testing.T) {
	fields := map[string]fieldMetadata{
		"tls.acme": {
			Deprecated:  true,
			Replacement: "certificate_provider",
		},
		"tls.certificate_provider": {},
		"experimental.clash_api.cache_file": {
			Deprecated: true,
			targetSpec: "../cache_file.path",
			targetDecl: "option.ClashAPIOptions.CacheFile",
		},
		"experimental.cache_file.path": {},
		"experimental.clash_api.cross_section": {
			Deprecated: true,
			targetSpec: "../../dns.final",
		},
		"dns.final": {},
		"suppressed": {
			Deprecated:  true,
			Replacement: "live",
			targetSpec:  "-",
		},
		"deprecated_target_source": {
			Deprecated:  true,
			Replacement: "also_deprecated",
		},
		"also_deprecated": {
			Deprecated: true,
		},
		"missing_target_source": {
			Deprecated:  true,
			Replacement: "does_not_exist",
		},
		"live": {},
	}

	resolved := map[string]bool{}
	resolveReplacementTargets(fields, "root", resolved)

	if got := fields["tls.acme"].ReplacementTarget; got.Path != "tls.certificate_provider" {
		t.Errorf("sibling target not resolved: %+v", got)
	}
	if got := fields["experimental.clash_api.cache_file"].ReplacementTarget; got.Path != "experimental.cache_file.path" {
		t.Errorf("parent target not resolved: %+v", got)
	}
	if !resolved["option.ClashAPIOptions.CacheFile"] {
		t.Error("resolved manual target declaration was not recorded")
	}
	for _, key := range []string{
		"experimental.clash_api.cross_section",
		"suppressed",
		"deprecated_target_source",
		"missing_target_source",
	} {
		if got := fields[key].ReplacementTarget; got != (replacementTarget{}) {
			t.Errorf("%s should omit replacementTarget, got %+v", key, got)
		}
	}
}
