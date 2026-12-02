## Why

The Routes views lose a selected outbound when users switch between Simple and Editor. The selected state and reset action are also spread across the Simple rules section. This change addresses [#506](https://github.com/mderkach/metabox/issues/506).

## What Changes

- Highlight the selected tile, show rule counts on outbound tiles, and place the current filter and its reset together next to the Simple rule controls.
- Carry an outbound selection between Simple and Editor when both views can represent it. Explain incompatible Editor facets on arrival in Simple and offer a link back to the original filters.
- Offer a single reset for the Editor rule search and facets.

## Capabilities

### Modified Capabilities

- `simple-routes`: Preserve compatible outbound filters across Routes views and keep the filter controls next to the list.

## Impact

Frontend route search, rule filters and their tests.

## Out of scope

- Configuration drafts, applying changes and the JSON editing workflow.

## Open questions

None.
