//go:build darwin

package cas

import (
	"os"

	"golang.org/x/sys/unix"
)

func renameNoReplace(parent *os.File, oldName, newName string) error {
	return unix.RenameatxNp(int(parent.Fd()), oldName, int(parent.Fd()), newName, unix.RENAME_EXCL)
}
