package clashapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
)

// ErrAmbiguousRouteConfig means the config repeats route or rules keys (including case aliases),
// so rule positions cannot be attributed reliably.
var ErrAmbiguousRouteConfig = errors.New("ambiguous route configuration")

// StringOrSlice decodes a JSON string or array of strings without altering the source bytes.
type StringOrSlice []string

// UnmarshalJSON accepts either a single JSON string or a JSON array of strings.
func (s *StringOrSlice) UnmarshalJSON(data []byte) error {
	if string(data) == "null" {
		*s = nil

		return nil
	}

	var single string
	if err := json.Unmarshal(data, &single); err == nil {
		if single == "" {
			*s = nil
		} else {
			*s = []string{single}
		}

		return nil
	}

	var list []string
	if err := json.Unmarshal(data, &list); err != nil {
		return err
	}

	out := make([]string, 0, len(list))
	for _, item := range list {
		if item != "" {
			out = append(out, item)
		}
	}
	*s = out

	return nil
}

// ServiceRule is the read-only projection of a single route.rules entry.
type ServiceRule struct {
	Index    int
	Name     string
	Type     string
	Mode     string
	Inbound  []string
	Services []string
	Action   string
	Outbound string
}

// ServiceInbound is the read-only projection of a local listener candidate.
type ServiceInbound struct {
	Tag        string
	Type       string
	Listen     string
	ListenPort int
	HasUsers   bool
}

// ServiceDNSRule is the read-only projection of a dns.rules entry.
type ServiceDNSRule struct {
	Services []string
	Action   string
	Server   string
}

// ServiceDNSServer is the read-only projection of a dns.servers entry.
type ServiceDNSServer struct {
	Tag        string
	Type       string
	Server     string
	ServerPort int
	Path       string
	Detour     string
	Servers    []string
}

// ServiceRouteConfig is the bounded read-only projection needed to resolve
// a service rule and its configured outbound and DNS path.
type ServiceRouteConfig struct {
	Final      string
	Inbounds   []ServiceInbound
	Rules      []ServiceRule
	Outbounds  map[string]string
	DNSFinal   string
	DNSRules   []ServiceDNSRule
	DNSServers map[string]ServiceDNSServer
}

type rawRouteRule struct {
	Type     string         `json:"type"`
	Mode     string         `json:"mode"`
	Inbound  StringOrSlice  `json:"inbound"`
	RuleSet  StringOrSlice  `json:"rule_set"`
	Rules    []rawRouteRule `json:"rules"`
	Action   string         `json:"action"`
	Outbound string         `json:"outbound"`
}

func (r rawRouteRule) collectServices(out []string) []string {
	for _, tag := range r.RuleSet {
		if !slices.Contains(out, tag) {
			out = append(out, tag)
		}
	}

	for _, child := range r.Rules {
		out = child.collectServices(out)
	}

	return out
}

type rawDNSRule struct {
	Type    string        `json:"type"`
	Mode    string        `json:"mode"`
	RuleSet StringOrSlice `json:"rule_set"`
	Rules   []rawDNSRule  `json:"rules"`
	Action  string        `json:"action"`
	Server  string        `json:"server"`
}

func (r rawDNSRule) collectServices(out []string) []string {
	for _, tag := range r.RuleSet {
		if !slices.Contains(out, tag) {
			out = append(out, tag)
		}
	}

	for _, child := range r.Rules {
		out = child.collectServices(out)
	}

	return out
}

// ReadServiceRoute decodes the bounded read-only fields needed to resolve a service
// rule against the applied configuration without modifying or re-serializing config bytes.
func ReadServiceRoute(data []byte) (ServiceRouteConfig, error) {
	names, err := ReadRuleNames(data)
	if err != nil {
		// ReadRuleNames reports duplicate/case-alias route or rules members with "ambiguous ...".
		if masked := mask(data); json.Valid(masked) {
			if start, objErr := objectStart(masked); objErr == nil {
				if route, rErr := ruleNamesMember(masked, start, "route"); rErr != nil {
					return ServiceRouteConfig{}, fmt.Errorf("%w: %w", ErrAmbiguousRouteConfig, rErr)
				} else if route != (span{}) {
					if _, rulesErr := ruleNamesMember(masked, route.start, "rules"); rulesErr != nil {
						return ServiceRouteConfig{}, fmt.Errorf("%w: %w", ErrAmbiguousRouteConfig, rulesErr)
					}
				}
			}
		}

		return ServiceRouteConfig{}, err
	}

	var cfg struct {
		Inbounds []struct {
			Tag        string            `json:"tag"`
			Type       string            `json:"type"`
			Listen     string            `json:"listen"`
			ListenPort int               `json:"listen_port"`
			Users      []json.RawMessage `json:"users"`
		} `json:"inbounds"`
		Route struct {
			Final string         `json:"final"`
			Rules []rawRouteRule `json:"rules"`
		} `json:"route"`
		Outbounds []struct {
			Tag  string `json:"tag"`
			Type string `json:"type"`
		} `json:"outbounds"`
		Endpoints []struct {
			Tag  string `json:"tag"`
			Type string `json:"type"`
		} `json:"endpoints"`
		DNS struct {
			Final   string       `json:"final"`
			Rules   []rawDNSRule `json:"rules"`
			Servers []struct {
				Tag        string   `json:"tag"`
				Type       string   `json:"type"`
				Server     string   `json:"server"`
				ServerPort int      `json:"server_port"`
				Path       string   `json:"path"`
				Detour     string   `json:"detour"`
				Servers    []string `json:"servers"`
			} `json:"servers"`
		} `json:"dns"`
	}

	if err := json.Unmarshal(mask(data), &cfg); err != nil {
		return ServiceRouteConfig{}, fmt.Errorf("read service route config: %w", err)
	}

	outbounds := make(map[string]string, len(cfg.Outbounds)+len(cfg.Endpoints))
	for _, ob := range cfg.Outbounds {
		if ob.Tag != "" {
			outbounds[ob.Tag] = ob.Type
		}
	}
	for _, ep := range cfg.Endpoints {
		if ep.Tag != "" {
			outbounds[ep.Tag] = ep.Type
		}
	}

	rules := make([]ServiceRule, len(cfg.Route.Rules))
	for i, raw := range cfg.Route.Rules {
		var name string
		if i < len(names) {
			name = names[i]
		}
		action := raw.Action
		outbound := raw.Outbound
		if action == "" && outbound != "" {
			action = "route"
		}
		if action == "route" && outbound == "" {
			outbound = cfg.Route.Final
		}
		rules[i] = ServiceRule{
			Index:    i,
			Name:     name,
			Type:     raw.Type,
			Mode:     raw.Mode,
			Inbound:  raw.Inbound,
			Services: raw.collectServices(nil),
			Action:   action,
			Outbound: outbound,
		}
	}

	inbounds := make([]ServiceInbound, 0, len(cfg.Inbounds))
	for _, in := range cfg.Inbounds {
		inbounds = append(inbounds, ServiceInbound{
			Tag:        in.Tag,
			Type:       in.Type,
			Listen:     in.Listen,
			ListenPort: in.ListenPort,
			HasUsers:   len(in.Users) > 0,
		})
	}

	dnsServers := make(map[string]ServiceDNSServer, len(cfg.DNS.Servers))
	for _, srv := range cfg.DNS.Servers {
		if srv.Tag != "" {
			dnsServers[srv.Tag] = ServiceDNSServer{
				Tag:        srv.Tag,
				Type:       srv.Type,
				Server:     srv.Server,
				ServerPort: srv.ServerPort,
				Path:       srv.Path,
				Detour:     srv.Detour,
				Servers:    srv.Servers,
			}
		}
	}

	dnsRules := make([]ServiceDNSRule, len(cfg.DNS.Rules))
	for i, raw := range cfg.DNS.Rules {
		action := raw.Action
		server := raw.Server
		if action == "" && server != "" {
			action = "route"
		}
		dnsRules[i] = ServiceDNSRule{
			Services: raw.collectServices(nil),
			Action:   action,
			Server:   server,
		}
	}

	return ServiceRouteConfig{
		Final:      cfg.Route.Final,
		Inbounds:   inbounds,
		Rules:      rules,
		Outbounds:  outbounds,
		DNSFinal:   cfg.DNS.Final,
		DNSRules:   dnsRules,
		DNSServers: dnsServers,
	}, nil
}
