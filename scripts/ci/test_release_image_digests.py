import importlib.util
import io
import json
import os
import re
import stat
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

spec = importlib.util.spec_from_file_location('release_image_digests', Path(__file__).with_name('release-image-digests.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

ROOT = Path(__file__).resolve().parents[2]
REGISTRY = 'australia-southeast2-docker.pkg.dev/fixture-project/shorted'
TAG = 'main-f55838bd'
DIGESTS = {image: 'sha256:' + f'{i:064x}' for i, image in enumerate(sorted(m.IMAGE_VARIABLES.values()), start=1)}


def no_registry(args):
    return 1, ''


def registry_with(digests, tag=TAG, calls=None):
    """A gcloud that describes <image>:<tag> for the images in `digests`."""
    def gcloud(args):
        if calls is not None:
            calls.append(args)
        reference = args[4]
        image, _, asked = reference[len(REGISTRY) + 1:].partition(':')
        if args[:4] != ['artifacts', 'docker', 'images', 'describe'] or asked != tag or image not in digests:
            return 1, ''
        return 0, json.dumps({'image_summary': {'digest': digests[image], 'fully_qualified_digest': f'{REGISTRY}/{image}@{digests[image]}'}})
    return gcloud


def run(argv, env, stdin='', gcloud=no_registry):
    out, err = io.StringIO(), io.StringIO()
    import sys
    old = sys.stdin
    sys.stdin = io.StringIO(stdin)
    try:
        with redirect_stdout(out), redirect_stderr(err):
            code = m.main(argv, env, gcloud)
    finally:
        sys.stdin = old
    return code, out.getvalue(), err.getvalue()


class TfvarsTests(unittest.TestCase):
    def test_every_image_but_the_api_is_pinned_to_its_digest(self):
        values = m.tfvars(REGISTRY, DIGESTS)
        self.assertNotIn('shorts_api_image', values, 'the API keeps its tag: its module reads SERVICE_VERSION from it')
        for variable, image in m.IMAGE_VARIABLES.items():
            if image == 'shorts':
                continue
            self.assertEqual(values[variable], f'{REGISTRY}/{image}@{DIGESTS[image]}')
        # image_tag follows the enrichment image, so that service's forced
        # revision happens when its image changes and not otherwise.
        self.assertEqual(values['image_tag'], DIGESTS['enrichment-processor'][7:19])
        self.assertEqual(len(values), len(m.IMAGE_VARIABLES))

    def test_unchanged_images_give_identical_values_whatever_the_commit(self):
        self.assertEqual(m.tfvars(REGISTRY, DIGESTS), m.tfvars(REGISTRY, dict(DIGESTS)))
        changed = {**DIGESTS, 'shorted-jobs': 'sha256:' + 'f' * 64}
        before, after = m.tfvars(REGISTRY, DIGESTS), m.tfvars(REGISTRY, changed)
        self.assertEqual({k for k in before if before[k] != after[k]}, {'shorted_jobs_image'})

    def test_a_map_that_lacks_an_image_is_refused_whole(self):
        for image in m.IMAGE_VARIABLES.values():
            partial = {k: v for k, v in DIGESTS.items() if k != image}
            with self.assertRaises(m.Refused, msg=image):
                m.tfvars(REGISTRY, partial)
        with self.assertRaises(m.Refused):
            m.tfvars(REGISTRY, {})
        # check holds the same rule: a partial map is never "the rest by tag".
        with self.assertRaises(m.Refused):
            m.check(f'chat-service {REGISTRY}/chat-service:{TAG}\n', REGISTRY, TAG, {'market-data': DIGESTS['market-data']}, lambda _: None)

    def test_malformed_digest_maps_are_refused(self):
        for raw in ('[]', '{}', 'not json', '{"shorts": "latest"}', '{"shorts": "sha256:abc"}',
                    '{"shorts": 5}', '{"Shorts;rm": "sha256:' + 'a' * 64 + '"}',
                    '{"shorts": "sha256:' + 'A' * 64 + '"}'):
            with self.assertRaises(m.Refused, msg=raw):
                m.read_digests(raw)
        self.assertEqual(m.read_digests(''), {})
        self.assertEqual(m.read_digests(None), {})
        self.assertEqual(m.read_digests(json.dumps(DIGESTS)), DIGESTS)

    def test_the_file_is_private_and_holds_exactly_the_values(self):
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, 'images.tfvars.json')
            code, out, err = run(['tfvars', path], {'REGISTRY': REGISTRY, 'IMAGE_DIGESTS': json.dumps(DIGESTS)})
            self.assertEqual((code, err), (0, ''))
            self.assertEqual(json.loads(Path(path).read_text()), m.tfvars(REGISTRY, DIGESTS))
            self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
            self.assertNotIn('sha256:', out, 'the summary line names no digest')

    def test_with_neither_source_nothing_is_written_and_the_command_fails(self):
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, 'images.tfvars.json')
            for env in ({'REGISTRY': REGISTRY, 'IMAGE_TAG': TAG}, {'REGISTRY': REGISTRY, 'IMAGE_TAG': TAG, 'IMAGE_DIGESTS': ''},
                        {'REGISTRY': REGISTRY, 'IMAGE_DIGESTS': ''},
                        {'IMAGE_DIGESTS': json.dumps(DIGESTS)}, {'REGISTRY': 'a b', 'IMAGE_DIGESTS': json.dumps(DIGESTS)}):
                code, _, err = run(['tfvars', path], env)
                self.assertEqual(code, 1, env)
                self.assertIn('::error::', err)
                self.assertFalse(os.path.exists(path))

    def test_a_missing_job_output_is_read_from_the_registry_and_says_so(self):
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, 'images.tfvars.json')
            calls = []
            code, out, err = run(['tfvars', path], {'REGISTRY': REGISTRY, 'IMAGE_TAG': TAG, 'IMAGE_DIGESTS': ''},
                                 gcloud=registry_with(DIGESTS, calls=calls))
            self.assertEqual((code, err), (0, ''))
            self.assertIn("::warning::build-images' digest output did not arrive", out)
            self.assertEqual(json.loads(Path(path).read_text()), m.tfvars(REGISTRY, DIGESTS), 'the same pins as the job output gives')
            self.assertEqual(sorted(c[4] for c in calls), sorted(f'{REGISTRY}/{i}:{TAG}' for i in DIGESTS))

    def test_the_registry_is_not_asked_when_the_job_output_arrived(self):
        calls = []
        with tempfile.TemporaryDirectory() as directory:
            code, _, _ = run(['tfvars', os.path.join(directory, 'x.json')],
                             {'REGISTRY': REGISTRY, 'IMAGE_TAG': TAG, 'IMAGE_DIGESTS': json.dumps(DIGESTS)},
                             gcloud=registry_with(DIGESTS, calls=calls))
        self.assertEqual((code, calls), (0, []))

    def test_a_registry_that_lacks_one_image_or_answers_oddly_is_refused(self):
        partial = {k: v for k, v in DIGESTS.items() if k != 'take-writer'}
        with self.assertRaises(m.Refused):
            m.resolve(REGISTRY, TAG, registry_with(partial))
        for output in ('', 'not json', '{}', '{"image_summary": {}}', '{"image_summary": {"digest": "latest"}}', '[]'):
            with self.assertRaises(m.Refused, msg=output):
                m.resolve(REGISTRY, TAG, lambda args: (0, output))
        for tag in ('', 'latest', 'a b'):
            with self.assertRaises(m.Refused, msg=tag):
                m.resolve(REGISTRY, tag, registry_with(DIGESTS, tag=tag))
        # A transient failure is asked again; three in a row is refused.
        attempts = {}

        def flaky(args):
            attempts[args[4]] = attempts.get(args[4], 0) + 1
            return (1, '') if attempts[args[4]] < 3 else registry_with(DIGESTS)(args)
        self.assertEqual(m.resolve(REGISTRY, TAG, flaky), DIGESTS)

    def test_the_variable_table_is_the_deploys_var_lines(self):
        workflow = (ROOT / '.github' / 'workflows' / 'terraform-deploy.yml').read_text()
        apply = workflow.split('\n  terraform-apply:\n')[1].split('\n  bump-vke-jobs-image:')[0]
        lines = re.findall(r'-var="([a-z_]+_image)=\$\{\{ env\.ARTIFACT_REGISTRY \}\}/\$\{\{ env\.GCP_PROJECT_ID \}\}/shorted/([a-z-]+):', apply)
        self.assertEqual(dict(lines), m.IMAGE_VARIABLES)
        # Every image the deploy pins is one the bake file publishes.
        bake = (ROOT / 'docker-bake.hcl').read_text()
        for image in m.IMAGE_VARIABLES.values():
            self.assertRegex(bake, r'target "' + re.escape(image) + r'" \{', image)
        # The digest file is passed after the tag lines, so it overrides them.
        self.assertLess(apply.index('-var="image_tag='), apply.index('-var-file="$plan_dir/image-digests.tfvars.json"'))
        variables = (ROOT / 'terraform' / 'environments' / 'prod' / 'variables.tf').read_text()
        for variable in [*m.IMAGE_VARIABLES, 'image_tag']:
            self.assertIn(f'variable "{variable}"', variables)


class CheckTests(unittest.TestCase):
    def rows(self, overrides=None, digests=DIGESTS):
        refs = {image: m.expected_reference(REGISTRY, image, TAG, digests) for image in m.IMAGE_VARIABLES.values()}
        refs.update(overrides or {})
        return '\n'.join(f'{image} {ref}' for image, ref in refs.items()) + '\n'

    def check(self, rows, digests=DIGESTS, tag=TAG):
        lines = []
        return m.check(rows, REGISTRY, tag, digests, lines.append), '\n'.join(lines)

    def test_a_deploy_by_digest_passes_when_every_service_runs_its_digest(self):
        code, out = self.check(self.rows())
        self.assertEqual(code, 0, out)
        self.assertIn(f'ok   shorts -> shorts:{TAG}', out)
        self.assertIn(f'ok   chat-service -> chat-service@{DIGESTS["chat-service"]}', out)

    def test_a_service_on_another_digest_is_drift(self):
        code, out = self.check(self.rows({'chat-service': f'{REGISTRY}/chat-service@sha256:' + 'e' * 64}))
        self.assertEqual(code, 1)
        self.assertIn('chat-service is serving', out)
        self.assertIn('rollout did not take effect', out)

    def test_a_service_still_on_a_tag_is_drift_when_digests_were_applied(self):
        # Even this deploy's own tag: the apply set a digest, so a tag means it did not land.
        code, out = self.check(self.rows({'market-data': f'{REGISTRY}/market-data:{TAG}'}))
        self.assertEqual(code, 1)
        self.assertIn('market-data is serving', out)

    def test_the_api_must_run_this_deploys_tag(self):
        code, out = self.check(self.rows({'shorts': f'{REGISTRY}/shorts:main-00000000'}))
        self.assertEqual(code, 1)
        code, out = self.check(self.rows({'shorts': f'{REGISTRY}/shorts@{DIGESTS["shorts"]}'}))
        self.assertEqual(code, 1, 'the API is deployed by tag, so a digest reference is not what was applied')

    def test_without_digests_the_check_is_refused_not_relaxed_to_tags(self):
        with self.assertRaises(m.Refused):
            self.check(self.rows(), digests={})

    def test_images_from_elsewhere_are_skipped_but_counted(self):
        code, out = self.check(self.rows() + 'grafana docker.io/grafana/grafana:11\n')
        self.assertEqual(code, 0, out)
        self.assertIn('skip grafana (image not from this repo: docker.io/grafana/grafana)', out)

    def test_a_similarly_named_registry_is_not_this_repo(self):
        code, out = self.check(f'evil {REGISTRY}-evil/shorts:{TAG}\n')
        self.assertEqual(code, 0)
        self.assertIn('skip evil', out)

    def test_no_services_is_a_failure(self):
        for rows in ('', '\n\n', 'only-a-name\n'):
            code, out = self.check(rows)
            self.assertEqual(code, 1, repr(rows))
            self.assertIn('inspected 0 services', out)

    def test_an_image_the_deploy_does_not_know_is_held_to_the_tag(self):
        code, _ = self.check(self.rows() + f'new-service {REGISTRY}/new-service:{TAG}\n')
        self.assertEqual(code, 0)
        code, _ = self.check(self.rows() + f'new-service {REGISTRY}/new-service:main-00000000\n')
        self.assertEqual(code, 1)

    def test_check_through_the_command_line(self):
        env = {'REGISTRY': REGISTRY, 'IMAGE_TAG': TAG, 'IMAGE_DIGESTS': json.dumps(DIGESTS)}
        self.assertEqual(run(['check'], env, self.rows())[0], 0)
        # The check finds the digests the way the apply did when the output is missing.
        self.assertEqual(run(['check'], {**env, 'IMAGE_DIGESTS': ''}, self.rows(), gcloud=registry_with(DIGESTS))[0], 0)
        self.assertEqual(run(['check'], {**env, 'IMAGE_DIGESTS': ''}, self.rows())[0], 1, 'no output and no registry answer')
        self.assertEqual(run(['check'], env, '')[0], 1)
        self.assertEqual(run(['check'], {**env, 'IMAGE_TAG': ''}, self.rows())[0], 1)
        self.assertEqual(run(['check'], {**env, 'IMAGE_DIGESTS': '{"shorts": "nope"}'}, self.rows())[0], 1)
        self.assertEqual(run(['nonsense'], env)[0], 1)


if __name__ == '__main__':
    unittest.main()
