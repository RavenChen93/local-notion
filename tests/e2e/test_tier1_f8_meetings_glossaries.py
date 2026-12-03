"""Tier 1 E2E tests for F8: Meetings, Audio, ffmpeg, Diarization, Glossaries & Action Items."""

from __future__ import annotations

import stat
from pathlib import Path

import httpx
import pytest

from .conftest import E2EServer
from .helpers import AUDIO_FIXTURE_WAV, wait_until


def _create_and_upload_sample_meeting(api_client: httpx.Client, title: str = "Q4 Sync") -> dict:
    create_resp = api_client.post(
        "/api/meetings",
        json={
            "title": title,
            "date": "2026-12-01",
            "target_db_id": "project_tasks",
        },
    )
    assert create_resp.status_code == 201
    meeting_id = create_resp.json()["id"]

    with AUDIO_FIXTURE_WAV.open("rb") as audio_fh:
        upload_resp = api_client.post(
            f"/api/meetings/{meeting_id}/upload",
            files={"file": ("meeting_sample.wav", audio_fh, "audio/wav")},
        )
    assert upload_resp.status_code == 200
    return upload_resp.json()


@pytest.mark.tier1
def test_glossary_crud_and_activate(api_client: httpx.Client) -> None:
    initial = api_client.get("/api/glossaries")
    assert initial.status_code == 200
    assert isinstance(initial.json()["items"], list)

    create_resp = api_client.post(
        "/api/glossaries",
        json={
            "name": "Architecture Team",
            "members": [{"name": "Alex Chen", "role": "Lead", "aliases": ["Alex"]}],
            "terms": [{"term": "Graphify", "aliases": ["Graph-ify"]}],
        },
    )
    assert create_resp.status_code == 201
    glossary_id = create_resp.json()["id"]

    upd_resp = api_client.put(
        f"/api/glossaries/{glossary_id}",
        json={"name": "Architecture Team Updated"},
    )
    assert upd_resp.status_code == 200
    assert upd_resp.json()["name"] == "Architecture Team Updated"

    act_resp = api_client.post(f"/api/glossaries/{glossary_id}/activate")
    assert act_resp.status_code == 200
    assert act_resp.json()["active_glossary_id"] == glossary_id

    del_resp = api_client.delete(f"/api/glossaries/{glossary_id}")
    assert del_resp.status_code == 200
    assert del_resp.json()["deleted"] is True


@pytest.mark.tier1
def test_create_meeting_upload_wav_locks_readonly_and_range_stream(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    meeting = _create_and_upload_sample_meeting(api_client, "Upload & Range Test")
    meeting_id = meeting["id"]

    audio_files = list((live_server.vault_dir / "meetings").glob("*/audio.wav"))
    assert len(audio_files) == 1
    audio_path = audio_files[0]
    assert audio_path.is_file()
    # Read-only invariant: owner write bit must be cleared (0o444 / attrib +R)
    assert not (audio_path.stat().st_mode & stat.S_IWUSR)

    full_audio = api_client.get(f"/api/meetings/{meeting_id}/audio")
    assert full_audio.status_code == 200
    assert "audio/wav" in full_audio.headers.get("content-type", "")
    assert full_audio.content[:4] == b"RIFF"

    partial_audio = api_client.get(
        f"/api/meetings/{meeting_id}/audio",
        headers={"Range": "bytes=0-1023"},
    )
    assert partial_audio.status_code == 206
    assert len(partial_audio.content) == 1024
    assert "content-range" in {k.lower() for k in partial_audio.headers}


@pytest.mark.tier1
def test_transcribe_meeting_mock_ai_writes_transcript_and_fts(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    meeting = _create_and_upload_sample_meeting(api_client, "Transcribe Flow")
    meeting_id = meeting["id"]

    tr_resp = api_client.post(f"/api/meetings/{meeting_id}/transcribe", json={})
    assert tr_resp.status_code == 200
    tr_data = tr_resp.json()
    assert tr_data["status"] == "done"
    assert len(tr_data["speakers"]) >= 1
    assert len(tr_data["segments"]) >= 1

    transcripts = list((live_server.vault_dir / "meetings").glob("*/transcript.md"))
    assert len(transcripts) == 1
    assert transcripts[0].read_text(encoding="utf-8").strip()

    clean_words = [
        word
        for raw_word in tr_data["segments"][0]["text"].split()
        if (word := raw_word.strip(".,!?:;\"'")) and len(word) >= 4 and word.isalnum()
    ]
    assert clean_words, f"No clean alphanumeric word found in: {tr_data['segments'][0]['text']}"
    search_token = clean_words[0]
    hits = wait_until(
        lambda: api_client.get(
            "/api/search", params={"q": search_token, "type": "meeting"}
        ).json()["results"],
        timeout=3.0,
        description="meeting transcript FTS5 indexing",
    )
    assert any(h["doc_type"] == "meeting" for h in hits)


@pytest.mark.tier1
def test_batch_speaker_rename_updates_meta_transcript_and_snapshot(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    meeting = _create_and_upload_sample_meeting(api_client, "Speaker Rename Sync")
    meeting_id = meeting["id"]
    tr_data = api_client.post(f"/api/meetings/{meeting_id}/transcribe", json={}).json()
    orig_speaker = tr_data["segments"][0]["speaker"]

    rename_resp = api_client.post(
        f"/api/meetings/{meeting_id}/speakers/rename",
        json={"from_name": orig_speaker, "to_name": "Alex Chen"},
    )
    assert rename_resp.status_code == 200
    renamed = rename_resp.json()
    assert any(seg["speaker"] == "Alex Chen" for seg in renamed["segments"])

    transcript_path = list((live_server.vault_dir / "meetings").glob("*/transcript.md"))[0]
    assert "Alex Chen" in transcript_path.read_text(encoding="utf-8")

    snaps = api_client.get("/api/snapshots").json()["items"]
    assert len(snaps) >= 1


@pytest.mark.tier1
def test_summarize_and_push_action_items_to_database(api_client: httpx.Client) -> None:
    meeting = _create_and_upload_sample_meeting(api_client, "Action Items Push")
    meeting_id = meeting["id"]
    api_client.post(f"/api/meetings/{meeting_id}/transcribe", json={})

    sum_resp = api_client.post(f"/api/meetings/{meeting_id}/summarize")
    assert sum_resp.status_code == 200
    sum_data = sum_resp.json()
    assert sum_data["summary_md"]
    assert len(sum_data["action_items"]) >= 1

    push_resp = api_client.post(
        f"/api/meetings/{meeting_id}/action-items/push",
        json={"database_id": "project_tasks"},
    )
    assert push_resp.status_code == 200
    push_data = push_resp.json()
    assert push_data["database_id"] == "project_tasks"
    assert len(push_data["created_row_ids"]) >= 1

    db_after = api_client.get("/api/databases/project_tasks").json()
    row_ids = {r["id"] for r in db_after["rows"]}
    assert set(push_data["created_row_ids"]).issubset(row_ids)
