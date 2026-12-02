# Local job validation and profiling

Run these commands from the Shorted checkout with Python 3.11+, the repository Go toolchain and its module dependencies. PostgreSQL replay uses local server and client binaries, including initdb, pg_ctl and psql. Pass their directory with --pg-bin if needed. For Python extraction tests, use a virtual environment containing the extractor requirements and pytest.

```sh
python3 services/jobs/local/jobs.py list --schedules
python3 services/jobs/local/jobs.py verify --postgres --python /path/to/venv/bin/python
python3 services/jobs/local/jobs.py verify influence --postgres
python3 services/jobs/local/jobs.py profile signals --match TestSweep --out /tmp/signals-profile
go tool pprof -top /tmp/signals-profile/cpu.pprof
```

The schedule listing uses mikefarah/yq v4 and the chart in this checkout. Several schedules share a fixture family. Verification runs families serially, includes nested Go packages, and records passes, skips, failures and logs. The Go short suite omits live-provider tests. With --postgres, supported integration suites also run against disposable databases. Each database is reachable only on its private Unix socket. Fixture runs use a temporary home and an allowlist of build settings. Pre-fetch private Go dependencies into the module cache before running on a new machine.

Use **profile** for a family’s top-level Go test package or the Python extractor suite. Omit the family to collect all profiles serially in separate directories. A test profile includes the fixture and test scaffolding. For Python use `python -m pstats /path/to/python.prof`. Use **replay** to profile a built job from process start to exit with PostgreSQL-backed output assertions.

```sh
python3 services/jobs/local/jobs.py replay --groups 2500 --out /tmp/cluster-first
go tool pprof -top /tmp/cluster-first/profiles/cpu.pprof
go tool pprof -sample_index=alloc_space -top /tmp/cluster-first/profiles/heap.pprof
```

The replay seeds two articles per story plus a singleton, runs the real news clustering command, and checks every membership and primary. To compare revisions, build both CLIs with profile support, supply each via --binary and use the same group count, --cpus, --workers and --memory. Alternate their order and compare medians. Compare the ordered output SHA-256 first. The receipt includes binary identity, elapsed time, process CPU and peak RSS in bytes. For test suites these resource measurements also include build and test tooling. For a job replay the timed command excludes build, database startup, seeding and assertions. The heap profile also contains cumulative allocations. RSS includes memory outside the Go heap.

Use **run** with a trusted SQL fixture and explicit job arguments. It provisions an empty local database and accepts an optional assertion file that raises a SQL error on invalid output. The fixture database is removed at exit. The default job deadline is 30 minutes. Use --wall-seconds for longer runs. A timed-out command exits the harness with a failed receipt even when the job handles SIGTERM gracefully. Jobs can still contact the public upstreams their code uses. Use fixture suites for flows that require model calls, cloud storage or mail.

```sh
python3 services/jobs/local/jobs.py run --seed services/jobs/local/cluster.sql --groups 20 -- news -run-mode cluster-news
python3 services/jobs/local/jobs.py run --runtime housing -- -mode version
python3 services/jobs/local/jobs.py run --runtime python-extractors --python /path/to/venv/bin/python -- extract_director_trades.py --help
```

Outside the harness, the Go CLI accepts global flags before the job name, for example `shorted -max-workers 2 -profile-dir /tmp/new-run news -run-mode cluster-news`. Housing also accepts -profile-dir. The destination must be new. CPU, heap, mutex and blocking profiles are written to disk. Profiling incurs overhead and starts only when requested.

The Kubernetes chart sets a ceiling of four workers for the parallel Go collection phases and Python model workers. A smaller source or vendor budget still wins. The image backfill gets 22½ minutes at four workers. Go jobs default to a soft runtime memory limit of 75% of the container memory limit, with explicit GOMEMLIMIT values taking precedence. Outside Kubernetes, --memory and --cpus configure the Go runtime for local comparisons. Subprocesses, Python and native libraries have separate memory usage.
