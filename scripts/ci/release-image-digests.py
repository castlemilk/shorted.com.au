#!/usr/bin/env python3
"""Deploy each image by the digest the build published, not by its tag.

build-images records the digest of every image it built or reused. Two uses:

  tfvars <out.json>   Write a Terraform variable file that sets each image
                      variable to <registry>/<image>@<digest>. The deploy passes
                      it after its tag `-var` lines, so it overrides them.
  check               Read `<service> <image ref>` rows on stdin (gcloud run
                      services list) and fail unless every service built from
                      this repository runs the reference this deploy applied.

Why digests. A tag is a name that can be moved; a digest is the image. And an
image that did not change keeps its digest, so Terraform sees no difference
and Cloud Run rolls no new revision for it. With tags, every service rolled on
every deploy because the tag carries the commit.

The API image (`shorts`) stays on its tag: its Terraform module reads the tag
out of the reference into SERVICE_VERSION, which the API reports in
X-Shorted-Build so a deploy can check what is serving.

Inputs, from the environment:
  REGISTRY        <host>/<project>/shorted
  IMAGE_TAG       this deploy's release tag (check only)
  IMAGE_DIGESTS   JSON {"<image>": "sha256:..."} from build-images. Empty or
                  unset means "no digests": tfvars refuses, check expects tags.
"""
from __future__ import annotations
import json
import os
import re
import sys

DIGEST = re.compile(r'^sha256:[0-9a-f]{64}$')
IMAGE = re.compile(r'^[a-z][a-z0-9-]*$')
# Terraform variable -> image. The same pairs as the deploy's `-var` lines
# (scripts/ci/test_release_image_digests.py holds the two together).
IMAGE_VARIABLES = {
    'stock_price_ingestion_image': 'stock-price-ingestion',
    'shorts_api_image': 'shorts',
    'chat_service_image': 'chat-service',
    'asx_discovery_image': 'asx-discovery',
    'market_data_sync_image': 'market-data-sync',
    'market_data_image': 'market-data',
    'enrichment_processor_image': 'enrichment-processor',
    'weekly_report_generator_image': 'weekly-report-generator',
    'house_price_collector_image': 'house-price-collector',
    'shorted_jobs_image': 'shorted-jobs',
    'shorted_jobs_browser_image': 'shorted-jobs-browser',
    'signals_collector_image': 'signals-collector',
    'report_extractor_image': 'report-extractor',
    'take_writer_image': 'take-writer',
}
# Deployed by tag on purpose (see the module docstring).
BY_TAG = frozenset({'shorts'})
# enrichment-processor's module puts var.image_tag in an env var to force a new
# revision when its image is rebuilt. Its image's digest says exactly that.
IMAGE_TAG_FOLLOWS = 'enrichment-processor'


class Refused(Exception):
    pass


def read_digests(raw: str | None) -> dict[str, str]:
    """The digest map, validated. {} when none was provided."""
    if raw is None or not raw.strip():
        return {}
    try:
        digests = json.loads(raw)
    except ValueError as exc:
        raise Refused('IMAGE_DIGESTS is not JSON.') from exc
    if not isinstance(digests, dict) or not digests:
        raise Refused('IMAGE_DIGESTS is not a non-empty object.')
    for image, digest in digests.items():
        if not isinstance(image, str) or not IMAGE.fullmatch(image):
            raise Refused('IMAGE_DIGESTS names something that is not an image.')
        if not isinstance(digest, str) or not DIGEST.fullmatch(digest):
            raise Refused(f'{image}: not a sha256 digest.')
    return digests


def registry_from(env) -> str:
    registry = env.get('REGISTRY', '')
    if not registry or any(c.isspace() for c in registry) or '@' in registry:
        raise Refused('REGISTRY is required.')
    return registry.rstrip('/')


def tfvars(registry: str, digests: dict[str, str]) -> dict[str, str]:
    """Every image variable that is deployed by digest. All or nothing: a map
    that lacks one image is refused, so a deploy is never half pinned."""
    if not digests:
        raise Refused('No image digests were provided.')
    missing = sorted(image for image in IMAGE_VARIABLES.values() if image not in digests)
    if missing:
        raise Refused('No digest for: ' + ', '.join(missing))
    values = {variable: f'{registry}/{image}@{digests[image]}'
              for variable, image in IMAGE_VARIABLES.items() if image not in BY_TAG}
    values['image_tag'] = digests[IMAGE_TAG_FOLLOWS].removeprefix('sha256:')[:12]
    return values


def expected_reference(registry: str, image: str, tag: str, digests: dict[str, str]) -> str:
    if digests and image not in BY_TAG and image in digests:
        return f'{registry}/{image}@{digests[image]}'
    return f'{registry}/{image}:{tag}'


def check(rows: str, registry: str, tag: str, digests: dict[str, str], out=print) -> int:
    """0 when every repository-built service runs what this deploy applied."""
    if not tag or any(c.isspace() for c in tag):
        raise Refused('IMAGE_TAG is required.')
    out(f'expecting image tag: {tag}' + (f' (and {len(digests)} image digests)' if digests else ''))
    prefix = registry + '/'
    checked = drift = 0
    for row in rows.splitlines():
        parts = row.split()
        if len(parts) < 2:
            continue
        service, reference = parts[0], parts[1]
        checked += 1
        if not reference.startswith(prefix):
            out(f'  skip {service} (image not from this repo: {reference.split(":")[0].split("@")[0]})')
            continue
        image = re.split(r'[:@]', reference[len(prefix):], maxsplit=1)[0]
        want = expected_reference(registry, image, tag, digests)
        if reference == want:
            out(f'  ok   {service} -> {want[len(prefix):]}')
        else:
            out(f"::error::{service} is serving '{reference[len(prefix):]}' but this deploy is '{want[len(prefix):]}' "
                '— the rollout did not take effect')
            drift = 1
    # A loop that inspected nothing reports success, which is how a broken
    # gcloud invocation (wrong field path, expired credentials, a renamed flag)
    # turns into a green tick that checked zero services.
    if checked == 0:
        out('::error::inspected 0 services — the gcloud query returned nothing, so this assertion proved nothing. '
            'Treating as a failure rather than a pass.')
        return 1
    if drift:
        out("::error::at least one service is not running this deploy's image. "
            'A green deploy that rolled nothing is the failure mode this check exists for.')
        return 1
    out(f'all {checked} services inspected; every repo-built one is running this deploy')
    return 0


def main(argv: list[str], env=os.environ) -> int:
    try:
        registry = registry_from(env)
        digests = read_digests(env.get('IMAGE_DIGESTS'))
        if argv[:1] == ['tfvars'] and len(argv) == 2:
            values = tfvars(registry, digests)
            # 0600: the file sits beside the saved plan, which is private.
            fd = os.open(argv[1], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, 'w') as handle:
                json.dump(values, handle, indent=1, sort_keys=True)
            print(f'{len(values) - 1} images pinned by digest; {", ".join(sorted(BY_TAG))} stays on its tag')
            return 0
        if argv == ['check']:
            return check(sys.stdin.read(), registry, env.get('IMAGE_TAG', ''), digests)
        raise Refused('usage: release-image-digests.py tfvars <out.json> | check')
    except Refused as exc:
        print(f'::error::{exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
