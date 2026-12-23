"""Tests for deterministic Shapely spatial validation rules and overrides."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

EXPECTED_DISCLAIMER = "幾何與空間使用驗證（非建築法規合規認證）"


def _make_furniture(
    fid: str,
    x: float,
    y: float,
    width: float = 1200.0,
    depth: float = 800.0,
    catalog_id: str = "sofa_2",
    name: str = "雙人沙發",
    category: str = "living",
) -> dict:
    return {
        "id": fid,
        "catalog_id": catalog_id,
        "name": name,
        "category": category,
        "x": x,
        "y": y,
        "width": width,
        "depth": depth,
        "rotation": 0.0,
    }


def test_validation_detects_wall_overlap_door_rules_and_overrides() -> None:
    """Verify WALL_COLLISION, FURNITURE_OVERLAP, DOOR_SWING_INTRUSION, rules, overrides, disclaimer."""
    loaded = client.post("/api/dxf/load-sample/sample_2br").json()
    fp = loaded["floor_plan"]
    rooms = loaded["rooms"]

    # 1. Forced wall collision: place item directly across the first wall segment
    w0 = fp["wall_segments"][0]
    wx = (w0[0] + w0[2]) / 2.0 - 500.0
    wy = (w0[1] + w0[3]) / 2.0 - 400.0
    wall_item = _make_furniture("f_wall", wx, wy, width=1000.0, depth=800.0)

    # 2. Forced furniture-furniture overlap: two items at identical center inside room 0
    room0_pts = rooms[0]["polygon"]
    cx = sum(p[0] for p in room0_pts) / len(room0_pts)
    cy = sum(p[1] for p in room0_pts) / len(room0_pts)
    overlap_a = _make_furniture("f_ov_a", cx - 400.0, cy - 300.0, width=800.0, depth=600.0)
    overlap_b = _make_furniture("f_ov_b", cx - 350.0, cy - 250.0, width=800.0, depth=600.0)

    # 3. Forced door swing intrusion: place item right at door 0
    d0 = fp["doors"][0]
    door_item = _make_furniture("f_door", d0["x"] - 300.0, d0["y"] - 300.0, width=600.0, depth=600.0)

    resp = client.post(
        "/api/layout/validate",
        json={
            "floor_plan": fp,
            "rooms": rooms,
            "furniture": [wall_item, overlap_a, overlap_b, door_item],
        },
    )
    assert resp.status_code == 200, resp.text
    report = resp.json()

    assert report["disclaimer"] == EXPECTED_DISCLAIMER
    rule_codes = {iss["rule_code"] for iss in report["issues"]}
    assert "WALL_COLLISION" in rule_codes
    assert "FURNITURE_OVERLAP" in rule_codes
    assert "DOOR_SWING_INTRUSION" in rule_codes

    # Verify overridden_issue_ids marks the targeted issue as overridden=True
    target_issue_id = report["issues"][0]["id"]
    override_resp = client.post(
        "/api/layout/validate",
        json={
            "floor_plan": fp,
            "rooms": rooms,
            "furniture": [wall_item, overlap_a, overlap_b, door_item],
            "overridden_issue_ids": [target_issue_id],
        },
    )
    assert override_resp.status_code == 200, override_resp.text
    overridden_map = {iss["id"]: iss["overridden"] for iss in override_resp.json()["issues"]}
    assert overridden_map[target_issue_id] is True

    # Verify configurable ClearanceRules: door_clearance_mm=900 allows item outside swing,
    # while door_clearance_mm=2000 triggers DOOR_CLEARANCE_WARNING
    near_door_item = _make_furniture(
        "f_near_door",
        d0["x"] + d0["width_mm"] + 150.0,
        d0["y"] - 200.0,
        width=400.0,
        depth=400.0,
    )

    relaxed_resp = client.post(
        "/api/layout/validate",
        json={
            "floor_plan": fp,
            "rooms": rooms,
            "furniture": [near_door_item],
            "rules": {"door_clearance_mm": 900.0},
        },
    )
    assert relaxed_resp.status_code == 200
    relaxed_door_warns = [
        iss
        for iss in relaxed_resp.json()["issues"]
        if iss["rule_code"] == "DOOR_CLEARANCE_WARNING"
    ]
    assert len(relaxed_door_warns) == 0

    strict_resp = client.post(
        "/api/layout/validate",
        json={
            "floor_plan": fp,
            "rooms": rooms,
            "furniture": [near_door_item],
            "rules": {"door_clearance_mm": 2000.0},
        },
    )
    assert strict_resp.status_code == 200
    strict_door_warns = [
        iss
        for iss in strict_resp.json()["issues"]
        if iss["rule_code"] == "DOOR_CLEARANCE_WARNING"
    ]
    assert len(strict_door_warns) >= 1
