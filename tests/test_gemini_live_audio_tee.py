from __future__ import annotations

import io
import struct
import wave
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from backend import gemini_live
from backend.db import db_session, init_db
from backend.orchestrator import orchestrator


def _make_pcm16(amplitude: int, num_samples: int = 3200) -> bytes:
    return struct.pack(f"<{num_samples}h", *([amplitude] * num_samples))


def test_pcm16_to_wav_and_energy_check() -> None:
    silent_pcm = _make_pcm16(0, num_samples=3200)
    speech_pcm = _make_pcm16(1200, num_samples=3200)

    assert gemini_live._has_speech_energy(b"\x00\x00" * 100) is False
    assert gemini_live._has_speech_energy(silent_pcm) is False
    assert gemini_live._has_speech_energy(speech_pcm) is True

    wav_bytes = gemini_live._pcm16_to_wav(speech_pcm, sample_rate=16000)
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        assert wf.getnchannels() == 1
        assert wf.getsampwidth() == 2
        assert wf.getframerate() == 16000
        assert wf.readframes(wf.getnframes()) == speech_pcm


@pytest.mark.anyio
async def test_transcribe_teed_audio_uses_context_and_cleans_output() -> None:
    speech_pcm = _make_pcm16(1500, num_samples=4000)
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "candidates": [
            {
                "content": {
                    "parts": [{"text": "Book an appointment with Dr. Priya Nair <noise>"}]
                }
            }
        ]
    }

    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_resp)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    ctx = {
        "doctors": [{"name": "Dr. Priya Nair", "department": "Cardiology"}],
        "patient": {"full_name": "Aarav Sharma"},
    }
    with patch("backend.gemini_live.httpx.AsyncClient", return_value=mock_client):
        result = await gemini_live._transcribe_teed_audio(speech_pcm, "en", ctx, "fake-key")

    assert result == "Book an appointment with Dr. Priya Nair"
    assert mock_client.post.await_count == 1
    sent_payload = mock_client.post.call_args.kwargs["json"]
    parts = sent_payload["contents"][0]["parts"]
    assert "Dr. Priya Nair" in parts[0]["text"]
    assert parts[1]["inline_data"]["mime_type"] == "audio/wav"


def test_persist_and_update_live_turn_text() -> None:
    init_db()
    j = orchestrator.create_journey(channel="voice")
    jid = j["journey_id"]
    row_id = gemini_live._persist_live_turn(jid, "patient", "garbled text", "en")
    assert row_id is not None

    gemini_live._update_live_turn_text(row_id, "Book cardiology tomorrow at 10 AM")
    with db_session() as conn:
        row = conn.execute(
            "SELECT raw_text, masked_text FROM conversation_turns WHERE turn_id = ?",
            (row_id,),
        ).fetchone()
    assert row is not None
    assert row["raw_text"] == "Book cardiology tomorrow at 10 AM"
    assert row["masked_text"] == "Book cardiology tomorrow at 10 AM"
