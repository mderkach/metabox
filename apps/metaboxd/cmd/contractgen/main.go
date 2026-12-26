// Command contractgen prints the Zod schemas of the daemon contract: it reads the sources
// of the packages that return bodies outside and translates their structs into schemas for
// the panel.
//
// Parsing works on sources, not by reflection: this way the godoc comments of the fields
// get into the schema, and the panel shows them in forms.
package main

import (
	"flag"
	"fmt"
	"os"
)

// roots are what the daemon returns outside. Response shapes are declared in
// `internal/contract`, the shapes of the stream and the route explanation in their own packages;
// the generator finds the dependencies itself. Private handler structs are not
// considered a contract and do not get here.
var roots = []rootType{
	{pkg: "internal/contract", name: "Health"},
	{pkg: "internal/contract", name: "Status"},
	{pkg: "internal/contract", name: "Versions"},
	{pkg: "internal/contract", name: "Service"},
	{pkg: "internal/contract", name: "History"},
	{pkg: "internal/contract", name: "LatencyHistory"},
	{pkg: "internal/contract", name: "Outbounds"},
	{pkg: "internal/contract", name: "OutboundMetadataEdit"},
	{pkg: "internal/contract", name: "Error"},
	{pkg: "internal/contract", name: "CheckDetails"},
	{pkg: "internal/contract", name: "WorkdirDetails"},
	{pkg: "internal/contract", name: "CacheTagConflictDetails"},
	{pkg: "internal/contract", name: "RuleSetFiles"},
	{pkg: "internal/contract", name: "CachedRuleSet"},
	{pkg: "internal/contract", name: "ApplyEnvelope"},
	{pkg: "internal/contract", name: "Devices"},
	{pkg: "internal/contract", name: "DeviceName"},
	{pkg: "internal/contract", name: "Dataplane"},
	{pkg: "internal/contract", name: "DataplaneNetworks"},
	{pkg: "internal/contract", name: "DataplaneChange"},
	{pkg: "internal/contract", name: "DataplanePreview"},
	{pkg: "internal/contract", name: "DataplaneDetails"},
	{pkg: "internal/contract", name: "Logs"},
	{pkg: "internal/contract", name: "LogEvent"},
	{pkg: "internal/contract", name: "LogsCleared"},
	{pkg: "internal/contract", name: "Auth"},
	{pkg: "internal/contract", name: "Login"},
	{pkg: "internal/contract", name: "PasswordChange"},
	{pkg: "internal/contract", name: "Sessions"},
	{pkg: "internal/contract", name: "MCP"},
	{pkg: "internal/contract", name: "MCPToken"},
	{pkg: "internal/contract", name: "PanelAccess"},
	{pkg: "internal/contract", name: "Updates"},
	{pkg: "internal/contract", name: "UpdatesSettings"},
	{pkg: "internal/contract", name: "PanelUpdate"},
	{pkg: "internal/contract", name: "PanelUpdateRequest"},
	{pkg: "internal/contract", name: "InsufficientSpaceDetails"},
	{pkg: "internal/contract", name: "CoreDependencyDetails"},
	{pkg: "internal/contract", name: "DiagnosticBundle"},
	{pkg: "internal/contract", name: "DiagnosticTraceStatus"},
	{pkg: "internal/contract", name: "DiagnosticTraceStart"},
	{pkg: "internal/device", name: "Stat"},
	{pkg: "internal/diag", name: "Report"},
	{pkg: "internal/diag", name: "ServiceReport"},
	{pkg: "internal/diag", name: "ServiceProbeReport"},
	{pkg: "internal/events", name: "Connection"},
	{pkg: "internal/events", name: "ConnectionsSnapshot"},
	{pkg: "internal/events", name: "Event"},
	{pkg: "internal/route", name: "Explanation"},
	{pkg: "internal/route", name: "Hits"},
	{pkg: "internal/ruleset", name: "Catalog"},
}

// pinnedEnums fixes the constant names of enums whose type name repeats across packages.
// The panel imports these constants, and the default package prefix would rename one
// when its type moves to another package.
var pinnedEnums = map[string]string{
	"internal/contract.ReasonCode": "APPLY_REASON_CODE",
	"internal/route.ReasonCode":    "ROUTE_REASON_CODE",
}

func main() {
	out := flag.String("out", "", "path of the generated schema file")
	root := flag.String("root", ".", "module root to read sources from")
	flag.Parse()

	if *out == "" {
		fmt.Fprintln(os.Stderr, "contractgen: -out is required")
		os.Exit(2)
	}

	content, err := generate(*root, roots, pinnedEnums)
	if err != nil {
		fmt.Fprintln(os.Stderr, "contractgen:", err)
		os.Exit(1)
	}

	if err := os.WriteFile(*out, []byte(content), 0o600); err != nil {
		fmt.Fprintln(os.Stderr, "contractgen:", err)
		os.Exit(1)
	}
}
