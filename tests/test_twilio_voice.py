from __future__ import annotations

import numpy as np
from fastapi.testclient import TestClient

from backend.main import app
from backend.twilio_voice import (
    build_twiml_stream_xml,
    mulaw_8k_to_pcm16_16k,
    normalize_phone_e164,
    pcm16_24k_to_mulaw_8k,
)


def test_mulaw_pcm_transcode_roundtrip() -> None:
    # 20 ms of 24 kHz PCM16 (480 samples) -> 160 bytes of 8 kHz mu-law -> 320 samples (640 bytes) of 16 kHz PCM16
    t = np.linspace(0, 0.02, 480, endpoint=False)
    pcm_24k = (np.sin(2 * np.pi * 440 * t) * 12000).astype(np.int16).tobytes()
    mulaw_8k = pcm16_24k_to_mulaw_8k(pcm_24k)
    assert len(mulaw_8k) == 160

    pcm_16k = mulaw_8k_to_pcm16_16k(mulaw_8k)
    assert len(pcm_16k) == 640
    arr = np.frombuffer(pcm_16k, dtype=np.int16)
    assert np.max(np.abs(arr)) > 5000


def test_normalize_phone_e164() -> None:
    assert normalize_phone_e164("9876543210") == "+919876543210"
    assert normalize_phone_e164("+1 (415) 555-1234") == "+14155551234"


def test_twiml_and_twilio_endpoints() -> None:
    xml = build_twiml_stream_xml("wss://example.com/ws/twilio/JRN-1?language=en")
    assert "<Connect>" in xml
    assert '<Stream url="wss://example.com/ws/twilio/JRN-1?language=en" />' in xml

    client = TestClient(app)
    status_res = client.get("/api/twilio/status")
    assert status_res.status_code == 200
    assert "configured" in status_res.json()

    voice_res = client.post(
        "/api/twilio/voice",
        data={"From": "+919876543210"},
        headers={"host": "example.onrender.com", "x-forwarded-proto": "https"},
    )
    assert voice_res.status_code == 200
    assert "application/xml" in voice_res.headers["content-type"]
    assert "<Connect>" in voice_res.text
    assert "wss://" in voice_res.text
    assert "/ws/twilio/" in voice_res.text
