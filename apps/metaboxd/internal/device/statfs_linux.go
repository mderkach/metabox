//go:build linux

package device

import (
	"fmt"
	"math"
	"syscall"
)

// FilesystemAvailable returns the unprivileged free bytes available on the filesystem containing path.
func FilesystemAvailable(path string) (int64, error) {
	var st syscall.Statfs_t
	if err := syscall.Statfs(path, &st); err != nil {
		return 0, fmt.Errorf("statfs %s: %w", path, err)
	}

	bsize := uint64(0)
	if st.Frsize > 0 {
		bsize = uint64(st.Frsize)
	} else if st.Bsize > 0 {
		bsize = uint64(st.Bsize)
	}
	if bsize == 0 {
		return 0, fmt.Errorf("statfs %s: zero block size", path)
	}
	if st.Bavail <= 0 {
		return 0, nil
	}

	availBlocks := uint64(st.Bavail)
	if availBlocks > uint64(math.MaxInt64)/bsize {
		return math.MaxInt64, nil
	}

	prod := availBlocks * bsize
	if prod > math.MaxInt64 {
		return math.MaxInt64, nil
	}

	return int64(prod), nil
}
