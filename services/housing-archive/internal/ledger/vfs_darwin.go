//go:build darwin && cgo

package ledger

/*
#include <errno.h>
#include <fcntl.h>
#include <sqlite3.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

// The VFS presents only virtual /ledger.sqlite names to SQLite. Every actual
// entry is opened relative to a pinned private directory descriptor. The native
// unix VFS then adopts an already-open regular file through /dev/fd/<file-fd>;
// unlike a directory-fd child path, this is supported on Darwin.
typedef struct shortarchive_file {
	sqlite3_io_methods methods;
	const sqlite3_io_methods *native;
	struct shortarchive_vfs *owner;
	char *name;
	int fd;
	int rootFD;
	int shmFD;
	void *shmMap;
	size_t shmMapSize;
	struct shortarchive_file *next;
} shortarchive_file;

typedef struct shortarchive_vfs {
	sqlite3_vfs base;
	sqlite3_vfs *real;
	int rootFD;
	shortarchive_file *files;
} shortarchive_vfs;

static const char *shortarchive_relative(const char *name) {
	if (name == NULL) {
		return NULL;
	}
	if (name[0] == '/') {
		name++;
	}
	if (strcmp(name, "ledger.sqlite") != 0 &&
	    strcmp(name, "ledger.sqlite-wal") != 0 &&
	    strcmp(name, "ledger.sqlite-shm") != 0 &&
	    strcmp(name, "ledger.sqlite-journal") != 0) {
		return NULL;
	}
	return name;
}

static int shortarchive_private_stat(const struct stat *stat) {
	return S_ISREG(stat->st_mode) && (stat->st_mode & 07777) == 0600 &&
	       stat->st_uid == getuid();
}

static int shortarchive_shm_open(shortarchive_file *file) {
	if (file->shmFD >= 0) {
		return SQLITE_OK;
	}
	struct stat before;
	int beforeResult = fstatat(file->rootFD, "ledger.sqlite-shm", &before, AT_SYMLINK_NOFOLLOW);
	int created = beforeResult != 0 && errno == ENOENT;
	if ((beforeResult != 0 && !created) || (beforeResult == 0 && !shortarchive_private_stat(&before))) {
		return SQLITE_IOERR_SHMOPEN;
	}
	int fd = openat(file->rootFD, "ledger.sqlite-shm", O_RDWR | O_CREAT | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK, 0600);
	if (fd < 0 || (created && fchmod(fd, 0600) != 0)) {
		if (fd >= 0) close(fd);
		return SQLITE_IOERR_SHMOPEN;
	}
	struct stat opened;
	if (fstat(fd, &opened) != 0 || !shortarchive_private_stat(&opened) ||
	    (beforeResult == 0 && (opened.st_dev != before.st_dev || opened.st_ino != before.st_ino))) {
		close(fd);
		return SQLITE_IOERR_SHMOPEN;
	}
	file->shmFD = fd;
	return SQLITE_OK;
}

static int shortarchive_shm_map(sqlite3_file *base, int region, int regionSize,
                                int extend, void volatile **result) {
	shortarchive_file *file = (shortarchive_file *)base->pMethods;
	*result = NULL;
	if (region < 0 || regionSize <= 0 || shortarchive_shm_open(file) != SQLITE_OK) {
		return SQLITE_IOERR_SHMOPEN;
	}
	size_t wanted = (size_t)(region + 1) * (size_t)regionSize;
	struct stat stat;
	if (fstat(file->shmFD, &stat) != 0) {
		return SQLITE_IOERR_SHMSIZE;
	}
	if ((size_t)stat.st_size < wanted) {
		if (!extend) {
			return SQLITE_OK;
		}
		if (ftruncate(file->shmFD, (off_t)wanted) != 0) {
			return SQLITE_IOERR_SHMSIZE;
		}
	}
	if (file->shmMapSize >= wanted && file->shmMap != NULL) {
		*result = (char *)file->shmMap + (size_t)region * (size_t)regionSize;
		return SQLITE_OK;
	}
	if (file->shmMap != NULL) {
		munmap(file->shmMap, file->shmMapSize);
		file->shmMap = NULL;
		file->shmMapSize = 0;
	}
	void *mapping = mmap(NULL, wanted, PROT_READ | PROT_WRITE, MAP_SHARED, file->shmFD, 0);
	if (mapping == MAP_FAILED) {
		return SQLITE_IOERR_SHMMAP;
	}
	file->shmMap = mapping;
	file->shmMapSize = wanted;
	*result = (char *)mapping + (size_t)region * (size_t)regionSize;
	return SQLITE_OK;
}

static int shortarchive_shm_lock(sqlite3_file *base, int offset, int count, int flags) {
	shortarchive_file *file = (shortarchive_file *)base->pMethods;
	if (shortarchive_shm_open(file) != SQLITE_OK || offset < 0 || count <= 0) {
		return SQLITE_IOERR_SHMLOCK;
	}
	struct flock lock;
	memset(&lock, 0, sizeof(lock));
	lock.l_whence = SEEK_SET;
	lock.l_start = 120 + offset; // SQLite unix SHM lock base: ((22 + 8) * 4).
	lock.l_len = count;
	if ((flags & SQLITE_SHM_UNLOCK) != 0) {
		lock.l_type = F_UNLCK;
	} else if ((flags & SQLITE_SHM_EXCLUSIVE) != 0) {
		lock.l_type = F_WRLCK;
	} else {
		lock.l_type = F_RDLCK;
	}
	if (fcntl(file->fd, F_SETLK, &lock) != 0) {
		if (errno == EACCES || errno == EAGAIN) {
			return SQLITE_BUSY;
		}
		return SQLITE_IOERR_SHMLOCK;
	}
	return SQLITE_OK;
}

static void shortarchive_shm_barrier(sqlite3_file *base) {
	(void)base;
	atomic_thread_fence(memory_order_seq_cst);
}

static int shortarchive_shm_unmap(sqlite3_file *base, int deleteFile) {
	shortarchive_file *file = (shortarchive_file *)base->pMethods;
	if (file->shmMap != NULL) {
		munmap(file->shmMap, file->shmMapSize);
		file->shmMap = NULL;
		file->shmMapSize = 0;
	}
	if (file->shmFD >= 0) {
		close(file->shmFD);
		file->shmFD = -1;
	}
	if (deleteFile) {
		struct stat stat;
		if (fstatat(file->rootFD, "ledger.sqlite-shm", &stat, AT_SYMLINK_NOFOLLOW) != 0) {
			return errno == ENOENT ? SQLITE_OK : SQLITE_IOERR_DELETE;
		}
		if (!shortarchive_private_stat(&stat)) {
			return SQLITE_IOERR_DELETE;
		}
		if (unlinkat(file->rootFD, "ledger.sqlite-shm", 0) != 0) {
			return SQLITE_IOERR_DELETE;
		}
		if (fsync(file->rootFD) != 0) {
			return SQLITE_IOERR_DIR_FSYNC;
		}
	}
	return SQLITE_OK;
}

static int shortarchive_close(sqlite3_file *file) {
	shortarchive_file *archiveFile = (shortarchive_file *)file->pMethods;
	if (archiveFile->shmFD >= 0 || archiveFile->shmMap != NULL) {
		shortarchive_shm_unmap(file, 0);
	}
	int result = archiveFile->native->xClose(file);
	shortarchive_vfs *owner = archiveFile->owner;
	shortarchive_file **cursor = &owner->files;
	while (*cursor != NULL) {
		if (*cursor == archiveFile) {
			*cursor = archiveFile->next;
			break;
		}
		cursor = &(*cursor)->next;
	}
	close(archiveFile->fd);
	free(archiveFile->name);
	free(archiveFile);
	return result;
}

static int shortarchive_sync(sqlite3_file *file, int flags) {
	shortarchive_file *archiveFile = (shortarchive_file *)file->pMethods;
	(void)flags;
	// Sync through the original openat descriptor and pinned root rather than
	// relying on path or fdesc-reopen semantics.
	int fullResult = fcntl(archiveFile->fd, F_FULLFSYNC, 0);
	int syncResult = fullResult == 0 ? 0 : fsync(archiveFile->fd);
	if (syncResult != 0) {
		return SQLITE_IOERR_FSYNC;
	}
	if (fsync(archiveFile->rootFD) != 0) {
		return SQLITE_IOERR_DIR_FSYNC;
	}
	return SQLITE_OK;
}

static int shortarchive_open(sqlite3_vfs *vfs, sqlite3_filename name,
                             sqlite3_file *file, int flags, int *outFlags) {
	shortarchive_vfs *archive = (shortarchive_vfs *)vfs->pAppData;
	const char *relative = shortarchive_relative(name);
	if (archive == NULL || relative == NULL) {
		file->pMethods = NULL;
		return SQLITE_CANTOPEN;
	}

	struct stat before;
	int beforeResult = fstatat(archive->rootFD, relative, &before, AT_SYMLINK_NOFOLLOW);
	int created = beforeResult != 0 && errno == ENOENT;
	if (beforeResult != 0 && !created) {
		file->pMethods = NULL;
		return SQLITE_CANTOPEN;
	}
	if (beforeResult == 0 && !shortarchive_private_stat(&before)) {
		file->pMethods = NULL;
		return SQLITE_CANTOPEN;
	}

	int openFlags = O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK;
	if ((flags & SQLITE_OPEN_READWRITE) != 0) {
		openFlags |= O_RDWR;
	} else {
		openFlags |= O_RDONLY;
	}
	if ((flags & SQLITE_OPEN_CREATE) != 0) {
		openFlags |= O_CREAT;
	}
	int fd = openat(archive->rootFD, relative, openFlags, 0600);
	if (fd < 0) {
		file->pMethods = NULL;
		return SQLITE_CANTOPEN;
	}
	if (created && fchmod(fd, 0600) != 0) {
		close(fd);
		file->pMethods = NULL;
		return SQLITE_CANTOPEN;
	}
	struct stat opened;
	if (fstat(fd, &opened) != 0 || !shortarchive_private_stat(&opened) ||
	    (beforeResult == 0 && (opened.st_dev != before.st_dev || opened.st_ino != before.st_ino))) {
		close(fd);
		file->pMethods = NULL;
		return SQLITE_CANTOPEN;
	}

	char pathBuffer[64];
	snprintf(pathBuffer, sizeof(pathBuffer), "/dev/fd/%d", fd);
	// The native unix VFS retains this pointer until xClose. The per-file state
	// owns the string and original descriptor until that close completes.
	char *descriptorPath = strdup(pathBuffer);
	if (descriptorPath == NULL) {
		close(fd);
		file->pMethods = NULL;
		return SQLITE_NOMEM;
	}
	// Creation, exclusivity and deletion are owned by this descriptor-relative
	// boundary. The native VFS only performs I/O/locking on the opened inode.
	int realFlags = flags & ~(SQLITE_OPEN_CREATE | SQLITE_OPEN_EXCLUSIVE | SQLITE_OPEN_DELETEONCLOSE);
	int result = archive->real->xOpen(archive->real, descriptorPath, file, realFlags, outFlags);
	if (result != SQLITE_OK) {
		close(fd);
		free(descriptorPath);
		file->pMethods = NULL;
		return result;
	}
	shortarchive_file *archiveFile = calloc(1, sizeof(shortarchive_file));
	if (archiveFile == NULL) {
		file->pMethods->xClose(file);
		close(fd);
		free(descriptorPath);
		file->pMethods = NULL;
		return SQLITE_NOMEM;
	}
	archiveFile->native = file->pMethods;
	archiveFile->owner = archive;
	archiveFile->methods = *archiveFile->native;
	archiveFile->methods.xSync = shortarchive_sync;
	archiveFile->methods.xClose = shortarchive_close;
	archiveFile->methods.xShmMap = shortarchive_shm_map;
	archiveFile->methods.xShmLock = shortarchive_shm_lock;
	archiveFile->methods.xShmBarrier = shortarchive_shm_barrier;
	archiveFile->methods.xShmUnmap = shortarchive_shm_unmap;
	archiveFile->name = descriptorPath;
	archiveFile->fd = fd;
	archiveFile->shmFD = -1;
	archiveFile->rootFD = archive->rootFD;
	archiveFile->next = archive->files;
	archive->files = archiveFile;
	file->pMethods = &archiveFile->methods;
	return SQLITE_OK;
}

static int shortarchive_delete(sqlite3_vfs *vfs, const char *name, int syncDir) {
	shortarchive_vfs *archive = (shortarchive_vfs *)vfs->pAppData;
	const char *relative = shortarchive_relative(name);
	if (archive == NULL || relative == NULL) {
		return SQLITE_IOERR_DELETE;
	}
	struct stat stat;
	if (fstatat(archive->rootFD, relative, &stat, AT_SYMLINK_NOFOLLOW) != 0) {
		return errno == ENOENT ? SQLITE_OK : SQLITE_IOERR_DELETE;
	}
	// Never unlink an unsafe present path, including a symlink itself.
	if (!shortarchive_private_stat(&stat)) {
		return SQLITE_IOERR_DELETE;
	}
	if (unlinkat(archive->rootFD, relative, 0) != 0) {
		return SQLITE_IOERR_DELETE;
	}
	if (syncDir && fsync(archive->rootFD) != 0) {
		return SQLITE_IOERR_DELETE;
	}
	return SQLITE_OK;
}

static int shortarchive_access(sqlite3_vfs *vfs, const char *name, int flags,
                               int *result) {
	shortarchive_vfs *archive = (shortarchive_vfs *)vfs->pAppData;
	const char *relative = shortarchive_relative(name);
	(void)flags;
	if (archive == NULL || relative == NULL) {
		return SQLITE_IOERR_ACCESS;
	}
	struct stat stat;
	if (fstatat(archive->rootFD, relative, &stat, AT_SYMLINK_NOFOLLOW) != 0) {
		if (errno == ENOENT) {
			*result = 0;
			return SQLITE_OK;
		}
		return SQLITE_IOERR_ACCESS;
	}
	if (!shortarchive_private_stat(&stat)) {
		return SQLITE_IOERR_ACCESS;
	}
	*result = 1;
	return SQLITE_OK;
}

static int shortarchive_full_path(sqlite3_vfs *vfs, const char *name,
                                  int size, char *output) {
	const char *relative = shortarchive_relative(name);
	(void)vfs;
	if (relative == NULL || strlen(relative) + 2 > (size_t)size) {
		return SQLITE_ERROR;
	}
	output[0] = '/';
	strcpy(output + 1, relative);
	return SQLITE_OK;
}

static sqlite3_vfs *shortarchive_register(const char *name, int rootFD) {
	sqlite3_vfs *real = sqlite3_vfs_find(NULL);
	if (real == NULL || real->xOpen == NULL) {
		return NULL;
	}
	shortarchive_vfs *archive = calloc(1, sizeof(shortarchive_vfs));
	if (archive == NULL) {
		return NULL;
	}
	archive->base = *real;
	archive->real = real;
	archive->rootFD = rootFD;
	archive->base.iVersion = 2;
	archive->base.mxPathname = 64;
	archive->base.zName = strdup(name);
	archive->base.pAppData = archive;
	archive->base.xOpen = shortarchive_open;
	archive->base.xDelete = shortarchive_delete;
	archive->base.xAccess = shortarchive_access;
	archive->base.xFullPathname = shortarchive_full_path;
	archive->base.xDlOpen = NULL;
	archive->base.xDlError = NULL;
	archive->base.xDlSym = NULL;
	archive->base.xDlClose = NULL;
	if (archive->base.zName == NULL) {
		free(archive);
		return NULL;
	}
	if (sqlite3_vfs_register(&archive->base, 0) != SQLITE_OK) {
		free((char *)archive->base.zName);
		free(archive);
		return NULL;
	}
	return &archive->base;
}

static int shortarchive_unregister(sqlite3_vfs *vfs) {
	if (vfs == NULL) {
		return SQLITE_MISUSE;
	}
	shortarchive_vfs *archive = (shortarchive_vfs *)vfs;
	if (archive->files != NULL) {
		return SQLITE_BUSY;
	}
	if (sqlite3_vfs_unregister(vfs) != SQLITE_OK) {
		return SQLITE_ERROR;
	}
	free((char *)vfs->zName);
	free(vfs);
	return SQLITE_OK;
}
*/
import "C"

import (
	"errors"
	"fmt"
	"sync/atomic"
	"unsafe"
)

var privateVFSSequence atomic.Uint64

type privateVFS struct {
	name string
	ptr  *C.sqlite3_vfs
}

func registerPrivateVFS(rootFD int) (*privateVFS, error) {
	name := fmt.Sprintf("shortarchive-%d", privateVFSSequence.Add(1))
	cName := C.CString(name)
	defer C.free(unsafe.Pointer(cName))
	ptr := C.shortarchive_register(cName, C.int(rootFD))
	if ptr == nil {
		return nil, errors.New("register descriptor-backed SQLite VFS")
	}
	return &privateVFS{name: name, ptr: ptr}, nil
}

func (vfs *privateVFS) close() error {
	if vfs == nil || vfs.ptr == nil {
		return nil
	}
	if C.shortarchive_unregister(vfs.ptr) != C.SQLITE_OK {
		return errors.New("unregister descriptor-backed SQLite VFS")
	}
	vfs.ptr = nil
	return nil
}
