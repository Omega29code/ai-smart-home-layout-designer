"""Tests for room recognition, manual room override persistence, and AI layout generation."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

EXPECTED_STRATEGIES = [
    "space_optimization",
    "modern_minimalist",
    "premium_modern",
    "family_friendly",
    "flexible_multifunctional",
]


def test_room_recognition_sample_2br_and_3br() -> None:
    """Verify room counts, area_sqm, wall_lengths, room_type, and manual override persistence."""
    expected_counts = {"sample_2br": 5, "sample_3br": 7}

    for sample_name, expected_count in expected_counts.items():
        resp = client.post(f"/api/dxf/load-sample/{sample_name}")
        assert resp.status_code == 200, resp.text
        data = resp.json()
        fp = data["floor_plan"]
        rooms = data["rooms"]

        assert len(rooms) == expected_count, f"{sample_name}: expected {expected_count} rooms, got {len(rooms)}"
        for room in rooms:
            assert room["area_sqm"] > 0
            assert len(room["wall_lengths"]) >= 4
            assert all(length > 0 for length in room["wall_lengths"])
            assert bool(room["room_type"])

        # Re-check via /api/rooms/recognize
        rec_resp = client.post("/api/rooms/recognize", json={"floor_plan": fp})
        assert rec_resp.status_code == 200, rec_resp.text
        assert len(rec_resp.json()["rooms"]) == expected_count

    # Test manual room override/edit persistence via project save & reload
    resp_2br = client.post("/api/dxf/load-sample/sample_2br").json()
    rooms_edited = resp_2br["rooms"]
    rooms_edited[0]["name"] = "自訂主臥室"
    rooms_edited[0]["room_type"] = "master_bedroom"
    rooms_edited[0]["manual_override"] = True

    proj_id = f"test-room-override-{uuid.uuid4().hex[:8]}"
    try:
        save_resp = client.post(
            "/api/projects",
            json={
                "id": proj_id,
                "name": "Room Override Test",
                "base_plan": resp_2br["floor_plan"],
                "rooms": rooms_edited,
                "versions": [],
            },
        )
        assert save_resp.status_code == 200, save_resp.text

        get_resp = client.get(f"/api/projects/{proj_id}")
        assert get_resp.status_code == 200, get_resp.text
        loaded = get_resp.json()
        assert loaded["rooms"][0]["name"] == "自訂主臥室"
        assert loaded["rooms"][0]["room_type"] == "master_bedroom"
        assert loaded["rooms"][0]["manual_override"] is True
    finally:
        client.delete(f"/api/projects/{proj_id}")


def test_ai_layout_generate_five_strategies_zero_errors() -> None:
    """Verify POST /api/layout/generate produces 5 distinct strategies with 0 error issues."""
    for sample_name in ("sample_2br", "sample_3br"):
        loaded = client.post(f"/api/dxf/load-sample/{sample_name}").json()
        fp = loaded["floor_plan"]
        rooms = loaded["rooms"]

        gen_resp = client.post(
            "/api/layout/generate",
            json={
                "floor_plan": fp,
                "rooms": rooms,
                "strategies": EXPECTED_STRATEGIES,
                "theme_id": "nordic_minimal",
            },
        )
        assert gen_resp.status_code == 200, gen_resp.text
        versions = gen_resp.json()["versions"]

        assert len(versions) == 5, f"{sample_name}: expected 5 versions, got {len(versions)}"
        returned_strategies = [v["strategy"] for v in versions]
        assert returned_strategies == EXPECTED_STRATEGIES

        # Verify distinct layouts and zero validation errors for each
        signatures = set()
        for version in versions:
            assert len(version["furniture"]) > 0, f"{sample_name}/{version['strategy']} has no furniture"
            sig = tuple(
                sorted(
                    (f["catalog_id"], round(f["x"], 1), round(f["y"], 1))
                    for f in version["furniture"]
                )
            )
            signatures.add(sig)

            val_resp = client.post(
                "/api/layout/validate",
                json={
                    "floor_plan": fp,
                    "rooms": rooms,
                    "furniture": version["furniture"],
                },
            )
            assert val_resp.status_code == 200, val_resp.text
            report = val_resp.json()
            errors = [iss for iss in report["issues"] if iss["severity"] == "error"]
            assert len(errors) == 0, (
                f"{sample_name}/{version['strategy']} had {len(errors)} errors: {errors}"
            )

        assert len(signatures) == 5, f"{sample_name}: expected 5 distinct strategies"
