package jobruntime

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"runtime/pprof"
)

// StartProfiles is called once by the CLI, after PDF child dispatch. Collection
// is file-only and opt-in. An existing run directory is never overwritten.
func StartProfiles(dir string) (func() error, error) {
	if dir == "" {
		return func() error { return nil }, nil
	}
	if err := os.Mkdir(dir, 0700); err != nil {
		return nil, fmt.Errorf("create profile directory: %w", err)
	}
	cpu, err := os.Create(filepath.Join(dir, "cpu.pprof"))
	if err != nil {
		return nil, err
	}
	if err := pprof.StartCPUProfile(cpu); err != nil {
		return nil, errors.Join(err, cpu.Close())
	}
	previous := runtime.SetMutexProfileFraction(10)
	runtime.SetBlockProfileRate(1_000_000)
	return func() error {
		pprof.StopCPUProfile()
		runtime.SetBlockProfileRate(0)
		runtime.SetMutexProfileFraction(previous)
		errs := []error{cpu.Close()}
		runtime.GC()
		for _, name := range []string{"heap", "block", "mutex"} {
			f, err := os.Create(filepath.Join(dir, name+".pprof"))
			if err != nil {
				errs = append(errs, err)
				continue
			}
			err = pprof.Lookup(name).WriteTo(f, 0)
			errs = append(errs, err, f.Close())
		}
		return errors.Join(errs...)
	}, nil
}
