# Suggest domains from current connections in routing rules

## Why

An operator who notices a site taking the wrong route already has its host in the live connection snapshot. [#306](https://github.com/mderkach/metabox/issues/306), part of [#395](https://github.com/mderkach/metabox/issues/395), brings that observation into the rule form so the operator can use it without copying it from Connections.

## What changes

- Offer complete observed hostnames in the Domain and Domain and subdomains chip fields using the same autocomplete as ports and local addresses.
- Keep manual entry, chip editing and keyboard use available wherever the rule form is opened.
- Read a bounded list from the panel's existing connection stream and keep typing responsive under the 5,000-connection workload.

## Capabilities

### Modified capabilities

- `routing-rules` gains AC-132 for observed domain suggestions in rule conditions.

## Impact

The connection entity supplies hosts to the rule form. The application shell continues to own the stream, and the expanded Routes Editor retains its Form, JSON and draft behavior.

## Out of scope

- Suggestions for other condition types and domain fields outside the shared routing rule form.
- Connection history, daemon API changes, and the device measurements in [#243](https://github.com/mderkach/metabox/issues/243).
- Overall acceptance of [#395](https://github.com/mderkach/metabox/issues/395) and the release candidate.

## Open questions

None within this scope.
