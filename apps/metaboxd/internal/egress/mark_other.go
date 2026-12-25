//go:build !linux

package egress

import (
	"errors"
	"syscall"
)

const platformMarkSupported = false

func setSocketMark(uintptr, uint32) error {
	return errors.ErrUnsupported
}

// MarkControl reports that SO_MARK is unavailable outside Linux.
func MarkControl(uint32) (func(network, address string, c syscall.RawConn) error, bool) {
	return nil, false
}
