"""Tests for SQLite project persistence, editable DXF export, and scaled PDF export."""

from __future__ import annotations

import io
import re
import tempfile
import uuid
from pathlib import Path

import ezdxf
from fastapi.testclient import TestClient
from pypdf import PdfReader

from app.main import app

client = TestClient(app)

MM_TO_PT = 72.0 / 25.4


def _build_project_from_sample(sample_name: str = "sample_3br") -> dict:
    loaded = client.post(f"/api/dxf/load-sample/{sample_name}").json()
    fp = loaded["floor_plan"]
    rooms = loaded["rooms"]
    gen = client.post(
        "/api/layout/generate",
        json={
            "floor_plan": fp,
            "rooms": rooms,
            "strategies": ["space_optimization"],
            "theme_id": "nordic_minimal",
        },
    ).json()
    version = gen["versions"][0]
    return {
        "id": f"test-proj-{uuid.uuid4().hex[:8]}",
        "name": f"Test Project ({sample_name})",
        "base_plan": fp,
        "rooms": rooms,
        "versions": [version],
        "active_version_id": version["id"],
        "clearance_rules": {
            "main_circulation_mm": 950.0,
            "secondary_circulation_mm": 650.0,
            "door_clearance_mm": 900.0,
            "window_clearance_mm": 300.0,
            "furniture_wall_gap_mm": 0.0,
            "furniture_gap_mm": 60.0,
            "front_access_mm": 600.0,
        },
    }


def test_sqlite_project_save_and_reload() -> None:
    """Save project to SQLite, reload via GET, and verify versions/furniture/rooms/rules intact."""
    project = _build_project_from_sample("sample_3br")
    proj_id = project["id"]
    try:
        post_resp = client.post("/api/projects", json=project)
        assert post_resp.status_code == 200, post_resp.text

        get_resp = client.get(f"/api/projects/{proj_id}")
        assert get_resp.status_code == 200, get_resp.text
        loaded = get_resp.json()

        assert loaded["id"] == proj_id
        assert loaded["name"] == project["name"]
        assert len(loaded["rooms"]) == len(project["rooms"])
        assert len(loaded["versions"]) == 1
        assert len(loaded["versions"][0]["furniture"]) == len(project["versions"][0]["furniture"])
        assert loaded["clearance_rules"]["main_circulation_mm"] == 950.0
        assert loaded["clearance_rules"]["furniture_gap_mm"] == 60.0
    finally:
        client.delete(f"/api/projects/{proj_id}")


def _verify_exported_dxf(project: dict, version_id: str) -> None:
    resp = client.post(
        "/api/export/dxf",
        json={
            "project": project,
            "version_id": version_id,
            "options": {"include_rooms": True, "include_dimensions": True},
        },
    )
    assert resp.status_code == 200, resp.text
    assert len(resp.content) > 1000

    with tempfile.TemporaryDirectory() as tmpdir:
        out_path = Path(tmpdir) / "exported.dxf"
        out_path.write_bytes(resp.content)
        doc = ezdxf.readfile(str(out_path))

    layer_names = {layer.dxf.name for layer in doc.layers}
    orig_layers = {l["name"] for l in project["base_plan"]["layers"]}
    missing = orig_layers - layer_names
    assert not missing, f"Missing original layers in exported DXF: {missing}"

    for ai_layer in ("AI_FURNITURE", "AI_FURNITURE_TEXT", "AI_ROOMS", "AI_DIMENSIONS"):
        assert ai_layer in layer_names, f"Missing {ai_layer} in exported DXF"

    msp = doc.modelspace()
    furn_polylines = [e for e in msp if e.dxftype() == "LWPOLYLINE" and e.dxf.layer == "AI_FURNITURE"]
    furn_texts = [e for e in msp if e.dxftype() == "TEXT" and e.dxf.layer == "AI_FURNITURE_TEXT"]
    room_entities = [e for e in msp if e.dxf.layer == "AI_ROOMS"]
    dim_entities = [e for e in msp if e.dxf.layer == "AI_DIMENSIONS"]

    assert len(furn_polylines) >= len(project["versions"][0]["furniture"])
    assert len(furn_texts) >= len(project["versions"][0]["furniture"])
    assert len(room_entities) > 0
    assert len(dim_entities) > 0

    # Verify AI_FURNITURE coordinates are in original DXF units (1 / unit_to_mm)
    unit_to_mm = project["base_plan"]["unit_to_mm"]
    f0 = project["versions"][0]["furniture"][0]
    expected_w_dxf = f0["width"] / unit_to_mm
    pts = list(furn_polylines[0].get_points("xy"))
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    bbox_w = max(xs) - min(xs)
    bbox_h = max(ys) - min(ys)
    assert abs(max(bbox_w, bbox_h) - max(expected_w_dxf, f0["depth"] / unit_to_mm)) < 1.0


def test_export_dxf_sample_3br_and_a6_6f() -> None:
    """Export DXF from both sample_3br and real A6-6F.dxf and verify layers & editable entities."""
    # 1. sample_3br
    proj_3br = _build_project_from_sample("sample_3br")
    _verify_exported_dxf(proj_3br, proj_3br["versions"][0]["id"])

    # 2. A6-6F.dxf
    loaded_a6 = client.post("/api/dxf/load-workspace", json={"filename": "A6-6F.dxf"}).json()
    fp_a6 = loaded_a6["floor_plan"]
    bounds = fp_a6["bounds_mm"]
    cx = (bounds["min_x"] + bounds["max_x"]) / 2.0
    cy = (bounds["min_y"] + bounds["max_y"]) / 2.0
    proj_a6 = {
        "id": f"test-a6-{uuid.uuid4().hex[:8]}",
        "name": "A6-6F Export Test",
        "base_plan": fp_a6,
        "rooms": loaded_a6["rooms"]
        or [
            {
                "id": "r_manual",
                "name": "客廳",
                "room_type": "living",
                "polygon": [
                    [cx - 2000, cy - 2000],
                    [cx + 2000, cy - 2000],
                    [cx + 2000, cy + 2000],
                    [cx - 2000, cy + 2000],
                ],
                "area_sqm": 16.0,
                "perimeter_m": 16.0,
                "wall_lengths": [4000.0, 4000.0, 4000.0, 4000.0],
            }
        ],
        "versions": [
            {
                "id": "v_a6",
                "name": "方案一",
                "strategy": "space_optimization",
                "theme_id": "nordic_minimal",
                "furniture": [
                    {
                        "id": "fa6_1",
                        "catalog_id": "sofa_3",
                        "name": "三人沙發",
                        "category": "living",
                        "x": cx - 1000.0,
                        "y": cy - 450.0,
                        "width": 2000.0,
                        "depth": 900.0,
                        "rotation": 0.0,
                    }
                ],
            }
        ],
        "active_version_id": "v_a6",
    }
    _verify_exported_dxf(proj_a6, "v_a6")


def _extract_pdf_line_segments(content_bytes: bytes) -> list[tuple[float, float, float, float]]:
    """Parse 'x1 y1 m x2 y2 l' or 'x y w h re' segments from a ReportLab PDF content stream."""
    text = content_bytes.decode("latin1", errors="ignore")
    segments: list[tuple[float, float, float, float]] = []
    # Match move-to followed by line-to: "x1 y1 m\nx2 y2 l"
    for m in re.finditer(
        r"(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+m\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+l",
        text,
    ):
        x1, y1, x2, y2 = map(float, m.groups())
        segments.append((x1, y1, x2, y2))
    # Also match rectangles: "x y w h re"
    for m in re.finditer(
        r"(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+re",
        text,
    ):
        x, y, w, h = map(float, m.groups())
        segments.append((x, y, x + w, y))
        segments.append((x, y, x, y + h))
    return segments


def test_export_pdf_exact_pagesize_and_1_100_scale() -> None:
    """Export PDF at 1:100 on A3 landscape & A4 portrait; verify dimensions and <0.5% scale error."""
    project = _build_project_from_sample("sample_3br")
    version_id = project["versions"][0]["id"]

    # Expected longest horizontal wall segment in sample_3br at 1:100
    horiz_wall_mm = max(
        abs(w[2] - w[0])
        for w in project["base_plan"]["wall_segments"]
        if abs(w[3] - w[1]) < 1.0
    )
    expected_plan_w_pt = (horiz_wall_mm / 100.0) * MM_TO_PT

    cases = [
        ("A3", "landscape", 1190.55, 841.89),
        ("A4", "portrait", 595.28, 841.89),
    ]

    for paper_size, orientation, exp_w, exp_h in cases:
        resp = client.post(
            "/api/export/pdf",
            json={
                "project": project,
                "version_id": version_id,
                "options": {
                    "paper_size": paper_size,
                    "orientation": orientation,
                    "scale": "1:100",
                    "color_mode": "color",
                    "title": f"Test {paper_size} {orientation}",
                },
            },
        )
        assert resp.status_code == 200, resp.text
        reader = PdfReader(io.BytesIO(resp.content))
        assert len(reader.pages) == 1
        page = reader.pages[0]

        actual_w = float(page.mediabox.width)
        actual_h = float(page.mediabox.height)
        assert abs(actual_w - exp_w) < 0.5, f"{paper_size} {orientation}: width {actual_w} != {exp_w}"
        assert abs(actual_h - exp_h) < 0.5, f"{paper_size} {orientation}: height {actual_h} != {exp_h}"

        # Parse content stream and verify 1:100 scaled wall/plan geometry (< 0.5% error)
        stream_data = page.get_contents().get_data()
        segments = _extract_pdf_line_segments(stream_data)
        assert len(segments) > 10

        # Find the horizontal segment matching the exterior width at 1:100
        horiz_lengths = [
            abs(x2 - x1)
            for x1, y1, x2, y2 in segments
            if abs(y2 - y1) < 0.1 and abs(x2 - x1) > 10.0
        ]
        closest_len = min(horiz_lengths, key=lambda l: abs(l - expected_plan_w_pt))
        rel_error = abs(closest_len - expected_plan_w_pt) / expected_plan_w_pt
        assert rel_error < 0.005, (
            f"{paper_size} {orientation}: 1:100 scale error {rel_error:.4%} >= 0.5% "
            f"(got {closest_len:.3f} pt vs expected {expected_plan_w_pt:.3f} pt)"
        )
