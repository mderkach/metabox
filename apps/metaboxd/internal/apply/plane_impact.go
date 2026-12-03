package apply

import (
	"net/netip"
	"slices"

	"metabox/internal/dataplane"
)

// ImpactStatus describes the effect of the proposed ACL on the request source.
type ImpactStatus string

// Impact statuses describe whether the available evidence predicts removal.
const (
	ImpactRemoved       ImpactStatus = "removed"
	ImpactRetained      ImpactStatus = "retained"
	ImpactUnknown       ImpactStatus = "unknown"
	ImpactNotApplicable ImpactStatus = "not_applicable"
)

// ImpactReason explains predicted removal or uncertainty.
type ImpactReason string

// Impact reasons explain loss of address coverage or missing evidence.
const (
	ImpactExplicitExclusion  ImpactReason = "explicit_exclusion"
	ImpactLostSubnet         ImpactReason = "no_longer_listed_by_subnet"
	ImpactLostAddress        ImpactReason = "no_longer_listed_by_address"
	ImpactUnavailableAddress ImpactReason = "unavailable_address"
	ImpactMACDependent       ImpactReason = "mac_dependent"
	ImpactUnreadablePrevious ImpactReason = "unreadable_previous"
)

// InterceptionImpact is a request-scoped prediction about saved rules. Only
// removal reports an address and, when relevant, the subnet explaining it.
type InterceptionImpact struct {
	Status  ImpactStatus
	Reason  ImpactReason
	Address string
	Subnet  string
}

func assessInterception(previous dataplane.Model, previousErr error, next dataplane.Model, source PlaneClient) InterceptionImpact {
	notApplicable := InterceptionImpact{Status: ImpactNotApplicable}
	if !next.Enabled || next.AccessMode != dataplane.AccessListed {
		return notApplicable
	}
	if previousErr != nil {
		return InterceptionImpact{Status: ImpactUnknown, Reason: ImpactUnreadablePrevious}
	}
	if !previous.Enabled || sameACL(previous, next) {
		return notApplicable
	}

	addr := source.Peer.Unmap()
	if source.Indirect || !addr.Is4() || !addr.IsGlobalUnicast() {
		return InterceptionImpact{Status: ImpactUnknown, Reason: ImpactUnavailableAddress}
	}

	before, after := membership(previous, addr), membership(next, addr)
	switch {
	case before == bypassed:
		return notApplicable
	case after == intercepted && before == intercepted:
		return InterceptionImpact{Status: ImpactRetained}
	case after == intercepted:
		return notApplicable
	case before == intercepted && after == bypassed:
		return removedImpact(previous, next, addr)
	default:
		return InterceptionImpact{Status: ImpactUnknown, Reason: ImpactMACDependent}
	}
}

type interceptionMembership uint8

const (
	unknownMembership interceptionMembership = iota
	intercepted
	bypassed
)

// Both types of exclusion precede the allow lists. The request's IP cannot
// identify its frame's source MAC, so some combinations cannot be decided.
func membership(model dataplane.Model, addr netip.Addr) interceptionMembership {
	switch {
	case model.AccessMode == dataplane.AccessAll:
		return intercepted
	case covers(model.SourceIPExclude, addr):
		return bypassed
	case covers(model.SourceIP, addr):
		if len(model.SourceMACExclude) == 0 {
			return intercepted
		}
	case len(model.SourceMAC) == 0:
		return bypassed
	}

	return unknownMembership
}

func removedImpact(previous, next dataplane.Model, addr netip.Addr) InterceptionImpact {
	impact := InterceptionImpact{Status: ImpactRemoved, Address: addr.String(), Reason: ImpactLostAddress}
	switch {
	case covers(next.SourceIPExclude, addr):
		impact.Reason = ImpactExplicitExclusion
		impact.Subnet = mostSpecificSubnet(next.SourceIP, addr)
	case previous.AccessMode == dataplane.AccessListed:
		if subnet := mostSpecificSubnet(previous.SourceIP, addr); subnet != "" {
			impact.Reason = ImpactLostSubnet
			impact.Subnet = subnet
		}
	}

	return impact
}

func mostSpecificSubnet(sources []string, addr netip.Addr) string {
	var best netip.Prefix
	for _, source := range sources {
		prefix, err := netip.ParsePrefix(source)
		if err == nil && prefix.Bits() < addr.BitLen() && prefix.Bits() > best.Bits() && prefix.Contains(addr) {
			best = prefix
		}
	}
	if best.IsValid() {
		return best.String()
	}

	return ""
}

func sameACL(previous, next dataplane.Model) bool {
	return previous.AccessMode == next.AccessMode &&
		sameEntries(previous.SourceIP, next.SourceIP, ipEntry) &&
		sameEntries(previous.SourceIPExclude, next.SourceIPExclude, ipEntry) &&
		sameEntries(previous.SourceMAC, next.SourceMAC, macEntry) &&
		sameEntries(previous.SourceMACExclude, next.SourceMACExclude, macEntry)
}

func sameEntries(a, b []string, key func(string) string) bool {
	if slices.Equal(a, b) {
		return true
	}

	set := make(map[string]uint8)
	for _, item := range a {
		set[key(item)] = 1
	}
	for _, item := range b {
		value := key(item)
		if set[value] == 0 {
			return false
		}
		set[value] = 2
	}
	for _, presence := range set {
		if presence == 1 {
			return false
		}
	}

	return true
}

func ipEntry(value string) string {
	if addr, err := netip.ParseAddr(value); err == nil {
		return netip.PrefixFrom(addr, addr.BitLen()).String()
	}

	return value
}

func macEntry(value string) string { return value }
