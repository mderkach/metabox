package dataplane

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"metabox/internal/uci"
)

// NetworkRole describes evidence about a network, not its name or reachability.
type NetworkRole string

const (
	// NetworkLocal has firewall forwarding toward a confirmed uplink and no conflicting role evidence.
	NetworkLocal NetworkRole = "local"
	// NetworkUplink has a default route or belongs to a masquerading or default-route zone.
	NetworkUplink NetworkRole = "uplink"
	// NetworkUnknown lacks sufficient or consistent metadata for local classification.
	NetworkUnknown NetworkRole = "unknown"
)

// Network groups logical names with the same resolved incoming-interface device.
// Unresolved networks remain separate; aliases exclude Name.
type Network struct {
	Name       string      `json:"name"`
	Device     string      `json:"device"`
	BaseDevice string      `json:"base_device"`
	Aliases    []string    `json:"aliases"`
	Active     bool        `json:"active"`
	Role       NetworkRole `json:"role"`
}

type interfaceStatus struct {
	Name       string `json:"interface"`
	Up         bool   `json:"up"`
	Device     string `json:"l3_device"`
	BaseDevice string `json:"device"`
	Routes     []struct {
		Target string `json:"target"`
		Mask   *int   `json:"mask"`
	} `json:"route"`
}

// Networks reads netifd and firewall metadata independently of the saved dataplane model.
// Missing role evidence remains unknown; failed discovery never returns a partial inventory.
func (r *Reader) Networks(ctx context.Context) ([]Network, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	out, code, err := r.run(ctx, r.ubus, "call", "network.interface", "dump")
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err != nil {
		return nil, fmt.Errorf("ubus network.interface dump: %w", err)
	}
	if code != 0 {
		return nil, fmt.Errorf("ubus network.interface dump: exit code %d", code)
	}

	var dump struct {
		Interfaces *[]interfaceStatus `json:"interface"`
	}
	if err := json.Unmarshal([]byte(out), &dump); err != nil {
		return nil, fmt.Errorf("decode network interface dump: %w", err)
	}
	if dump.Interfaces == nil {
		return nil, fmt.Errorf("network interface dump has no interface array")
	}

	if err := ctx.Err(); err != nil {
		return nil, err
	}
	out, code, err = r.run(ctx, r.uci, "-q", "show", "firewall")
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err != nil {
		return nil, fmt.Errorf("uci show firewall: %w", err)
	}
	if code != 0 {
		return nil, fmt.Errorf("uci show firewall: exit code %d", code)
	}

	interfaces := *dump.Interfaces
	roles := networkRoles(interfaces, uci.Parse(out, "firewall"))
	slices.SortFunc(interfaces, func(a, b interfaceStatus) int { return strings.Compare(a.Name, b.Name) })
	networks := []Network{}
	devices := map[string]int{}
	for _, item := range interfaces {
		if item.Name == "" {
			return nil, fmt.Errorf("network interface dump contains an unnamed interface")
		}
		if item.Name == "loopback" || item.Device == "lo" || item.BaseDevice == "lo" {
			continue
		}
		network := Network{
			Name: item.Name, Device: item.Device, BaseDevice: item.BaseDevice,
			Aliases: []string{}, Active: item.Up && item.Device != "", Role: roles[item.Name],
		}
		if index, ok := devices[item.Device]; item.Device != "" && ok {
			previous := &networks[index]
			if previous.Name != item.Name && !slices.Contains(previous.Aliases, item.Name) {
				previous.Aliases = append(previous.Aliases, item.Name)
			}
			previous.Active = previous.Active || network.Active
			previous.Role = combinedRole(previous.Role, network.Role)
			if previous.BaseDevice != network.BaseDevice {
				previous.BaseDevice = ""
			}
			continue
		}
		if item.Device != "" {
			devices[item.Device] = len(networks)
		}
		networks = append(networks, network)
	}

	return networks, nil
}

func networkRoles(interfaces []interfaceStatus, sections []uci.Section) map[string]NetworkRole {
	uplinks := map[string]bool{}
	uplinkDevices := map[string]bool{}
	ipv4Uplinks := map[string]bool{}
	ipv4UplinkDevices := map[string]bool{}
	for _, item := range interfaces {
		for _, route := range item.Routes {
			if route.Mask != nil && *route.Mask == 0 && (route.Target == "0.0.0.0" || route.Target == "::") {
				uplinks[item.Name] = true
				if item.Device != "" {
					uplinkDevices[item.Device] = true
				}
				if route.Target == "0.0.0.0" {
					ipv4Uplinks[item.Name] = true
					if item.Device != "" {
						ipv4UplinkDevices[item.Device] = true
					}
				}
			}
		}
	}

	for _, item := range interfaces {
		uplinks[item.Name] = uplinks[item.Name] || uplinkDevices[item.Device]
		ipv4Uplinks[item.Name] = ipv4Uplinks[item.Name] || ipv4UplinkDevices[item.Device]
	}

	zones := map[string]bool{}
	ipv4Zones := map[string]bool{}
	ipv4Destinations := map[string]bool{}
	memberships := map[string][]string{}
	// Uninterpreted selectors may overlap any network, so local classification is unsafe.
	unresolvedSelectors := false
	for _, section := range sections {
		if section.Type != "zone" || section.Option("name") == "" || section.Option("enabled") != "" && !firewallFlag(section.Option("enabled")) {
			continue
		}
		name := section.Option("name")
		ipv4 := permitsIPv4(section.Option("family"))
		ipv4Zones[name] = ipv4Zones[name] || ipv4
		ipv4Destinations[name] = ipv4Destinations[name] || ipv4 && firewallFlag(section.Option("masq"))
		zones[name] = zones[name] || firewallFlag(section.Option("masq")) || firewallFlag(section.Option("masq6"))
		for _, value := range section.Options["network"] {
			network := strings.TrimSpace(value)
			if network == "" {
				continue
			}
			if !validIface(network) || strings.Contains(network, "@") {
				unresolvedSelectors = true
				continue
			}
			memberships[network] = append(memberships[network], name)
			zones[name] = zones[name] || uplinks[network]
			ipv4Destinations[name] = ipv4Destinations[name] || ipv4 && ipv4Uplinks[network]
		}
		for _, value := range section.Options["device"] {
			for _, device := range strings.Fields(value) {
				if !validIface(device) || strings.ContainsAny(device, "!@*+?[]") {
					unresolvedSelectors = true
					continue
				}
				zones[name] = zones[name] || uplinkDevices[device]
				ipv4Destinations[name] = ipv4Destinations[name] || ipv4 && ipv4UplinkDevices[device]
				for _, item := range interfaces {
					if item.Device == device {
						memberships[item.Name] = append(memberships[item.Name], name)
					}
				}
			}
		}
	}

	locals := map[string]bool{}
	for _, section := range sections {
		if section.Type != "forwarding" || !permitsIPv4(section.Option("family")) || section.Option("enabled") != "" && !firewallFlag(section.Option("enabled")) {
			continue
		}
		source, destination := section.Option("src"), section.Option("dest")
		if ipv4Zones[source] && !zones[source] && ipv4Destinations[destination] {
			locals[source] = true
		}
	}

	roles := map[string]NetworkRole{}
	for _, item := range interfaces {
		role := NetworkUnknown
		members := memberships[item.Name]
		if len(members) > 0 {
			role = NetworkLocal
			for _, zone := range members {
				if zones[zone] {
					role = NetworkUplink
					break
				}
				if !locals[zone] {
					role = NetworkUnknown
				}
			}
		}
		if role == NetworkLocal && unresolvedSelectors {
			role = NetworkUnknown
		}
		if uplinks[item.Name] {
			role = NetworkUplink
		}
		roles[item.Name] = role
	}

	return roles
}

func permitsIPv4(family string) bool {
	return family == "" || family == "ipv4" || family == "any"
}

func firewallFlag(value string) bool {
	switch value {
	case "1", "on", "true", "yes", "enabled":
		return true
	default:
		return false
	}
}

func combinedRole(a, b NetworkRole) NetworkRole {
	if a == NetworkUplink || b == NetworkUplink {
		return NetworkUplink
	}
	if a == NetworkLocal && b == NetworkLocal {
		return NetworkLocal
	}

	return NetworkUnknown
}
