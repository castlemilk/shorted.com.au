"""The database connect retries a transient failure instead of losing the run."""

import psycopg2
import pytest

import extract


def test_connect_retries_transient_failure(monkeypatch):
    calls = []

    def fake_connect(url):
        calls.append(url)
        if len(calls) < 3:
            raise psycopg2.OperationalError("could not translate host name to address: Temporary failure in name resolution")
        return "conn"

    monkeypatch.setattr(extract.psycopg2, "connect", fake_connect)
    slept = []
    assert extract._connect_with_retry("postgres://x", sleep=slept.append) == "conn"
    assert len(calls) == 3
    assert slept == [5, 15]


def test_connect_gives_up_after_the_last_attempt(monkeypatch):
    def always_fail(url):
        raise psycopg2.OperationalError("down")

    monkeypatch.setattr(extract.psycopg2, "connect", always_fail)
    slept = []
    with pytest.raises(psycopg2.OperationalError):
        extract._connect_with_retry("postgres://x", sleep=slept.append)
    assert slept == [5, 15, 30]
