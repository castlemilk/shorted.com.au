//go:build !darwin || !cgo

package ledger

import "errors"

type privateVFS struct {
	name string
}

func registerPrivateVFS(int) (*privateVFS, error) {
	return nil, errors.New("descriptor-backed SQLite VFS requires Darwin with cgo")
}

func (vfs *privateVFS) close() error { return nil }
