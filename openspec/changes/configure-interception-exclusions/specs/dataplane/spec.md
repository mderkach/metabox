## ADDED Requirements

### Requirement: AC-149 Static IPv4 and IP rule-set destination exclusions bypass interception

`Settings → System` SHALL let the owner edit destination exclusions that bypass traffic interception across all intercepted devices and router traffic using the preview, confirmation window, and rollback flow (AC-53, UX-2, UX-6). Static exclusions SHALL accept manual IPv4 addresses and CIDR prefixes, catalog GeoIP categories, and imported IP rule sets, using their supported IPv4 ranges and reporting unsupported entries in the preview before Apply.

#### Scenario: Manual IPv4 addresses and CIDRs bypass interception across intercepted devices

- **GIVEN** interception is active for a listed client and the owner applies an exclusion for an IPv4 address or CIDR while leaving a second outside destination unexcluded
- **WHEN** the client opens TCP and UDP connections to both destinations
- **THEN** traffic to the excluded IPv4 address or CIDR bypasses interception directly while traffic to the unexcluded destination continues through interception

#### Scenario: Catalog GeoIP categories and imported IP rule sets extract IPv4 CIDRs and report unsupported entries

- **GIVEN** the owner selects a GeoIP category from the rule-set catalog or imports an IP rule set containing IPv4 CIDRs alongside IPv6 prefixes or non-IP conditions
- **WHEN** the owner opens the exclusion review preview before Apply
- **THEN** the preview reports the extracted IPv4 CIDR count and lists the skipped unsupported entries by reason before any write
- **AND** after Apply, destinations inside the extracted IPv4 CIDRs bypass interception while other destinations stay intercepted

#### Scenario: Removing or rolling back a static IP exclusion restores interception

- **GIVEN** a manual IPv4 CIDR or IP rule-set exclusion is active
- **WHEN** the owner applies a change that removes it, or an unconfirmed exclusion change reaches the confirmation deadline and rolls back
- **THEN** the excluded IPv4 ranges are removed from the active bypass set and connections to those destinations are intercepted again

#### Scenario: Invalid IPv4 CIDRs or unreadable IP rule sets are rejected before writing

- **GIVEN** the owner enters an invalid IPv4 address, an unmasked or malformed CIDR, or an unreadable IP rule set
- **WHEN** the candidate is validated or previewed
- **THEN** the panel identifies the offending entry or source, retains the user's draft edits, and leaves the active dataplane settings unchanged

### Requirement: AC-150 DNS-matched domain exclusions populate and reconcile a dynamic bypass set

Destination exclusions SHALL accept domain suffixes, regular expressions, catalog GeoSite categories, and imported domain rule sets. For matching router-handled DNS queries, the dataplane SHALL add IPv4 answers to a TTL-bounded dynamic bypass set before replying, refresh and expire entries by TTL, immediately evict removed or rolled-back addresses, validate regular expressions, report unsupported rule-set entries in preview, and explain shared-IP and off-router DNS limits (UX-2, UX-8).

#### Scenario: Domain suffixes, subdomains, regular expressions, and GeoSite sets populate the dynamic bypass set

- **GIVEN** interception is active and destination exclusions include a domain suffix, a regular expression, and a GeoSite category or imported domain rule set
- **WHEN** an intercepted client resolves the suffix root, a subdomain of that suffix, a regex-matching name, a regex-nonmatching name, and a GeoSite-matched name through the router and connects to each answered IPv4 address
- **THEN** IPv4 answers for the suffix root, subdomain, regex match, and GeoSite match enter the dynamic bypass set before the DNS response is returned, and connections to them bypass interception
- **AND** the regex-nonmatching destination does not enter the dynamic bypass set and remains intercepted

#### Scenario: Dynamic exclusions refresh on repeated DNS answers and expire after TTL

- **GIVEN** an IPv4 address is present in the dynamic bypass set from an earlier matching DNS answer
- **WHEN** a subsequent matching DNS query returns the same IPv4 address, and later no matching query arrives before its clamped TTL elapses
- **THEN** the repeated answer refreshes the address's remaining bypass timeout without interrupting active exclusion, and after the timeout elapses without renewal new connections to that address are intercepted again

#### Scenario: Removing or rolling back a DNS exclusion immediately evicts its learned addresses

- **GIVEN** a client has already resolved an excluded domain through the router and its answered IPv4 address is in the dynamic bypass set
- **WHEN** the owner removes that domain, regular expression, or domain rule set and applies the change, or an unconfirmed exclusion change rolls back at the confirmation deadline
- **THEN** addresses learned only from the removed or rolled-back exclusion are immediately evicted from the dynamic bypass set and router DNS cache so subsequent connections are intercepted without waiting for TTL expiry
- **AND** unexpired addresses learned from exclusions that remain active stay in the dynamic bypass set

#### Scenario: Invalid regular expressions and unsupported domain rule-set entries are reported before Apply

- **GIVEN** the owner enters an invalid regular expression or selects or imports a domain rule set containing inverted rules, logical `and` rules, non-domain conditions, or unsupported binary rules
- **WHEN** the owner validates or previews the candidate
- **THEN** an invalid regular expression blocks review/Apply with a specific validation error while preserving the draft
- **AND** unsupported domain rule-set entries are reported by reason and count in the preview before Apply

#### Scenario: Shared-IP and off-router DNS limitations are explained in the panel

- **GIVEN** the owner views or edits destination exclusions in `Settings → System`
- **WHEN** domain-based exclusions are shown or edited
- **THEN** the panel explains that an IPv4 address learned for an excluded domain bypasses interception for other domains sharing that IP while active, and that DNS queries bypassing the router (such as browser DNS-over-HTTPS or cached client answers) do not populate the dynamic bypass set
