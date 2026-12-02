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

if __name__ == '__main__':unittest.main()
