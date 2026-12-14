package main

import (
	"bytes"
	"cmp"
	_ "embed"
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
)

//go:embed fieldnotes.json
var manualFieldNotes []byte

type fieldText struct {
	EN string `json:"en,omitempty"`
	RU string `json:"ru,omitempty"`
}

type replacementTarget struct {
	Path   string    `json:"path,omitempty"`
	Action fieldText `json:"action,omitzero"`
}

type fieldMetadata struct {
	Label             fieldText         `json:"label,omitzero"`
	Description       fieldText         `json:"description,omitzero"`
	Deprecated        bool              `json:"deprecated,omitempty"`
	Source            string            `json:"source,omitempty"`
	Platform          string            `json:"platform,omitempty"`
	Replacement       string            `json:"replacement,omitempty"`
	ReplacementTarget replacementTarget `json:"replacementTarget,omitzero"`

	targetSpec string
	targetDecl string
}

type manualFieldMetadata struct {
	Label        fieldText `json:"label,omitzero"`
	Description  fieldText `json:"description,omitzero"`
	Deprecated   bool      `json:"deprecated,omitempty"`
	Source       string    `json:"source,omitempty"`
	Platform     string    `json:"platform,omitempty"`
	Replacement  string    `json:"replacement,omitempty"`
	Target       string    `json:"target,omitempty"`
	TargetAction fieldText `json:"targetAction,omitzero"`
}

type fieldManual struct {
	Labels map[string]fieldText           `json:"labels"`
	Fields map[string]manualFieldMetadata `json:"fields"`
	Notes  map[string]fieldText           `json:"notes"`
}

type metadataSource struct {
	manual         fieldManual
	pages          map[string]map[string][]markdownField
	owners         map[string][]markdownPage
	usedLabel      map[string]bool
	usedField      map[string]bool
	resolvedTarget map[string]bool
}

func newMetadataSource(dir string, groups []registryGroup) (*metadataSource, error) {
	var manual fieldManual

	decoder := json.NewDecoder(bytes.NewReader(manualFieldNotes))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&manual); err != nil {
		return nil, fmt.Errorf("fieldnotes.json: %w", err)
	}

	pages, err := readMarkdownFields(dir, forkVersion)
	if err != nil {
		return nil, err
	}

	return &metadataSource{
		manual:         manual,
		pages:          pages,
		owners:         markdownOwners(groups, pages),
		usedLabel:      map[string]bool{},
		usedField:      map[string]bool{},
		resolvedTarget: map[string]bool{},
	}, nil
}

func (s *metadataSource) field(owner reflect.Type, f reflect.StructField, name, comment string) fieldMetadata {
	out := fieldMetadata{Deprecated: f.Tag.Get("schema") == "omit" || strings.HasPrefix(comment, "Deprecated:")}
	if s == nil {
		return out
	}

	goName := goTypeName(owner)
	for _, page := range s.owners[goName] {
		doc, ok := selectMarkdownField(s.pages[page.path][name], page.section, page.sameNamedSection)
		if !ok {
			continue
		}

		out.Deprecated = out.Deprecated || doc.deprecated
		out.Source = doc.source
		out.Platform = doc.platform
		out.Description.EN = doc.description
		out.Replacement = doc.replacement
		break
	}

	if strings.HasPrefix(comment, "Deprecated:") {
		out.Replacement = cmp.Or(out.Replacement, replacementOf(comment))
		comment = strings.TrimSpace(strings.TrimPrefix(comment, "Deprecated:"))
	}
	out.Description.EN = cmp.Or(out.Description.EN, comment)
	out.Label = s.label(name)

	decl := goName + "." + f.Name
	if manual, ok := s.manual.Fields[decl]; ok {
		s.usedField[decl] = true
		out.Label = preferText(manual.Label, out.Label)
		out.Description = preferText(manual.Description, out.Description)
		out.Deprecated = out.Deprecated || manual.Deprecated
		out.Source = cmp.Or(manual.Source, out.Source)
		out.Platform = cmp.Or(manual.Platform, out.Platform)
		out.Replacement = cmp.Or(manual.Replacement, out.Replacement)
		out.targetSpec = manual.Target
		out.ReplacementTarget.Action = manual.TargetAction
		if manual.Target != "" || manual.TargetAction != (fieldText{}) {
			out.targetDecl = decl
		}
	}

	return out
}

func (s *metadataSource) label(name string) fieldText {
	if s == nil {
		return fieldText{}
	}
	if text, ok := s.manual.Labels[name]; ok {
		s.usedLabel[name] = true
		return text
	}
	return fieldText{}
}

func (s *metadataSource) check(g *fieldGraph) error {
	var missing []string
	for _, key := range sortedKeys(s.manual.Labels) {
		if !s.usedLabel[key] || s.manual.Labels[key] == (fieldText{}) {
			missing = append(missing, "label "+key)
		}
	}
	for _, key := range sortedKeys(s.manual.Fields) {
		entry := s.manual.Fields[key]
		if !s.usedField[key] || entry == (manualFieldMetadata{}) {
			missing = append(missing, "declaration "+key)
			continue
		}
		needsTarget := (entry.Target != "" && entry.Target != "-") || entry.TargetAction != (fieldText{})
		if needsTarget && !s.resolvedTarget[key] {
			missing = append(missing, "target "+key)
		}
	}
	for _, path := range sortedKeys(s.manual.Notes) {
		if !g.hasPath(path) || s.manual.Notes[path].EN == "" || s.manual.Notes[path].RU == "" {
			missing = append(missing, "note "+path)
		}
	}

	if len(missing) > 0 {
		return fmt.Errorf("fieldnotes.json has empty or unresolved entries: %s", strings.Join(missing, ", "))
	}
	return nil
}

func preferText(first, second fieldText) fieldText {
	return fieldText{EN: cmp.Or(first.EN, second.EN), RU: cmp.Or(first.RU, second.RU)}
}

func commonMetadata(a, b fieldMetadata) fieldMetadata {
	return fieldMetadata{
		Label:             fieldText{EN: commonText(a.Label.EN, b.Label.EN), RU: commonText(a.Label.RU, b.Label.RU)},
		Description:       fieldText{EN: commonText(a.Description.EN, b.Description.EN), RU: commonText(a.Description.RU, b.Description.RU)},
		Deprecated:        a.Deprecated && b.Deprecated,
		Source:            commonText(a.Source, b.Source),
		Platform:          commonText(a.Platform, b.Platform),
		Replacement:       commonText(a.Replacement, b.Replacement),
		ReplacementTarget: commonReplacementTarget(a.ReplacementTarget, b.ReplacementTarget),
		targetSpec:        commonText(a.targetSpec, b.targetSpec),
		targetDecl:        commonText(a.targetDecl, b.targetDecl),
	}
}

func commonReplacementTarget(a, b replacementTarget) replacementTarget {
	if a == b {
		return a
	}
	return replacementTarget{}
}

func commonText(a, b string) string {
	if a == b {
		return a
	}
	return ""
}

func (g *fieldGraph) hasPath(path string) bool {
	nodes := []int{g.root}
	for key := range strings.SplitSeq(path, ".") {
		var next []int
		for _, id := range nodes {
			node := g.nodes[id]
			switch key {
			case "*":
				next = appendNewIntSlice(next, node.items)
			case "{}":
				next = appendNewIntSlice(next, node.entries)
			default:
				for _, edge := range node.edges {
					if edge.name == key {
						next = appendNewInt(next, edge.node)
					}
				}
			}
		}
		if len(next) == 0 {
			return false
		}
		nodes = next
	}
	return true
}

func appendNewIntSlice(into, items []int) []int {
	for _, item := range items {
		into = appendNewInt(into, item)
	}
	return into
}

func mergeMetadata(into map[string]fieldMetadata, path string, metadata fieldMetadata) {
	if previous, ok := into[path]; ok {
		metadata = commonMetadata(previous, metadata)
	}
	into[path] = metadata
}

func metadataCatalog(g *fieldGraph, groups []registryGroup, root *schema, source *metadataSource) map[string]fieldMetadata {
	out := map[string]fieldMetadata{}
	scopes := map[string]bool{"RuleSetSchema": true, "RuleSchema": true, "DNSRuleSchema": true}
	for _, group := range groups {
		scopes[camel(group.name)+"Schema"] = true
	}

	var resolved map[string]bool
	if source != nil {
		if source.resolvedTarget == nil {
			source.resolvedTarget = map[string]bool{}
		}
		resolved = source.resolvedTarget
	}

	for _, group := range groups {
		variants := map[string]map[string]fieldMetadata{}
		for _, entry := range group.entries {
			fields := g.metadataPaths(ref(variantName(group.name, entry.key)), scopes)
			resolveReplacementTargets(fields, group.name, resolved)
			variants[entry.key] = fields
		}
		addMetadataRegistry(out, group.name, variants)
	}

	for _, scope := range []struct {
		name, ref, discriminator string
	}{
		{"rule-set", "RuleSetSchema", "type"},
		{"rule", "RuleSchema", "action"},
		{"dns-rule", "DNSRuleSchema", "action"},
		{"transport", "V2RayTransportOptionsSchema", "type"},
	} {
		variants := map[string][]*schema{}
		for _, form := range g.leaves(ref(scope.ref), map[string]bool{}) {
			if form.kind == kindObject {
				values := g.literals(form)
				variants[values[scope.discriminator]] = append(variants[values[scope.discriminator]], form)
			}
		}

		fields := map[string]map[string]fieldMetadata{}
		for variant, forms := range variants {
			variantFields := g.metadataPaths(oneOf(forms), scopes)
			resolveReplacementTargets(variantFields, scope.name, resolved)
			fields[variant] = variantFields
		}
		addMetadataRegistry(out, scope.name, fields)
	}

	rootFields := g.metadataPaths(root, scopes)
	resolveReplacementTargets(rootFields, "root", resolved)
	addMetadataRegistry(out, "root", map[string]map[string]fieldMetadata{"": rootFields})

	return out
}

func resolveReplacementTargets(fields map[string]fieldMetadata, registry string, resolved map[string]bool) {
	for path, meta := range fields {
		candidate := ""
		switch {
		case meta.targetSpec == "-":
			candidate = ""
		case meta.targetSpec != "":
			candidate = meta.targetSpec
		case meta.Deprecated && meta.Replacement != "":
			candidate = meta.Replacement
		}

		var target replacementTarget
		if candidate != "" {
			if targetPath, ok := resolveRelativeTargetPath(path, candidate); ok && targetPath != path {
				if targetMeta, exists := fields[targetPath]; exists && !targetMeta.Deprecated {
					if registry != "root" || sameTopLevelSection(path, targetPath) {
						target = replacementTarget{
							Path:   targetPath,
							Action: meta.ReplacementTarget.Action,
						}
						if meta.targetDecl != "" && resolved != nil {
							resolved[meta.targetDecl] = true
						}
					}
				}
			}
		}

		meta.ReplacementTarget = target
		meta.targetSpec = ""
		meta.targetDecl = ""
		fields[path] = meta
	}
}

func resolveRelativeTargetPath(fieldPath, candidate string) (string, bool) {
	if candidate == "" {
		return "", false
	}
	parts := strings.Split(fieldPath, ".")
	dir := parts[:len(parts)-1]
	rest := candidate
	for strings.HasPrefix(rest, "../") {
		if len(dir) == 0 {
			return "", false
		}
		dir = dir[:len(dir)-1]
		rest = strings.TrimPrefix(rest, "../")
	}
	if rest == "" || strings.Contains(rest, "/") {
		return "", false
	}
	if len(dir) == 0 {
		return rest, true
	}
	return strings.Join(dir, ".") + "." + rest, true
}

func sameTopLevelSection(a, b string) bool {
	headA, _, hasA := strings.Cut(a, ".")
	headB, _, hasB := strings.Cut(b, ".")
	return hasA && hasB && headA == headB
}

func addMetadataRegistry(out map[string]fieldMetadata, registry string, variants map[string]map[string]fieldMetadata) {
	common := map[string]fieldMetadata{}
	for _, fields := range variants {
		for path, metadata := range fields {
			mergeMetadata(common, path, metadata)
		}
	}
	for path, metadata := range common {
		if metadata != (fieldMetadata{}) {
			out[registry+"::"+path] = metadata
		}
	}
	for variant, fields := range variants {
		if variant == "" {
			continue
		}
		for path, metadata := range fields {
			if metadata != common[path] {
				out[registry+":"+variant+":"+path] = metadata
			}
		}
	}
}

func (g *fieldGraph) metadataPaths(root *schema, scopes map[string]bool) map[string]fieldMetadata {
	fields := map[string]fieldMetadata{}
	seen := map[string]bool{}
	var visit func(*schema, string)
	visit = func(schema *schema, path string) {
		switch schema.kind {
		case kindScalar:
			return
		case kindRef:
			node, exists := g.set.byName[schema.ref]
			if !exists || seen[schema.ref] || (path != "" && scopes[schema.ref]) {
				return
			}

			seen[schema.ref] = true
			visit(node.schema, path)
			delete(seen, schema.ref)
		case kindUnion, kindTagged:
			for _, variant := range schema.variants {
				visit(variant.schema, path)
			}
		case kindObject:
			for _, field := range g.fields(schema) {
				key := path + field.name
				mergeMetadata(fields, key, field.metadata)
				visit(field.schema, key+".")
			}
		case kindArray:
			visit(schema.elem, path+"*.")
		case kindRecord:
			visit(schema.elem, path+"{}.")
		}
	}

	visit(root, "")
	return fields
}

func emitPanelMetadata(metadata map[string]fieldMetadata, version string) (string, error) {
	var b strings.Builder
	fmt.Fprintf(&b, "// Code generated by tools/schemagen from sing-box-extended %s. DO NOT EDIT.\n// Rebuilt by make schema.\n\n", version)
	b.WriteString(`export type FieldMetadata = {
  readonly label?: { readonly en?: string; readonly ru?: string };
  readonly description?: { readonly en?: string; readonly ru?: string };
  readonly deprecated?: boolean;
  readonly source?: string;
  readonly platform?: string;
  readonly replacement?: string;
  readonly replacementTarget?: {
    readonly path: string;
    readonly action?: { readonly en?: string; readonly ru?: string };
  };
};

`)
	indices := map[fieldMetadata]int{}
	var values []fieldMetadata
	for _, path := range sortedKeys(metadata) {
		item := metadata[path]
		if _, exists := indices[item]; !exists {
			indices[item] = len(values)
			values = append(values, item)
		}
	}
	b.WriteString("const metadata: readonly FieldMetadata[] = [\n")
	for _, value := range values {
		data, err := json.Marshal(value)
		if err != nil {
			return "", fmt.Errorf("encoding field metadata: %w", err)
		}
		fmt.Fprintf(&b, "  %s,\n", data)
	}
	b.WriteString("];\n\nexport const FIELD_METADATA: Readonly<Record<string, FieldMetadata | undefined>> = {\n")
	for _, path := range sortedKeys(metadata) {
		fmt.Fprintf(&b, "  %q: metadata[%d],\n", path, indices[metadata[path]])
	}
	b.WriteString("};\n")
	return b.String(), nil
}

func emitGoFieldMetadata(b *strings.Builder, metadata fieldMetadata) {
	if metadata.Label == (fieldText{}) &&
		metadata.Description == (fieldText{}) &&
		!metadata.Deprecated &&
		metadata.Source == "" &&
		metadata.Platform == "" &&
		metadata.Replacement == "" {
		return
	}

	b.WriteString(", Metadata: fieldMetadata{")
	if metadata.Label != (fieldText{}) {
		fmt.Fprintf(b, "Label: fieldText{EN: %q, RU: %q}, ", metadata.Label.EN, metadata.Label.RU)
	}
	if metadata.Description != (fieldText{}) {
		fmt.Fprintf(b, "Description: fieldText{EN: %q, RU: %q}, ", metadata.Description.EN, metadata.Description.RU)
	}
	if metadata.Deprecated {
		b.WriteString("Deprecated: true, ")
	}
	for _, part := range []struct{ name, value string }{
		{"Source", metadata.Source},
		{"Platform", metadata.Platform},
		{"Replacement", metadata.Replacement},
	} {
		if part.value != "" {
			fmt.Fprintf(b, "%s: %q, ", part.name, part.value)
		}
	}
	b.WriteString("}")
}
