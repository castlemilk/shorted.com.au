from contextlib import redirect_stdout
import io
import importlib.util
import json
from pathlib import Path
import tempfile
import sys
import unittest

spec = importlib.util.spec_from_file_location('publish_images', Path(__file__).with_name('publish-images.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
D = 'sha256:' + 'a' * 64
E = 'sha256:' + 'b' * 64
TRANSIENT = '#158 ERROR: failed to push registry.test/shorts:main-abc: failed to authorize: DeadlineExceeded: context deadline exceeded\nERROR: target shorts: failed to solve: DeadlineExceeded: context deadline exceeded'

class Fake:
    def __init__(self, outcomes=(0,), inspection=(0, json.dumps({'digest': D})), bad_metadata=False,
                 batches=None, failure=TRANSIENT):
        self.calls = []
        self.outcomes = list(outcomes)
        self.inspection = inspection
        self.bad_metadata = bad_metadata
        self.batches = batches or {'go-core': ('shorts',)}
        self.failure = failure

    def __call__(self, args, **kwargs):
        self.calls.append((args, kwargs))
        if 'inspect' in args:
            return self.inspection
        names = self.batches[args[-1]]
        if '--print' in args:
            return 0, json.dumps({'target': {
                name: {'tags': [f'registry.test/{name}:main-abc', f'registry.test/{name}:latest']}
                for name in names
            }})
        result = self.outcomes.pop(0)
        if not result:
            path = Path(args[args.index('--metadata-file')+1])
            digest = E if self.bad_metadata else D
            path.write_text(json.dumps({name: {'containerimage.digest': digest} for name in names}))
        return result, self.failure if result else 'build done'

    def builds(self):
        return [args for args, _ in self.calls if '--push' in args]

class Tests(unittest.TestCase):
    def test_real_command_success_and_timeout(self):
        code, text = m.command([sys.executable, '-c', 'print("ok")'], timeout=2)
        self.assertEqual((code,text.strip()),(0,'ok'))
        with self.assertRaises(m.PublishError):
            m.command([sys.executable,'-c','import time; time.sleep(5)'],timeout=.1)
    def test_success_verifies_remote_digest(self):
        f=Fake();m.publish('registry.test','main-abc',['go-core'],f);self.assertEqual(len(f.builds()),1)
        self.assertTrue(any('inspect' in a for a,k in f.calls))
    def test_transient_reconciles_before_one_cached_retry(self):
        f=Fake((1,0));wait=[];m.publish('registry.test','main-abc',['go-core'],f,wait.append)
        self.assertEqual(len(f.builds()),2);self.assertEqual(wait,[10]);self.assertTrue(all('--no-cache' not in a for a in f.builds()))
        commands=[a for a,k in f.calls];self.assertIn('inspect',commands[2]);self.assertEqual(commands[1][commands[1].index('--builder')+1],'shorted-builder')
    def test_multi_target_batch_reconciles_only_its_tags_before_retry(self):
        batches = {'go-core': ('shorts',), 'go-browser': ('asx-discovery', 'shorted-jobs-browser'),
                   'enrichment-processor': ('enrichment-processor',)}
        fake = Fake((0, 1, 0, 0), batches=batches)
        m.publish('registry.test', 'main-abc', list(batches), fake, lambda _: None)
        self.assertEqual([args[-1] for args in fake.builds()],
                         ['go-core', 'go-browser', 'go-browser', 'enrichment-processor'])
        for args in fake.builds():
            self.assertEqual(args[args.index('--builder') + 1], 'shorted-builder')
        commands = [args for args, _ in fake.calls]
        first, second = [i for i, args in enumerate(commands) if '--push' in args and args[-1] == 'go-browser']
        resumed = commands[first + 1:second]
        self.assertEqual([args[args.index('inspect') + 1] for args in resumed],
                         ['registry.test/asx-discovery:main-abc', 'registry.test/shorted-jobs-browser:main-abc'])
        self.assertEqual([args[-1] for args in commands if '--print' in args], list(batches))

    def test_permanent_and_mixed_errors_stop_the_release_after_one_attempt(self):
        batches = {'go-core': ('shorts',), 'go-browser': ('asx-discovery',), 'python': ('report-extractor',)}
        for failure in ['#4 ERROR: compiler failed', TRANSIENT + '\n#7 ERROR: unknown failure']:
            fake = Fake((0, 1), batches=batches, failure=failure)
            with self.assertRaises(m.PublishError):
                m.publish('registry.test', 'main-abc', list(batches), fake, self.fail)
            self.assertEqual([args[-1] for args in fake.builds()], ['go-core', 'go-browser'])

    def test_diagnostics_preserve_errors_across_verbose_progress(self):
        for extra, expected in [('', True), ('#14 ERROR: unknown failure', False)]:
            script = 'import sys; print(' + repr(extra) + '); print("progress\\n"*14000); print(' + repr(TRANSIENT) + '); sys.exit(1)'
            with redirect_stdout(io.StringIO()):
                code, output = m.command([sys.executable, '-c', script], timeout=2, stream=True)
            self.assertEqual(code, 1)
            self.assertEqual(m.retryable(output), expected)

    def test_retry_is_bounded(self):
        f=Fake((1,1));
        with self.assertRaises(m.PublishError):m.publish('registry.test','main-abc',['go-core'],f,lambda _:None)
        self.assertEqual(len(f.builds()),2)
    def test_missing_manifest_is_distinct_from_denied(self):
        self.assertIsNone(m.inspect_tag('x',lambda *a,**k:(1,'manifest unknown')))
        self.assertIsNone(m.inspect_tag('x',lambda *a,**k:(1,'ERROR: x: not found')))
        for error in ['permission denied','context deadline exceeded','unauthorized: manifest unknown',
                      'ERROR: y: not found', 'manifest unknown\nERROR: other failure']:
            with self.assertRaises(m.PublishError):m.inspect_tag('x',lambda *a,**k:(1,error))
    def test_inconclusive_inspection_prevents_retry(self):
        f=Fake((1,0),inspection=(1,'context deadline exceeded'))
        with self.assertRaises(m.PublishError):m.publish('registry.test','main-abc',['go-core'],f,lambda _:None)
        self.assertEqual(len(f.builds()),1)
    def test_permission_compile_and_disk_failures_are_not_retried(self):
        for x in ['permission denied','unauthorized','invalid_grant','no space left on device']:
            self.assertFalse(m.retryable(TRANSIENT+'\n'+x))
        self.assertFalse(m.retryable(TRANSIENT+'\n#14 ERROR: compiler failed'))
        self.assertFalse(m.retryable('ERROR: target shorts: compile failure'))
    def test_observed_push_timeout_is_retryable(self):self.assertTrue(m.retryable(TRANSIENT))
    def test_mixed_unknown_push_error_prevents_retry(self):
        self.assertFalse(m.retryable(TRANSIENT+'\n#22 ERROR: failed to push registry.test/other: unknown publishing problem'))
    def test_denied_other_target_prevents_retry(self):
        self.assertFalse(m.retryable(TRANSIENT+'\n#22 ERROR: failed to push registry.test/other: denied: requested access to the resource is denied'))
    def test_truncated_diagnostics_never_authorize_retry(self):
        script='import sys; print("permission denied"); print("x"*70000); print('+repr(TRANSIENT)+'); sys.exit(1)'
        code, output=m.command([sys.executable,'-c',script],timeout=2)
        self.assertEqual(code,1)
        self.assertLess(len(output),66000)
        self.assertIn(m.TRUNCATED,output)
        self.assertFalse(m.retryable(output))
    def test_mixed_missing_and_transport_error_is_inconclusive(self):
        with self.assertRaises(m.PublishError):
            m.inspect_tag('x',lambda *a,**k:(1,'manifest unknown\nTLS handshake timeout'))
    def test_wrong_digest_never_passes(self):
        with self.assertRaises(m.PublishError):m.publish('registry.test','main-abc',['go-core'],Fake(bad_metadata=True))
    def test_rejects_missing_and_mutable_release_tag(self):
        for tag in ['', 'latest', 'main abc']:
            with self.assertRaises(m.PublishError):m.publish('registry.test',tag,['go-core'],Fake())
    def test_rejects_plan_without_exact_tag(self):
        with self.assertRaises(m.PublishError):m.targets_from_plan({'target':{'shorts':{'tags':['registry.test/shorts:latest']}}},'registry.test','main-abc')
    def test_rejects_invalid_remote_digest(self):
        for value in ['{}','not json',json.dumps({'digest':'sha256:abc'})]:
            with self.assertRaises(m.PublishError):m.inspect_tag('x',lambda *a,**k:(0,value))
    def test_no_credentials_or_destructive_commands(self):
        f=Fake((1,0));m.publish('registry.test','main-abc',['go-core'],f,lambda _:None)
        for args,kwargs in f.calls:
            self.assertEqual(args[0],'docker');self.assertNotIn('login',args);self.assertNotIn('prune',args);self.assertNotIn('rm',args)
            self.assertLessEqual(kwargs['timeout'],3600)
    def test_batch_timeout_is_bounded(self):
        self.assertEqual(m.batch_timeout(None),3600);self.assertEqual(m.batch_timeout('7200'),7200)
        for value in ['', 'abc', '0', '60', '-1', '10801', '999999']:self.assertEqual(m.batch_timeout(value),3600)


class Registry:
    """A registry, a git checkout and a builder, as publish-images.py sees them."""
    def __init__(self, batches, trees=None, dirty=(), tags=None, carbon_copy=True, inspect_error=None, retag_fails=False):
        self.batches = batches
        self.trees = trees if trees is not None else {'services': '1' * 40, 'services/report-extractor': '2' * 40,
                                                       'scripts/take-writer': '3' * 40, 'content/news': '4' * 40}
        self.dirty = set(dirty)
        self.tags = dict(tags or {})          # ref -> digest
        self.carbon_copy = carbon_copy
        self.inspect_error = inspect_error    # (ref substring, (code, output))
        self.retag_fails = retag_fails
        self.calls = []
        self.built = []
        self.count = 0

    def plan(self, names):
        contexts = {'report-extractor': {'context': 'services/report-extractor', 'dockerfile': 'Dockerfile'},
                    'take-writer': {'context': 'scripts/take-writer', 'contexts': {'content': 'content/news'}}}
        return {'target': {name: {**contexts.get(name, {'context': 'services', 'dockerfile': 'images.Dockerfile', 'target': name}),
                                  'platforms': ['linux/amd64'],
                                  'tags': [f'registry.test/{name}:main-abc', f'registry.test/{name}:latest']}
                           for name in names}}

    def __call__(self, args, **kwargs):
        self.calls.append(args)
        if args[:2] == ['git', 'status']:
            return 0, ' M file\n' if args[-1] in self.dirty else ''
        if args[:2] == ['git', 'rev-parse']:
            tree = self.trees.get(args[-1].removeprefix('HEAD:'))
            return (0, tree + '\n') if tree else (1, '')
        if 'inspect' in args:
            ref = args[args.index('inspect') + 1]
            if self.inspect_error and self.inspect_error[0] in ref:
                return self.inspect_error[1]
            digest = self.tags.get(ref)
            return (0, json.dumps({'digest': digest})) if digest else (1, f'ERROR: {ref}: not found')
        if 'create' in args:
            if self.retag_fails:
                return 1, 'ERROR: denied'
            source = args[-1]
            digest = source.split('@')[1] if self.carbon_copy else 'sha256:' + 'f' * 64
            for i, a in enumerate(args):
                if a == '--tag':
                    self.tags[args[i + 1]] = digest
            return 0, ''
        selection = [a for a in args[args.index('--metadata-file') + 2:]] if '--push' in args else [args[-1]]
        names = [n for s in selection for n in self.batches.get(s, (s,))]
        if '--print' in args:
            return 0, json.dumps(self.plan(names))
        self.built.append(selection)
        metadata = {}
        for name in names:
            self.count += 1
            digest = 'sha256:' + f'{self.count:064x}'
            metadata[name] = {'containerimage.digest': digest}
            self.tags[f'registry.test/{name}:main-abc'] = digest
            self.tags[f'registry.test/{name}:latest'] = digest
        Path(args[args.index('--metadata-file') + 1]).write_text(json.dumps(metadata))
        return 0, 'build done'

    def src_tags(self, name):
        return sorted(ref.split(':')[-1] for ref in self.tags if ref.startswith(f'registry.test/{name}:src-'))


class ReuseTests(unittest.TestCase):
    BATCHES = {'go-core': ('shorts', 'chat-service'), 'python': ('report-extractor',), 'node-images': ('take-writer',)}

    def publish(self, registry, tag='main-abc', week='2026-W49'):
        with redirect_stdout(io.StringIO()) as out:
            m.publish('registry.test', tag, list(self.BATCHES), registry, lambda _: None, reuse=True, week=week)
        return out.getvalue()

    def second(self, first, **changes):
        """A later deploy against the registry the first one left behind."""
        later = Registry(self.BATCHES, tags={k: v for k, v in first.tags.items() if ':main-abc' not in k}, **changes)
        return later

    def test_reuse_is_off_unless_asked_for(self):
        r = Registry(self.BATCHES)
        m.publish('registry.test', 'main-abc', ['python'], r, lambda _: None)
        self.assertEqual(r.built, [['python']])
        self.assertFalse(any(a[0] == 'git' or 'create' in a for a in r.calls))
        self.assertEqual(r.src_tags('report-extractor'), [])

    def test_first_publication_builds_everything_and_records_each_fingerprint(self):
        r = Registry(self.BATCHES)
        out = self.publish(r)
        self.assertEqual(r.built, [['go-core'], ['python'], ['node-images']])
        for name in ('shorts', 'chat-service', 'report-extractor', 'take-writer'):
            (tag,) = r.src_tags(name)
            self.assertRegex(tag, r'^src-[0-9a-f]{32}$')
            self.assertEqual(r.tags[f'registry.test/{name}:{tag}'], r.tags[f'registry.test/{name}:main-abc'])
        self.assertIn('reuse=no reason=inputs-changed', out)

    def test_unchanged_inputs_build_nothing_and_point_the_release_tags_at_the_same_images(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first)
        out = self.publish(later, tag='main-abc')
        self.assertEqual(later.built, [])
        for name in ('shorts', 'chat-service', 'report-extractor', 'take-writer'):
            self.assertEqual(later.tags[f'registry.test/{name}:main-abc'], first.tags[f'registry.test/{name}:main-abc'])
            self.assertEqual(later.tags[f'registry.test/{name}:latest'], first.tags[f'registry.test/{name}:main-abc'])
        self.assertEqual(out.count('reuse=yes verified=true'), 4)
        self.assertIn('publication batch=python reused=1 built=0', out)

    def test_only_the_targets_whose_context_changed_are_built(self):
        first = Registry(self.BATCHES); self.publish(first)
        trees = {**first.trees, 'services/report-extractor': '9' * 40}
        later = self.second(first, trees=trees); self.publish(later)
        self.assertEqual(later.built, [['python']])
        self.assertEqual(len(later.src_tags('report-extractor')), 2)

    def test_a_named_context_is_an_input(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first, trees={**first.trees, 'content/news': '9' * 40}); self.publish(later)
        self.assertEqual(later.built, [['node-images']])

    def test_part_of_a_batch_is_built_by_target_name(self):
        first = Registry(self.BATCHES); self.publish(first)
        tags = {k: v for k, v in first.tags.items() if ':main-abc' not in k and 'chat-service:src-' not in k}
        later = Registry(self.BATCHES, tags=tags); self.publish(later)
        self.assertEqual(later.built, [['chat-service']])
        self.assertEqual(later.tags['registry.test/shorts:main-abc'], first.tags['registry.test/shorts:main-abc'])

    def test_a_new_week_rebuilds(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first); self.publish(later, week='2026-W50')
        self.assertEqual(later.built, [['go-core'], ['python'], ['node-images']])

    def test_a_changed_definition_rebuilds(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first)
        plan = later.plan
        later.plan = lambda names: {'target': {n: {**t, 'platforms': ['linux/arm64']} for n, t in plan(names)['target'].items()}}
        self.publish(later)
        self.assertEqual(later.built, [['go-core'], ['python'], ['node-images']])

    def test_a_context_with_untracked_or_modified_files_is_built(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first, dirty={'services'}); out = self.publish(later)
        self.assertEqual(later.built, [['go-core']])
        self.assertIn('target=shorts reuse=no reason=inputs-not-pinned', out)
        # Nothing is recorded for an image whose inputs were not pinned.
        self.assertEqual(later.src_tags('shorts'), first.src_tags('shorts'))

    def test_a_context_git_does_not_track_is_built(self):
        r = Registry(self.BATCHES, trees={'services': '1' * 40, 'scripts/take-writer': '3' * 40, 'content/news': '4' * 40})
        out = self.publish(r)
        self.assertIn('target=report-extractor reuse=no reason=inputs-not-pinned', out)
        self.assertEqual(r.src_tags('report-extractor'), [])

    def test_an_inconclusive_registry_answer_is_built_not_trusted(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first, inspect_error=('report-extractor:src-', (1, 'ERROR: DeadlineExceeded: context deadline exceeded')))
        out = self.publish(later)
        self.assertEqual(later.built, [['python']])
        self.assertIn('target=report-extractor reuse=no reason=registry-inconclusive', out)

    def test_a_retag_that_does_not_keep_the_digest_is_built(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first, carbon_copy=False); out = self.publish(later)
        self.assertEqual(later.built, [['go-core'], ['python'], ['node-images']])
        self.assertIn('reuse=no reason=retag-unverified', out)
        # The build's own verification then holds each release tag to its output.
        self.assertNotEqual(later.tags['registry.test/shorts:main-abc'], 'sha256:' + 'f' * 64)

    def test_a_refused_retag_is_built_and_an_unwritten_fingerprint_is_not_a_failure(self):
        first = Registry(self.BATCHES); self.publish(first)
        later = self.second(first)
        later.retag_fails = True
        out = self.publish(later)
        self.assertEqual(later.built, [['go-core'], ['python'], ['node-images']])
        self.assertIn('reuse=no reason=retag-unverified', out)
        self.assertIn('target=shorts reuse-tag=not-written', out)

    def test_reuse_needs_the_week(self):
        with self.assertRaises(m.PublishError):
            m.publish('registry.test', 'main-abc', ['python'], Registry(self.BATCHES), lambda _: None, reuse=True, week='')

    def test_fingerprint_ignores_tags_and_cache_settings(self):
        r = Registry(self.BATCHES)
        base = {'context': 'services', 'target': 'shorts', 'tags': ['a'], 'cache-from': [{'ref': 'x'}]}
        other = {'context': 'services', 'target': 'shorts', 'tags': ['b'], 'cache-to': [{'ref': 'y'}]}
        self.assertEqual(m.fingerprint(base, '2026-W49', r), m.fingerprint(other, '2026-W49', r))
        self.assertNotEqual(m.fingerprint(base, '2026-W49', r), m.fingerprint({**base, 'target': 'chat-service'}, '2026-W49', r))
        self.assertIsNone(m.fingerprint({'context': 'https://github.com/x/y.git'}, '2026-W49', r))
        self.assertIsNone(m.fingerprint({'context': 'services', 'contexts': {'base': 'docker-image://alpine'}}, '2026-W49', r))


if __name__ == '__main__':unittest.main()
