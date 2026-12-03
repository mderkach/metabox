# Implementation review

The screenshots use the Chromium mock stand and synthetic addresses. The current Devices and Simple dialogs render the implemented warning. The prototype and the production router are separate from this run.

| State                                         | Capture                                                          |
| --------------------------------------------- | ---------------------------------------------------------------- |
| An individual address is removed              | [1440 px, dark](./1440-dark-exact-address-removal.webp)          |
| The last matching subnet is removed           | [1440 px, light](./1440-light-last-matching-subnet-removed.webp) |
| An address is excluded from a retained subnet | [375 px, light](./375-light-explicit-exclusion-from-subnet.webp) |
| A proxy hides the device address              | [375 px, light](./375-light-unavailable-address.webp)            |
| The device remains intercepted                | [375 px, dark](./375-dark-retained.webp)                         |
| Simple reviews removal of the current device  | [375 px, dark](./375-dark-simple-address-removal.webp)           |

Chromium passed all 12 targeted scenarios with one worker. Both widths and themes covered Devices and Simple. The tests check Cancel, Escape, focus containment and return, the live region, stale and delayed responses, and that the submitted model and If-Match match the preview. The existing Simple scenario checks confirmation and timeout rollback. The narrow-width stress pass at 320 px and 200% text size verified that the dialog fits, both actions remain reachable, and the accessible description includes the warning.

The independent visual reviewer found that a long Simple scope could push the warning below the visible area and that keyboard focus was faint in the dark theme. After a new capture, the reviewer verified the warning above the scope comparison and the stronger focus ring. The browser checks cover the accessibility tree, focus and the live region. VoiceOver and NVDA were not exercised.

After the visual review, the rendered detector flagged the dialog title's line break. The title now balances its lines and wraps long device labels. A second rendered scan reported no findings at 1440 and 375 px in either theme. The 320 px and 200% text-size checks used a long unbroken device label from the mock and verified the warning in Chromium's accessibility tree.
