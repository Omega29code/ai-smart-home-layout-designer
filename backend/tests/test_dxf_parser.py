"""Tests for DXF parsing, workspace loading, upload, and 2-point calibration."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.config import WORKSPACE_ROOT
from app.main import app
from app.services.sample_dxf import get_or_create_sample_dxf

client = TestClient(app)


def test_load_workspace_real_dxf_a6_6f() -> None:
    """Parse real A6-6F.dxf via /api/dxf/load-workspace without modifying the source file."""
    dxf_path = Path(WORKSPACE_ROOT) / "A6-6F.dxf"
    assert dxf_path.exists(), f"Expected real DXF at {dxf_path}"

    stat_before = dxf_path.stat()

    resp = client.post("/api/dxf/load-workspace", json={"filename": "A6-6F.dxf"})
    assert resp.status_code == 200, resp.text
    data = resp.json()

    fp = data["floor_plan"]
    assert fp["filename"] == "A6-6F.dxf"
    assert fp["units"] in ("mm", "cm", "m")
    assert fp["unit_to_mm"] > 0
    assert len(fp["layers"]) >= 25, f"Expected >=25 layers, got {len(fp['layers'])}"
    assert len(fp["wall_segments"]) > 0
    assert len(fp["doors"]) > 0
    assert len(fp["windows"]) > 0
    assert len(fp["columns"]) > 0
    assert "beams" in fp

    bounds = fp["bounds_mm"]
    assert bounds["width"] > 0
    assert bounds["height"] > 0
    assert bounds["max_x"] > bounds["min_x"]
    assert bounds["max_y"] > bounds["min_y"]

    stat_after = dxf_path.stat()
    assert stat_after.st_size == stat_before.st_size
    assert stat_after.st_mtime_ns == stat_before.st_mtime_ns


def test_upload_sample_2br_and_3br_preserves_geometry_and_layers() -> None:
    """Upload sample_2br and sample_3br via POST /api/dxf/upload and verify layers & coords."""
    for sample_name in ("sample_2br", "sample_3br"):
        sample_resp = client.post(f"/api/dxf/load-sample/{sample_name}")
        assert sample_resp.status_code == 200, sample_resp.text
        expected_fp = sample_resp.json()["floor_plan"]

        sample_path = get_or_create_sample_dxf(sample_name)
        with sample_path.open("rb") as fh:
            upload_resp = client.post(
                "/api/dxf/upload",
                files={"file": (f"{sample_name}.dxf", fh, "application/dxf")},
            )
        assert upload_resp.status_code == 200, upload_resp.text
        uploaded_fp = upload_resp.json()["floor_plan"]

        assert uploaded_fp["filename"] == f"{sample_name}.dxf"
        assert uploaded_fp["units"] == expected_fp["units"]
        assert uploaded_fp["unit_to_mm"] == expected_fp["unit_to_mm"]
        assert uploaded_fp["bounds_mm"] == expected_fp["bounds_mm"]

        expected_layers = {l["name"] for l in expected_fp["layers"]}
        uploaded_layers = {l["name"] for l in uploaded_fp["layers"]}
        assert uploaded_layers == expected_layers
        assert len(uploaded_fp["wall_segments"]) == len(expected_fp["wall_segments"])


def test_calibrate_two_point_updates_unit_to_mm_and_bounds() -> None:
    """Test /api/dxf/calibrate 2-point calibration updates unit_to_mm and bounds_mm accurately."""
    load_resp = client.post("/api/dxf/load-sample/sample_2br")
    assert load_resp.status_code == 200
    fp = load_resp.json()["floor_plan"]

    orig_unit_to_mm = fp["unit_to_mm"]
    orig_w = fp["bounds_mm"]["width"]
    orig_h = fp["bounds_mm"]["height"]

    # Reference segment of 1000 mm in current plan scaled to 2500 mm real distance -> 2.5x
    cal_resp = client.post(
        "/api/dxf/calibrate",
        json={
            "floor_plan": fp,
            "p1": [0.0, 0.0],
            "p2": [1000.0, 0.0],
            "real_distance_mm": 2500.0,
        },
    )
    assert cal_resp.status_code == 200, cal_resp.text
    cal_fp = cal_resp.json()["floor_plan"]

    assert abs(cal_fp["unit_to_mm"] - orig_unit_to_mm * 2.5) < 1e-4
    assert abs(cal_fp["bounds_mm"]["width"] - orig_w * 2.5) < 1e-2
    assert abs(cal_fp["bounds_mm"]["height"] - orig_h * 2.5) < 1e-2
