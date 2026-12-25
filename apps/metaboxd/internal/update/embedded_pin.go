package update

import (
	"errors"

	"metabox/internal/version"
)

// EmbeddedPin returns the sing-box-extended.sha256 text compiled into the daemon,
// or an empty string when the binary was built without make embed-pin.
func EmbeddedPin() (string, error) {
	raw, err := version.RawCorePin()
	if errors.Is(err, version.ErrCorePinNotEmbedded) {
		return "", nil
	}
	if err != nil {
		return "", err
	}

	return string(raw), nil
}
