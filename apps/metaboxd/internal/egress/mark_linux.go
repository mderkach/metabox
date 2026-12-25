//go:build linux

package egress

import "syscall"

const platformMarkSupported = true

func setSocketMark(fd uintptr, mark uint32) error {
	return syscall.SetsockoptInt(int(fd), syscall.SOL_SOCKET, syscall.SO_MARK, int(mark))
}

// MarkControl returns a net.Dialer.Control hook that sets SO_MARK on Linux sockets.
func MarkControl(mark uint32) (func(network, address string, c syscall.RawConn) error, bool) {
	return func(_, _ string, c syscall.RawConn) error {
		var markErr error

		err := c.Control(func(fd uintptr) {
			markErr = setSocketMark(fd, mark)
		})
		if err != nil {
			return err
		}

		return markErr
	}, true
}
