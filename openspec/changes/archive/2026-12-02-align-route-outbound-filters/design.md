## Design brief

A reader using outbound tiles to inspect rules can switch modes and continue examining the same outbound. Follow the v11 arrangement with the outbound tiles before the rules. Show each tile's rule count, a pressed state on the active tile, and one current value next to the reset by the rule list. Keep tag typography and route colors consistent with rule rows. Make the controls reachable by keyboard and large enough for touch.

Editor supports a wider set of facets. When those cannot transfer, Simple shows all its rules and a status message with a link to restore the Editor filters. Search text is local to the Editor and is outside the link contract.

## Decisions

Use the existing URL search for filters and normal route links for mode switches. Recognize standalone actions separately from outbound tags because identical strings can occur in both. Reset returns focus to a filter control that remains visible.
